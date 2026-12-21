import "server-only";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { checkPublicUrl, safeFetchHtml, SafeFetchError } from "@/lib/safe-fetch";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { evaluatePostingEligibility, evaluationKey } from "@/modules/eligibility/posting";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { findByUrl, upsertPostings } from "@/modules/search/store";
import { matchJobUrl } from "@/modules/alerts/parse";
import { normalizePosting } from "@/modules/sources/normalize";
import { stripTracking } from "@/modules/sources/text";
import type { Prisma } from "@/generated/prisma/client";
import { extractJobPosting, type PagePosting } from "./jsonld";

/**
 * "Registrar por link": a pessoa cola o endereço de uma vaga que achou em qualquer lugar.
 * O Farol lê a página pública uma única vez (só se o site permitir leitura automatizada),
 * extrai os dados estruturados da vaga e a guarda só para o perfil (canal privado).
 */

export class LinkError extends Error {
  constructor(
    message: string,
    readonly field: "url" | "title" = "url",
  ) {
    super(message);
    this.name = "LinkError";
  }
}

const REGISTRATIONS_PER_HOUR = 30;

/** Sites cujos termos proíbem leitura automatizada (ou que exigem login): o Farol não abre a página. */
const NO_FETCH: { pattern: RegExp; name: string }[] = [
  { pattern: /(^|\.)linkedin\.com$/, name: "LinkedIn" },
  { pattern: /(^|\.)indeed\.[a-z.]+$/, name: "Indeed" },
  { pattern: /(^|\.)glassdoor\.[a-z.]+$/, name: "Glassdoor" },
  { pattern: /(^|\.)(facebook|instagram)\.com$/, name: "Meta" },
  { pattern: /(^|\.)(x|twitter)\.com$/, name: "X" },
];

export function noFetchSite(host: string): string | null {
  const h = host.toLowerCase();
  return NO_FETCH.find((s) => s.pattern.test(h))?.name ?? null;
}

export interface LinkInput {
  url: string;
  title: string | null;
  company: string | null;
}

/** Endereço limpo: sem parâmetros de rastreamento e sem âncora. */
export function cleanJobUrl(raw: string): URL {
  const trimmed = raw.trim();
  const url = checkPublicUrl(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  const clean = new URL(stripTracking(url.toString()));
  clean.hash = "";
  return clean;
}

export async function registerLink(userId: string, profileId: string, input: LinkInput, meta: RequestMeta) {
  let url: URL;
  try {
    url = cleanJobUrl(input.url);
  } catch (err) {
    throw new LinkError(err instanceof SafeFetchError ? err.message : "Endereço inválido.");
  }

  const recent = await prisma.auditLog.count({
    where: { userId, action: "opportunity.link.register", createdAt: { gt: new Date(Date.now() - 60 * 60_000) } },
  });
  if (recent >= REGISTRATIONS_PER_HOUR) throw new LinkError(`Limite de ${REGISTRATIONS_PER_HOUR} links por hora atingido. Tente de novo mais tarde.`);

  // Endereço canônico dos sites conhecidos (o mesmo que os alertas por e-mail guardam).
  const known = matchJobUrl(url.toString());
  const sameUrl = await findByUrl([known?.url ?? "", url.toString()], profileId);
  const existingId = (known && sameUrl.get(known.url)) || sameUrl.get(url.toString()) || null;
  if (existingId) return saveLinkMatch(userId, profileId, existingId, { host: url.hostname, read: null, warning: null, existing: true }, meta);

  let page: PagePosting | null = null;
  let finalUrl = url.toString();
  const blockedSite = noFetchSite(url.hostname);
  let readError: string | null = null;
  if (blockedSite) {
    readError = `O Farol não abre páginas do ${blockedSite} (os termos do site não permitem leitura automatizada).`;
  } else {
    try {
      const res = await safeFetchHtml(url.toString());
      finalUrl = stripTracking(res.url);
      page = extractJobPosting(res.html);
      if (!page) readError = "A página não traz os dados da vaga de forma legível.";
    } catch (err) {
      readError = err instanceof SafeFetchError ? err.message : "Não foi possível ler a página.";
      if (!(err instanceof SafeFetchError)) logger.warn({ err, host: url.hostname }, "falha ao ler link de vaga");
    }
  }

  const title = input.title ?? page?.title ?? null;
  if (!title) throw new LinkError(`${readError ?? "Não encontramos o título da vaga."} Informe o título para registrar mesmo assim.`, "title");

  const externalId = `${profileId}:${sha256Hex(known?.url ?? url.toString()).slice(0, 24)}`;
  const posting = normalizePosting("link", {
    externalId,
    url: known?.url ?? finalUrl,
    sourceUrl: null,
    title,
    company: input.company ?? page?.company ?? null,
    locationText: page?.locationText ?? null,
    countryCodes: page?.countryCodes ?? [],
    remoteRestriction: page?.remoteRestriction ?? null,
    workMode: page?.workMode ?? null,
    employmentFields: page?.employmentFields ?? [],
    salary: page?.salary ?? null,
    description: page?.from === "jsonld" ? page.description : null,
    postedAt: page?.postedAt ?? null,
    expiresAt: page?.expiresAt ?? null,
  });
  if (!posting) throw new LinkError("Não foi possível registrar esta vaga.");

  const [ref] = await upsertPostings([posting], { ownerProfileId: profileId });
  if (!ref) throw new LinkError("Não foi possível registrar esta vaga.");
  return saveLinkMatch(
    userId,
    profileId,
    ref.canonicalId ?? ref.id,
    { host: url.hostname, read: page?.from ?? null, warning: page ? null : readError, existing: false },
    meta,
  );
}

/** Salva a vaga no perfil (ou marca como salva a que já estava lá) e registra na auditoria. */
async function saveLinkMatch(
  userId: string,
  profileId: string,
  opportunityId: string,
  info: { host: string; read: PagePosting["from"] | null; warning: string | null; existing: boolean },
  meta: RequestMeta,
) {
  const existing = await prisma.opportunityMatch.findUnique({ where: { profileId_opportunityId: { profileId, opportunityId } } });
  let matchId: string;
  if (existing) {
    matchId = existing.id;
    await prisma.opportunityMatch.update({
      where: { id: existing.id },
      data: {
        foundVia: existing.foundVia.includes("link") ? existing.foundVia : [...existing.foundVia, "link"],
        status: existing.status === "DISCARDED" ? existing.status : "SAVED",
        statusChangedAt: existing.status === "NEW" ? new Date() : existing.statusChangedAt,
        lastMatchedAt: new Date(),
      },
    });
  } else {
    const ctx = await eligibilityContextFor(profileId);
    const stored = await prisma.opportunity.findUniqueOrThrow({ where: { id: opportunityId } });
    const eligibility = evaluatePostingEligibility(stored, ctx);
    const now = new Date();
    matchId = (
      await prisma.opportunityMatch.create({
        data: {
          profileId,
          opportunityId,
          status: "SAVED",
          statusChangedAt: now,
          seenAt: now,
          foundVia: ["link"],
          operationIds: [],
          eligibilityStatus: eligibility.status,
          eligibility: eligibility as unknown as Prisma.InputJsonValue,
          eligibilityKey: evaluationKey(ctx, stored),
          firstMatchedAt: now,
          lastMatchedAt: now,
        },
      })
    ).id;
  }

  await audit({
    action: "opportunity.link.register",
    userId,
    profileId,
    entityType: "opportunity",
    entityId: matchId,
    metadata: { host: info.host, read: info.existing ? "existing" : (info.read ?? "manual") },
    ...meta,
  });
  return { matchId, read: info.read, warning: info.warning, existing: info.existing };
}
