import "server-only";
import { prisma } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/crypto";
import type { OAuthGrant, Prisma } from "@/generated/prisma/client";
import { ApplicationError } from "@/modules/applications/errors";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { notify } from "@/modules/notifications/service";
import { isOAuthProvider, type OAuthProvider } from "@/modules/oauth/catalog";
import { giveBack } from "@/modules/oauth/tokens";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { consumeUsage } from "@/modules/search/usage";
import { REPLIES_PAGE } from "./catalog";
import { applicationClues } from "./clues";
import { endMailboxConsent, grantMailboxConsent, hasMailboxConsent } from "./consent";
import type { IncomingMessage } from "./message";
import { ingestMessages } from "./service";
import { gmailSearches, LOOKBACK_DAYS } from "./terms";

/** A caixa de e-mail ligada a um perfil: o script no Gmail da pessoa ou a conta do Outlook. */

/** Prefixo dos tokens: facilita reconhecer um token do Farol vazado em algum lugar. */
export const REPLY_TOKEN_PREFIX = "farol_resposta_";
export const MESSAGES_PER_DAY = 300;
export const SEARCHES_PER_DAY = 200;
const TOKENS_PER_HOUR = 10;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** O script fala com o Farol pelo menos a cada três horas. */
const SILENT_MS = 26 * HOUR;

const UNAVAILABLE = "Perfil de menor de idade sem a autorização do responsável registrada.";

/**
 * Cria o token do script (ou troca o atual, que deixa de valer na hora). Ele só aparece agora: o banco guarda
 * o SHA-256 e os quatro últimos caracteres.
 */
export async function createReplyToken(userId: string, profileId: string, opts: { consent: boolean }, meta: RequestMeta): Promise<string> {
  if (await minorWithoutGuardian(profileId)) throw new ApplicationError(UNAVAILABLE, "consent");
  const recent = await prisma.auditLog.count({ where: { userId, action: "mailbox.connect", entityId: "google", createdAt: { gt: new Date(Date.now() - HOUR) } } });
  if (recent >= TOKENS_PER_HOUR) throw new ApplicationError("Muitos tokens gerados na última hora. Tente de novo mais tarde.", "limit");
  if (!opts.consent && !(await hasMailboxConsent(userId, profileId, "google"))) throw new ApplicationError("Para ligar, marque a autorização.", "consent");
  await grantMailboxConsent(userId, profileId, "google", meta);
  const token = `${REPLY_TOKEN_PREFIX}${randomToken(32)}`;
  const data = { tokenHash: sha256Hex(token), tokenHint: token.slice(-4), lastSeenAt: null, createdAt: new Date() };
  await prisma.replyMailbox.upsert({ where: { profileId_provider: { profileId, provider: "google" } }, create: { profileId, provider: "google", ...data }, update: data });
  await audit({ action: "mailbox.connect", userId, profileId, entityType: "mailbox", entityId: "google", ...meta });
  return token;
}

/**
 * Depois do login na Microsoft: liga a leitura. Ao conectar de novo, volta até onde a leitura anterior parou,
 * e nunca menos do que os últimos dias, porque a conta pode ser outra.
 */
export async function linkOutlook(userId: string, grant: OAuthGrant, meta: RequestMeta, now = new Date()): Promise<string> {
  const { profileId, id: grantId } = grant;
  const before = await prisma.replyMailbox.findUnique({ where: { profileId_provider: { profileId, provider: "microsoft" } }, select: { cursorAt: true } });
  const recent = new Date(now.getTime() - LOOKBACK_DAYS * DAY);
  const data = { grantId, cursorAt: before?.cursorAt && before.cursorAt < recent ? before.cursorAt : recent, nextReadAt: now, failures: 0, lastError: null, createdAt: now };
  const { id } = await prisma.replyMailbox.upsert({ where: { profileId_provider: { profileId, provider: "microsoft" } }, create: { profileId, provider: "microsoft", ...data }, update: data });
  await audit({ action: "mailbox.connect", userId, profileId, entityType: "mailbox", entityId: "microsoft", ...meta });
  return id;
}

/** Desliga: o token do script deixa de valer e a autorização da Microsoft é apagada daqui. */
export async function disconnectMailbox(userId: string, profileId: string, provider: OAuthProvider, opts: { deletePending: boolean }, meta: RequestMeta): Promise<{ deleted: number }> {
  const mailbox = await prisma.replyMailbox.findFirst({ where: { profileId, provider, profile: { userId } }, include: { grant: true } });
  if (mailbox) {
    if (mailbox.grant) {
      await giveBack([mailbox.grant]);
      await prisma.oAuthGrant.deleteMany({ where: { id: mailbox.grant.id } });
    }
    await prisma.replyMailbox.deleteMany({ where: { id: mailbox.id } });
    await audit({ action: "mailbox.disconnect", userId, profileId, entityType: "mailbox", entityId: provider, ...meta });
  }
  const { count: deleted } = opts.deletePending ? await prisma.companyReply.deleteMany({ where: { profileId, profile: { userId }, source: provider, status: "PENDING" } }) : { count: 0 };
  await endMailboxConsent(userId, profileId, provider, meta);
  return { deleted };
}

// ───────────────────────────── O script do Gmail ─────────────────────────────

export interface Refused {
  ok: false;
  status: 401 | 403 | 429;
  error: string;
}

async function scriptAccess(token: string): Promise<Refused | { ok: true; id: string; userId: string; profileId: string }> {
  if (!token.startsWith(REPLY_TOKEN_PREFIX) || token.length > 200) return { ok: false, status: 401, error: "Token inválido." };
  const mailbox = await prisma.replyMailbox.findUnique({ where: { tokenHash: sha256Hex(token) }, select: { id: true, profileId: true, profile: { select: { userId: true } } } });
  if (!mailbox) return { ok: false, status: 401, error: "Token inválido ou desligado. Gere outro no Farol." };
  const { id, profileId } = mailbox;
  const { userId } = mailbox.profile;
  if (!(await hasMailboxConsent(userId, profileId, "google"))) return { ok: false, status: 403, error: "A autorização foi revogada neste perfil." };
  if (await minorWithoutGuardian(profileId)) return { ok: false, status: 403, error: UNAVAILABLE };
  return { ok: true, id, userId, profileId };
}

/** O que o script deve procurar no Gmail. */
export async function scriptSearches(token: string, now = new Date()): Promise<Refused | { ok: true; searches: string[] }> {
  const access = await scriptAccess(token);
  if (!access.ok) return access;
  if (!(await consumeUsage({ scope: `reply-search:${access.id}`, limit: SEARCHES_PER_DAY, userId: access.userId, now }))) return { ok: false, status: 429, error: "Limite de consultas do dia atingido." };
  await prisma.replyMailbox.update({ where: { id: access.id }, data: { lastSeenAt: now } });
  return { ok: true, searches: gmailSearches(await applicationClues(access.profileId, now)) };
}

export interface ScriptMessage {
  id: string;
  conversa: string;
  de: string;
  responderPara: string;
  assunto: string;
  data: number;
  autenticacao: string;
  spam: boolean;
  texto: string;
}

/** O endereço da mensagem é montado aqui, só com o número dela: nada do que vem de fora vira link. */
const gmailUrl = (m: ScriptMessage) => (/^[0-9a-f]{8,32}$/i.test(m.conversa) ? `https://mail.google.com/mail/u/0/#${m.spam ? "spam" : "all"}/${m.conversa}` : null);

/** Mensagens que o script achou. As que não falam de uma candidatura são descartadas sem deixar nada. */
export async function receiveFromScript(token: string, sent: readonly ScriptMessage[], now = new Date()): Promise<Refused | { ok: true; checked: number; recognized: number }> {
  const access = await scriptAccess(token);
  if (!access.ok) return access;
  const { id, userId, profileId } = access;
  const messages = sent
    .filter((m) => m.data > now.getTime() - 60 * DAY && m.data < now.getTime() + DAY)
    .map((m): IncomingMessage => ({ id: m.id, from: m.de, replyTo: m.responderPara || null, subject: m.assunto, receivedAt: new Date(m.data), text: m.texto, authentication: m.autenticacao || null, spam: m.spam, url: gmailUrl(m) }));
  if (messages.length && !(await consumeUsage({ scope: `reply-mail:${id}`, limit: MESSAGES_PER_DAY, amount: messages.length, userId, now })))
    return { ok: false, status: 429, error: `Limite de ${MESSAGES_PER_DAY} mensagens por dia atingido. O script tenta de novo mais tarde.` };
  const recognized = messages.length ? await ingestMessages({ userId, profileId }, "google", messages, { now }) : 0;
  await prisma.replyMailbox.update({ where: { id }, data: { lastSeenAt: now, checked: { increment: messages.length }, recognized: { increment: recognized } } });
  return { ok: true, checked: messages.length, recognized };
}

/** O script parou de falar com o Farol: a pessoa acha que está tudo certo e não está. Um aviso por parada. */
export async function noticeSilentScripts(now = new Date()): Promise<void> {
  const silent = await prisma.replyMailbox.findMany({
    where: { provider: "google", lastSeenAt: { lt: new Date(now.getTime() - 2 * DAY), gt: new Date(now.getTime() - 30 * DAY) } },
    select: { id: true, profileId: true, lastSeenAt: true, profile: { select: { userId: true } } },
    take: 200,
  });
  for (const m of silent)
    await notify({
      userId: m.profile.userId,
      profileId: m.profileId,
      kind: "connection",
      title: "O script do Gmail parou de falar com o Farol",
      body: "Há mais de dois dias ele não procura respostas das empresas. Abra script.google.com e veja se o acionador ainda está lá, ou gere um script novo.",
      link: REPLIES_PAGE,
      dedupeKey: `script-respostas:${m.id}:${m.lastSeenAt!.getTime()}`,
    });
}

// ───────────────────────────── Situação ─────────────────────────────

const shown = { include: { grant: { select: { status: true, lastError: true } } } } satisfies Prisma.ReplyMailboxDefaultArgs;

/** waiting: falta o primeiro contato; silent: o script parou de falar com o Farol. */
export type MailboxStatus = "ok" | "waiting" | "silent" | "failing" | "expired";

function statusOf(m: Prisma.ReplyMailboxGetPayload<typeof shown>, now: Date): MailboxStatus {
  if (m.grant?.status === "expired") return "expired";
  if (m.failures) return "failing";
  if (!m.lastSeenAt) return "waiting";
  return m.provider === "google" && now.getTime() - m.lastSeenAt.getTime() > SILENT_MS ? "silent" : "ok";
}

function toView(m: Prisma.ReplyMailboxGetPayload<typeof shown>, now: Date, pending: number) {
  return {
    status: statusOf(m, now),
    error: m.grant?.lastError ?? m.lastError,
    tokenHint: m.tokenHint,
    connectedAt: m.createdAt,
    lastSeenAt: m.lastSeenAt,
    nextReadAt: m.nextReadAt,
    checked: m.checked,
    recognized: m.recognized,
    /** Reconhecidas por esta caixa que a pessoa ainda não conferiu. */
    pending,
    /** Lendo agora ou esperando a primeira leitura. */
    working: m.provider === "microsoft" && m.grant?.status === "ok" && !m.failures && (Boolean(m.leaseUntil && m.leaseUntil > now) || !m.lastSeenAt),
  };
}
export type MailboxView = ReturnType<typeof toView>;

export const mailboxIdOf = async (profileId: string, provider: OAuthProvider): Promise<string | null> =>
  (await prisma.replyMailbox.findUnique({ where: { profileId_provider: { profileId, provider } }, select: { id: true } }))?.id ?? null;

export const hasMailbox = async (profileId: string): Promise<boolean> => (await prisma.replyMailbox.count({ where: { profileId } })) > 0;

/** Caixas ligadas ao perfil. Nenhum token sai daqui. */
export async function mailboxViews(profileId: string, now = new Date()): Promise<Partial<Record<OAuthProvider, MailboxView>>> {
  const [rows, pending] = await Promise.all([
    prisma.replyMailbox.findMany({ where: { profileId }, ...shown }),
    prisma.companyReply.groupBy({ by: ["source"], where: { profileId, status: "PENDING" }, _count: true }),
  ]);
  const waiting = new Map(pending.map((p) => [p.source, p._count]));
  return Object.fromEntries(rows.flatMap((m) => (isOAuthProvider(m.provider) ? [[m.provider, toView(m, now, waiting.get(m.provider) ?? 0)]] : [])));
}
