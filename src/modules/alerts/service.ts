import "server-only";
import { prisma } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { minorWithoutGuardian } from "@/modules/operations/consent";
import { evaluationData, evaluatorFor } from "@/modules/opportunities/evaluations";
import { POSTING_MATCH_SELECT } from "@/modules/search/matching";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { findByUrl, upsertPostings } from "@/modules/search/store";
import { consumeUsage } from "@/modules/search/usage";
import { normalizePosting } from "@/modules/sources/normalize";
import type { NormalizedPosting } from "@/modules/sources/types";
import { ALERT_SITES, extractAlertJobs } from "./parse";
import { ALERT_SCRIPT_VERSION } from "./script";

/**
 * Alertas de vagas por e-mail. Um script na conta do Google da pessoa envia ao Farol só os
 * e-mails de alerta de vagas; o Farol extrai as vagas (endereço, título e o resumo do cartão)
 * e descarta o resto do e-mail sem guardá-lo. Cada perfil tem o seu token, que só autoriza
 * enviar alertas para aquele perfil (não dá acesso a nada no Farol).
 */

export const EMAIL_ALERTS_KIND = "email_alerts";
export const EMAIL_ALERTS_VERSION = "2026-12";
export const EMAIL_ALERTS_TERMS =
  "Autorizo o Farol a receber os e-mails de alerta de vagas que o script instalado na minha conta do Google enviar para este perfil, extrair deles só as vagas (endereço, título e o resumo que o alerta traz de cada uma) e descartar o resto do e-mail sem guardá-lo. Posso desativar quando quiser em Configurações › Integrações › Alertas por e-mail ou em Configurações › Privacidade, o que invalida o token na hora.";

/** Prefixo dos tokens: facilita reconhecer um token do Farol vazado em algum lugar. */
export const ALERT_TOKEN_PREFIX = "farol_alerta_";
/** Teto de e-mails recebidos por dia e por perfil (alertas reais são dezenas por dia). */
export const EMAILS_PER_DAY = 300;
const TOKENS_PER_HOUR = 10;

export class AlertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AlertError";
  }
}

export async function getAlertInbox(profileId: string) {
  return prisma.emailAlertInbox.findUnique({ where: { profileId } });
}

/** ok: chegando. waiting: ainda sem nenhum alerta. outdated: script antigo. blocked: menor sem a autorização do responsável. */
export type AlertsStatus = "ok" | "waiting" | "outdated" | "blocked";

/** Situação dos alertas do perfil, ou nulo quando não estão ligados. */
export async function alertsStatus(profileId: string): Promise<AlertsStatus | null> {
  const [inbox, blocked] = await Promise.all([getAlertInbox(profileId), minorWithoutGuardian(profileId)]);
  if (!inbox) return null;
  if (blocked) return "blocked";
  if (inbox.scriptVersion === null) return "waiting";
  return inbox.scriptVersion < ALERT_SCRIPT_VERSION ? "outdated" : "ok";
}

export async function hasEmailAlertsConsent(userId: string, profileId: string): Promise<boolean> {
  const c = await prisma.consent.findFirst({
    where: { userId, profileId, kind: EMAIL_ALERTS_KIND, version: EMAIL_ALERTS_VERSION, revokedAt: null },
    select: { id: true },
  });
  return Boolean(c);
}

/**
 * Cria o token do perfil (ou troca o atual, que deixa de valer na hora). Devolve o token, que
 * só aparece agora: o banco guarda apenas o SHA-256 e os 4 últimos caracteres.
 */
export async function createAlertToken(userId: string, profileId: string, opts: { consent: boolean; meta: RequestMeta }): Promise<string> {
  if (await minorWithoutGuardian(profileId))
    throw new AlertError("Perfis de menores de idade só recebem alertas por e-mail depois que a autorização do responsável é registrada nos dados pessoais.");

  const recent = await prisma.auditLog.count({ where: { userId, action: "alerts.token.create", createdAt: { gt: new Date(Date.now() - 60 * 60_000) } } });
  if (recent >= TOKENS_PER_HOUR) throw new AlertError("Muitos tokens gerados na última hora. Tente de novo mais tarde.");

  const consented = await hasEmailAlertsConsent(userId, profileId);
  if (!consented && !opts.consent) throw new AlertError("Para ativar, marque a autorização de recebimento dos alertas.");

  const token = `${ALERT_TOKEN_PREFIX}${randomToken(32)}`;
  // Com o token novo, a pessoa troca o script: a versão dele só se sabe no próximo alerta.
  const data = { tokenHash: sha256Hex(token), tokenHint: token.slice(-4), createdAt: new Date(), scriptVersion: null };
  const existing = await getAlertInbox(profileId);

  await prisma.$transaction(async (tx) => {
    if (!consented)
      await tx.consent.create({
        data: { userId, profileId, kind: EMAIL_ALERTS_KIND, version: EMAIL_ALERTS_VERSION, metadata: { terms: EMAIL_ALERTS_TERMS } },
      });
    await tx.emailAlertInbox.upsert({ where: { profileId }, create: { profileId, ...data }, update: data });
  });

  if (!consented) await audit({ action: "consent.email_alerts.grant", userId, profileId, metadata: { version: EMAIL_ALERTS_VERSION }, ...opts.meta });
  await audit({
    action: "alerts.token.create",
    userId,
    profileId,
    entityType: "alertInbox",
    entityId: profileId,
    metadata: { rotated: Boolean(existing) },
    ...opts.meta,
  });
  return token;
}

/** Desativa: apaga o token (o script passa a ser recusado) e revoga a autorização. As vagas já recebidas ficam. */
export async function revokeEmailAlerts(userId: string, profileId: string, meta: RequestMeta): Promise<boolean> {
  const now = new Date();
  const [removed, revoked] = await prisma.$transaction([
    prisma.emailAlertInbox.deleteMany({ where: { profileId, profile: { userId } } }),
    prisma.consent.updateMany({ where: { userId, profileId, kind: EMAIL_ALERTS_KIND, revokedAt: null }, data: { revokedAt: now } }),
  ]);
  if (removed.count) await audit({ action: "alerts.token.revoke", userId, profileId, entityType: "alertInbox", entityId: profileId, ...meta });
  if (revoked.count) await audit({ action: "consent.email_alerts.revoke", userId, profileId, ...meta });
  return removed.count > 0 || revoked.count > 0;
}

export interface AlertEmail {
  html?: string | null;
  texto?: string | null;
  /** Versão do script que mandou. O primeiro não dizia. */
  versao?: number | null;
}

export type IngestResult =
  | { ok: true; found: number; created: number }
  | { ok: false; status: 401 | 403 | 429; error: string };

/** Título quando o alerta só traz o link (o Farol não abre as páginas do LinkedIn, Indeed e Glassdoor). */
function untitled(site: string): string {
  return `Vaga no ${ALERT_SITES[site] ?? site} (o alerta não trouxe o título)`;
}

/** Recebe um e-mail de alerta enviado pelo script, autenticado pelo token do perfil. */
export async function ingestAlertEmail(token: string, email: AlertEmail, now = new Date()): Promise<IngestResult> {
  if (!token.startsWith(ALERT_TOKEN_PREFIX) || token.length > 200) return { ok: false, status: 401, error: "Token inválido." };
  const inbox = await prisma.emailAlertInbox.findUnique({
    where: { tokenHash: sha256Hex(token) },
    select: { id: true, profileId: true, profile: { select: { userId: true } } },
  });
  if (!inbox) return { ok: false, status: 401, error: "Token inválido ou desativado. Gere um novo token no Farol." };

  const { profileId } = inbox;
  const userId = inbox.profile.userId;
  if (!(await hasEmailAlertsConsent(userId, profileId)))
    return { ok: false, status: 403, error: "A autorização de alertas por e-mail foi revogada neste perfil." };
  if (await minorWithoutGuardian(profileId))
    return { ok: false, status: 403, error: "Perfil de menor de idade sem a autorização do responsável registrada." };
  if (!(await consumeUsage({ scope: `email:${inbox.id}`, limit: EMAILS_PER_DAY, userId, now })))
    return { ok: false, status: 429, error: `Limite de ${EMAILS_PER_DAY} e-mails por dia atingido. O script tenta de novo mais tarde.` };

  const jobs = extractAlertJobs(email.html, email.texto);
  const postings = jobs
    .map((j) =>
      normalizePosting("email", {
        externalId: `${profileId}:${j.site}:${j.id}`,
        url: j.url,
        sourceUrl: null,
        title: j.title ?? untitled(j.site),
        description: j.detail,
      }),
    )
    .filter((p): p is NormalizedPosting => Boolean(p));

  let created = 0;
  if (postings.length) {
    const refs = await upsertPostings(postings, { ownerProfileId: profileId, now });
    // A mesma vaga já registrada por link (ou numa fonte pública) com o mesmo endereço: usa a que já existe.
    const urlOf = new Map(postings.map((p) => [p.externalId, p.url]));
    const sameUrl = await findByUrl([...urlOf.values()], profileId);
    const targets: string[] = [];
    for (const r of refs) {
      const own = r.canonicalId ?? r.id;
      const first = sameUrl.get(urlOf.get(r.externalId) ?? "") ?? own;
      if (first !== own && !r.canonicalId) await prisma.opportunity.update({ where: { id: r.id }, data: { canonicalId: first } });
      targets.push(first);
    }
    created = await saveEmailMatches(profileId, targets, now);
  }

  await prisma.emailAlertInbox.update({
    where: { id: inbox.id },
    data: {
      lastReceivedAt: now,
      scriptVersion: email.versao ?? 1,
      emailsReceived: { increment: 1 },
      jobsFound: { increment: postings.length },
      emailsWithoutJobs: { increment: postings.length ? 0 : 1 },
    },
  });
  return { ok: true, found: postings.length, created };
}

/** Liga as vagas ao perfil: novas entram como "novas"; as que já estavam ganham a origem "email". */
async function saveEmailMatches(profileId: string, opportunityIds: string[], now: Date): Promise<number> {
  const ids = [...new Set(opportunityIds)];
  const existing = await prisma.opportunityMatch.findMany({
    where: { profileId, opportunityId: { in: ids } },
    select: { id: true, opportunityId: true, foundVia: true },
  });
  const known = new Set(existing.map((m) => m.opportunityId));
  const fresh = ids.filter((id) => !known.has(id));

  if (fresh.length) {
    const evaluate = evaluatorFor(await eligibilityContextFor(profileId));
    const stored = await prisma.opportunity.findMany({ where: { id: { in: fresh } }, select: POSTING_MATCH_SELECT });
    await prisma.opportunityMatch.createMany({
      data: stored.map((o) => ({ profileId, opportunityId: o.id, operationIds: [], foundVia: ["email"], ...evaluationData(evaluate(o)), firstMatchedAt: now, lastMatchedAt: now })),
      skipDuplicates: true,
    });
  }

  const add = existing.filter((m) => !m.foundVia.includes("email"));
  for (const m of add) await prisma.opportunityMatch.update({ where: { id: m.id }, data: { foundVia: [...m.foundVia, "email"], lastMatchedAt: now } });
  const touch = existing.filter((m) => m.foundVia.includes("email")).map((m) => m.id);
  if (touch.length) await prisma.opportunityMatch.updateMany({ where: { id: { in: touch } }, data: { lastMatchedAt: now } });
  return fresh.length;
}
