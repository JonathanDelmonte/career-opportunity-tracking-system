import "server-only";
import { prisma } from "@/lib/db";
import { utcTimestamp } from "@/lib/sql";
import type { Prisma } from "@/generated/prisma/client";
import type { Coverage, NormalizedPosting } from "@/modules/sources/types";
import { postingWords } from "./filter";

/**
 * Gravação das vagas (dados públicos) em Opportunity, uma linha por fonte + id externo.
 * Só regrava o que mudou (contentHash) e liga duplicatas entre fontes à primeira vaga encontrada.
 */

export interface StoredRef {
  id: string;
  canonicalId: string | null;
  externalId: string;
  isNew: boolean;
}

const CHUNK = 500;

function chunks<T>(list: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function toData(p: NormalizedPosting, ownerProfileId: string | null, now: Date) {
  return {
    source: p.source,
    externalId: p.externalId,
    feedKey: p.feedKey,
    ownerProfileId,
    url: p.url,
    sourceUrl: p.sourceUrl,
    title: p.title,
    company: p.company,
    locationText: p.locationText,
    countryCodes: p.countryCodes,
    remoteScope: p.remoteScope,
    workMode: p.workMode,
    contractType: p.contractType,
    employmentText: p.employmentText,
    seniority: p.seniority,
    category: p.category,
    area: p.area,
    ...postingWords(p),
    language: p.language,
    requiredLanguages: p.requiredLanguages,
    restrictions: p.restrictions,
    schooling: p.schooling,
    salaryMin: p.salaryMin,
    salaryMax: p.salaryMax,
    salaryCurrency: p.salaryCurrency,
    salaryPeriod: p.salaryPeriod,
    salaryText: p.salaryText,
    description: p.description,
    tags: p.tags,
    visaSponsorship: p.visaSponsorship,
    postedAt: p.postedAt,
    expiresAt: p.expiresAt,
    dedupKey: p.dedupKey,
    contentHash: p.contentHash,
    lastSeenAt: now,
    closedAt: null,
  } satisfies Prisma.OpportunityUncheckedCreateInput;
}

/**
 * Grava (ou atualiza) vagas de uma mesma fonte. `ownerProfileId` só para canais privados
 * (alertas de e-mail e links registrados), que nunca ficam visíveis para outros perfis.
 */
export async function upsertPostings(postings: NormalizedPosting[], opts: { ownerProfileId?: string | null; now?: Date } = {}): Promise<StoredRef[]> {
  const now = opts.now ?? new Date();
  const owner = opts.ownerProfileId ?? null;
  const unique = new Map<string, NormalizedPosting>();
  for (const p of postings) if (!unique.has(`${p.source}\u0000${p.externalId}`)) unique.set(`${p.source}\u0000${p.externalId}`, p);
  const list = [...unique.values()];
  if (!list.length) return [];

  const bySource = new Map<string, NormalizedPosting[]>();
  for (const p of list) bySource.set(p.source, [...(bySource.get(p.source) ?? []), p]);

  const refs: StoredRef[] = [];
  for (const [source, group] of bySource) {
    const existing = new Map<string, { id: string; contentHash: string; closedAt: Date | null; canonicalId: string | null; ownerProfileId: string | null }>();
    for (const part of chunks(group.map((p) => p.externalId)))
      for (const row of await prisma.opportunity.findMany({
        where: { source, externalId: { in: part } },
        select: { id: true, externalId: true, contentHash: true, closedAt: true, canonicalId: true, ownerProfileId: true },
      }))
        existing.set(row.externalId, row);

    const fresh = group.filter((p) => !existing.has(p.externalId));
    const changed = group.filter((p) => {
      const row = existing.get(p.externalId);
      return row && (row.contentHash !== p.contentHash || row.closedAt !== null);
    });
    const unchanged = group.filter((p) => {
      const row = existing.get(p.externalId);
      return row && row.contentHash === p.contentHash && row.closedAt === null;
    });

    // Novas
    const created: { id: string; externalId: string; dedupKey: string }[] = [];
    for (const part of chunks(fresh))
      created.push(
        ...(await prisma.opportunity.createManyAndReturn({
          data: part.map((p) => ({ ...toData(p, owner, now), firstSeenAt: now })),
          select: { id: true, externalId: true, dedupKey: true },
          skipDuplicates: true,
        })),
      );

    // Alteradas ou reabertas. A elegibilidade guardada dessas vagas perde a chave: é refeita na
    // próxima leitura dos resultados (lista, painel ou execução), com os dados novos.
    for (const part of chunks(changed, 25))
      await prisma.$transaction([
        ...part.map((p) => prisma.opportunity.update({ where: { id: existing.get(p.externalId)!.id }, data: toData(p, existing.get(p.externalId)!.ownerProfileId ?? owner, now), select: { id: true } })),
        prisma.opportunityMatch.updateMany({ where: { opportunityId: { in: part.map((p) => existing.get(p.externalId)!.id) } }, data: { eligibilityKey: null } }),
      ]);

    // Sem mudança: só a data em que a vaga foi vista. SQL direto para não alterar updatedAt,
    // que marca mudanças reais de conteúdo (a avaliação incremental das operações depende disso).
    for (const part of chunks(unchanged.map((p) => existing.get(p.externalId)!.id)))
      await prisma.$executeRaw`UPDATE "Opportunity" SET "lastSeenAt" = ${utcTimestamp(now)} WHERE "id" = ANY(${part}::text[])`;

    // Duplicatas entre fontes: liga as novas à vaga pública mais antiga com a mesma chave.
    const canonicalByKey = new Map<string, string>();
    const keys = [...new Set(created.map((c) => c.dedupKey))];
    for (const part of chunks(keys))
      for (const row of await prisma.opportunity.findMany({
        where: { dedupKey: { in: part }, source: { not: source }, canonicalId: null, ownerProfileId: null, closedAt: null },
        select: { id: true, dedupKey: true },
        orderBy: { firstSeenAt: "asc" },
      }))
        if (!canonicalByKey.has(row.dedupKey)) canonicalByKey.set(row.dedupKey, row.id);
    const linkGroups = new Map<string, string[]>();
    for (const c of created) {
      const canonical = canonicalByKey.get(c.dedupKey);
      if (canonical && canonical !== c.id) linkGroups.set(canonical, [...(linkGroups.get(canonical) ?? []), c.id]);
    }
    for (const [canonicalId, ids] of linkGroups) await prisma.opportunity.updateMany({ where: { id: { in: ids } }, data: { canonicalId } });

    const createdByExt = new Map(created.map((c) => [c.externalId, c]));
    for (const p of group) {
      const row = existing.get(p.externalId);
      if (row) refs.push({ id: row.id, canonicalId: row.canonicalId, externalId: p.externalId, isNew: false });
      else {
        const c = createdByExt.get(p.externalId);
        if (c) refs.push({ id: c.id, canonicalId: canonicalByKey.get(c.dedupKey) ?? null, externalId: p.externalId, isNew: true });
      }
    }
  }
  return refs;
}

/**
 * Vagas já guardadas com estes endereços, entre as públicas e as do próprio perfil (nunca as de
 * outro perfil). Devolve endereço → vaga de referência (a primeira vista). Une a mesma vaga que
 * chega por canais privados diferentes (alerta de e-mail e link registrado).
 */
export async function findByUrl(urls: string[], profileId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const list = [...new Set(urls)].filter(Boolean);
  if (!list.length) return out;
  const rows = await prisma.opportunity.findMany({
    where: { url: { in: list }, OR: [{ ownerProfileId: null }, { ownerProfileId: profileId }] },
    select: { id: true, url: true, canonicalId: true },
    orderBy: [{ firstSeenAt: "asc" }, { id: "asc" }],
  });
  for (const r of rows) if (!out.has(r.url)) out.set(r.url, r.canonicalId ?? r.id);
  return out;
}

/** Vagas que continuam na lista e não precisaram ser lidas de novo: só a data em que foram vistas muda. */
export async function markSeen(source: string, externalIds: string[], now = new Date()): Promise<void> {
  for (const part of chunks(externalIds))
    await prisma.$executeRaw`UPDATE "Opportunity" SET "lastSeenAt" = ${utcTimestamp(now)} WHERE "source" = ${source} AND "externalId" = ANY(${part}::text[])`;
}

/** Na parte da lista que veio inteira, a vaga que sumiu é marcada como encerrada. */
export async function closeMissing(feedKey: string, presentIds: string[], now = new Date(), part: Coverage = {}): Promise<number> {
  const { prefix } = part;
  const { count } = await prisma.opportunity.updateMany({
    where: {
      feedKey,
      closedAt: null,
      externalId: prefix ? { startsWith: prefix, notIn: presentIds.filter((id) => id.startsWith(prefix)) } : { notIn: presentIds },
      ...(part.since ? { postedAt: { gte: part.since } } : {}),
    },
    data: { closedAt: now },
  });
  return count;
}

/** Vagas com data de expiração vencida (Himalayas informa) são encerradas. */
export async function closeExpired(now = new Date()): Promise<number> {
  const { count } = await prisma.opportunity.updateMany({ where: { closedAt: null, expiresAt: { lt: now } }, data: { closedAt: now } });
  return count;
}
