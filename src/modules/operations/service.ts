import "server-only";
import { isCountryCode } from "@/lib/countries";
import { prisma } from "@/lib/db";
import { utcTimestamp } from "@/lib/sql";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { isEnrolled, studiesOf } from "@/modules/eligibility/studies";
import { searchTitle, type JobSearch } from "@/modules/job-search/criteria";
import { NotFoundError } from "@/modules/profiles/access";
import { isArea } from "@/modules/sources/areas";
import { parseBoardInput, parseBoardKey, verifyBoard } from "@/modules/sources/boards";
import { detectArea } from "@/modules/sources/detect-area";
import { expandScope } from "@/modules/sources/location";
import { BOARD_SYSTEMS_TEXT } from "@/modules/sources/registry";
import { SourceError } from "@/modules/sources/types";
import { ensureFeeds } from "@/modules/search/feeds";
import { runOperation, type RunSummary, type SourceRunResult } from "@/modules/search/runner";
import type { Prisma, SearchOperation } from "@/generated/prisma/client";
import type { OperationKind } from "@/generated/prisma/enums";
import { grantAutomatedSearch, hasAutomatedSearchConsent, minorWithoutGuardian } from "./consent";
import { COUNTRIES_MAX, defaultSources, JOB_INTERVAL_DEFAULT, OPERATION_NAME_MAX, OPERATIONS_PER_PROFILE_MAX } from "./options";
import type { OperationInput } from "./schemas";

export class OperationError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "OperationError";
  }
}

/** Intervalo mínimo entre duas execuções manuais da mesma operação. */
const MANUAL_RUN_COOLDOWN_MS = 60_000;
/** Reserva da operação durante uma execução manual (o agendador não a pega ao mesmo tempo). */
const MANUAL_LEASE_MS = 5 * 60_000;

/** Operação do usuário (via perfil), ou erro de "não encontrada" — nunca revela operações de outra conta. */
export async function getOwnedOperation(userId: string, operationId: string) {
  if (!operationId || typeof operationId !== "string") throw new NotFoundError("Operação não encontrada");
  const op = await prisma.searchOperation.findFirst({
    where: { id: operationId, profile: { userId } },
    include: { profile: { select: { id: true, label: true } } },
  });
  if (!op) throw new NotFoundError("Operação não encontrada");
  return op;
}

/**
 * Operações do perfil com a última execução e as contagens. `found` são as vagas que a lista da operação mostra
 * (as rodadas automáticas olham só o que mudou, então o número de uma execução não diz o total) ou os eventos da
 * última execução, que olha todos.
 */
export async function listOperations(userId: string, profileId: string) {
  const [ops, jobs, events] = await Promise.all([
    prisma.searchOperation.findMany({
      where: { profileId, profile: { userId } },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      omit: { sourceState: true },
      include: { runs: { orderBy: { startedAt: "desc" }, take: 1, select: { status: true, startedAt: true, matched: true, created: true } } },
    }),
    prisma.$queryRaw<{ id: string; found: number; unseen: number }[]>`
      SELECT op AS "id", count(*)::int AS "found", (count(*) FILTER (WHERE m."status" = 'NEW' AND m."seenAt" IS NULL))::int AS "unseen"
      FROM "OpportunityMatch" m JOIN "Profile" p ON p."id" = m."profileId" AND p."userId" = ${userId}, unnest(m."operationIds") AS op
      WHERE m."profileId" = ${profileId} AND m."status" <> 'DISCARDED'
      GROUP BY op`,
    prisma.$queryRaw<{ id: string; unseen: number }[]>`
      SELECT op AS "id", count(*)::int AS "unseen"
      FROM "EventMatch" m JOIN "Profile" p ON p."id" = m."profileId" AND p."userId" = ${userId} JOIN "Event" e ON e."id" = m."eventId", unnest(m."operationIds") AS op
      WHERE m."profileId" = ${profileId} AND m."seenAt" IS NULL AND m."dismissedAt" IS NULL AND e."lastsUntil" > ${utcTimestamp(new Date())}
      GROUP BY op`,
  ]);
  const jobCount = new Map(jobs.map((r) => [r.id, r]));
  const eventCount = new Map(events.map((r) => [r.id, r.unseen]));
  return ops.map(({ runs: [lastRun = null], ...op }) => ({
    ...op,
    lastRun,
    found: (op.kind === "EVENTS" ? lastRun?.matched : jobCount.get(op.id)?.found) ?? 0,
    newMatches: (op.kind === "EVENTS" ? eventCount.get(op.id) : jobCount.get(op.id)?.unseen) ?? 0,
  }));
}

export async function listRuns(operationId: string, take = 30) {
  const runs = await prisma.searchRun.findMany({ where: { operationId }, orderBy: { startedAt: "desc" }, take });
  return runs.map((r) => ({ ...r, sources: (Array.isArray(r.sources) ? r.sources : []) as unknown as SourceRunResult[] }));
}

export interface SourceHistory {
  /** Buscas em que a fonte respondeu, de quantas em que ela foi consultada. */
  ok: number;
  total: number;
  lastAt: Date;
  last: SourceRunResult;
}

/**
 * Como cada fonte se saiu nas buscas recentes da conta (o histórico guarda as 30 últimas de cada operação).
 * Só conta quando ela chegou a ser consultada: sem chave, sem palavras ou sem tempo não é falha da fonte.
 */
export async function sourceHistory(userId: string): Promise<Map<string, SourceHistory>> {
  const rows = await prisma.$queryRaw<(SourceHistory & { source: string })[]>`
    SELECT split_part(s->>'source', ':', 1) AS "source", (count(*) FILTER (WHERE s->>'status' IN ('ok', 'partial')))::int AS "ok", count(*)::int AS "total",
      max(r."startedAt") AS "lastAt", (array_agg(s ORDER BY r."startedAt" DESC))[1] AS "last"
    FROM "SearchRun" r JOIN "Profile" p ON p."id" = r."profileId" AND p."userId" = ${userId}, jsonb_array_elements(r."sources") AS s
    WHERE s->>'status' IN ('ok', 'partial', 'error', 'rate_limited')
    GROUP BY 1`;
  return new Map(rows.map(({ source, ...r }) => [source, r]));
}

/** "Respondeu em 28 das suas 30 últimas buscas (93%)". */
export function successText({ ok, total }: Pick<SourceHistory, "ok" | "total">): string {
  if (total === 1) return ok ? "respondeu na sua última busca" : "não respondeu na sua última busca";
  if (!ok) return `não respondeu nas suas ${total} últimas buscas`;
  return ok === total ? `respondeu nas suas ${total} últimas buscas` : `respondeu em ${ok} das suas ${total} últimas buscas (${Math.floor((100 * ok) / total)}%)`;
}

/** Os filtros de uma pesquisa avulsa no formato de uma operação, que guarda países em vez de regiões. */
function fromSearch(search: JobSearch) {
  const isoCodes = (places: string[]) => [...expandScope(places)].filter(isCountryCode).slice(0, COUNTRIES_MAX);
  return { ...search, name: searchTitle(search).slice(0, OPERATION_NAME_MAX), countries: isoCodes(search.countries), excludedCountries: isoCodes(search.excludedCountries) };
}

/** Contratos e níveis de quem está começando. */
const ENTRY_KINDS = new Set(["INTERNSHIP", "INTERN", "APPRENTICESHIP", "APPRENTICE", "TRAINEE"]);

/**
 * Rascunho de operação nova: os filtros da pesquisa aberta na tela ou, sem ela, as preferências do perfil (cargos,
 * modalidade, contrato, países).
 */
export async function operationDraft(profileId: string, opts: { country?: string | null; search?: JobSearch | null } = {}) {
  const [prefs, personal, profile] = await Promise.all([
    prisma.profilePreferences.findUnique({ where: { profileId } }),
    prisma.personalInformation.findUnique({ where: { profileId }, select: { countryOfResidence: true } }),
    prisma.profile.findUnique({ where: { id: profileId }, select: { educations: { select: { level: true, status: true } }, owner: { select: { credentials: { select: { source: true } } } } } }),
  ]);
  const asked = opts.search ? fromSearch(opts.search) : null;
  const countries = asked?.countries ?? (opts.country ? [opts.country] : [...new Set([personal?.countryOfResidence, ...(prefs?.openToRelocation ? prefs.relocationCountries : [])].filter((c): c is string => Boolean(c)))]);
  const wanted: string[] = [...(asked ? [...asked.contractTypes, ...asked.seniorities] : (prefs?.contractTypes ?? []))];
  const sources = defaultSources({
    countries,
    keyed: profile?.owner.credentials.map((c) => c.source) ?? [],
    internships: wanted.some((w) => ENTRY_KINDS.has(w)) || isEnrolled(studiesOf(profile?.educations ?? [])) === true,
  });
  return {
    name: prefs?.desiredRoles[0] ? `Vagas de ${prefs.desiredRoles[0]}` : "",
    objective: "",
    keywords: prefs?.desiredRoles.slice(0, 5) ?? [],
    excludedKeywords: [],
    searchDescription: false,
    // Com os cargos já nas palavras-chave, a área só tiraria vagas.
    areas: prefs?.desiredRoles.length ? [] : [...new Set((prefs?.desiredAreas ?? []).map((area) => detectArea(area)).filter(isArea))],
    countries,
    excludedCountries: [],
    cities: [],
    workModes: prefs?.workModes ?? [],
    contractTypes: prefs?.contractTypes ?? [],
    seniorities: [],
    languages: [],
    salaryMin: null,
    salaryCurrency: null,
    salaryPeriod: null,
    maxAgeDays: 30,
    sources,
    boards: [],
    intervalMinutes: JOB_INTERVAL_DEFAULT,
    autoRun: true,
    notify: true,
    notifyOutside: true,
    ...asked,
  };
}

export function operationValues(op: SearchOperation, boardLabels: Record<string, string> = {}) {
  return {
    name: op.name,
    objective: op.objective ?? "",
    keywords: op.keywords,
    excludedKeywords: op.excludedKeywords,
    searchDescription: op.searchDescription,
    areas: op.areas,
    countries: op.countries,
    excludedCountries: op.excludedCountries,
    cities: op.cities,
    workModes: op.workModes,
    contractTypes: op.contractTypes,
    seniorities: op.seniorities,
    languages: op.languages,
    salaryMin: op.salaryMin,
    salaryCurrency: op.salaryCurrency,
    salaryPeriod: op.salaryPeriod,
    maxAgeDays: op.maxAgeDays,
    sources: op.sources,
    boards: op.boards,
    boardLabels,
    intervalMinutes: op.intervalMinutes ?? JOB_INTERVAL_DEFAULT,
    autoRun: op.autoRun,
    notify: op.notify,
    notifyOutside: op.notifyOutside,
  };
}

/** Nome de exibição dos quadros de empresas (gravado quando o quadro foi conferido). */
export async function boardLabels(keys: string[]): Promise<Record<string, string>> {
  if (!keys.length) return {};
  const feeds = await prisma.sourceFeed.findMany({ where: { key: { in: keys } }, select: { key: true, label: true } });
  const out: Record<string, string> = {};
  for (const key of keys) out[key] = feeds.find((f) => f.key === key)?.label ?? parseBoardKey(key)?.slug ?? key;
  return out;
}

/**
 * Converte o que a pessoa colou (endereços ou referências) em quadros conferidos na API oficial.
 * Quadros já conhecidos não são consultados de novo.
 */
async function resolveBoards(inputs: string[], already: string[]): Promise<{ keys: string[]; labels: Record<string, string> }> {
  const keys: string[] = [];
  for (const input of inputs) {
    const ref = parseBoardInput(input);
    if (!ref) throw new OperationError(`“${input.slice(0, 80)}” não é o endereço de um quadro do ${BOARD_SYSTEMS_TEXT}.`, "boards");
    if (!keys.includes(ref.key)) keys.push(ref.key);
  }
  const known = new Set(already);
  if (keys.length) {
    const feeds = await prisma.sourceFeed.findMany({ where: { key: { in: keys } }, select: { key: true, label: true, lastSuccessAt: true } });
    for (const f of feeds) if (f.label || f.lastSuccessAt) known.add(f.key);
  }
  const labels: Record<string, string> = {};
  for (const key of keys.filter((k) => !known.has(k))) {
    const ref = parseBoardKey(key)!;
    try {
      labels[key] = (await verifyBoard(ref)).label;
    } catch (err) {
      if (err instanceof SourceError) throw new OperationError(err.message, "boards");
      throw new OperationError("Não foi possível conferir o quadro da empresa agora. Tente de novo em instantes.", "boards");
    }
  }
  return { keys, labels };
}

/** Teto de operações do perfil, de vagas e de eventos juntas. */
export async function assertRoomForOperation(userId: string, profileId: string): Promise<void> {
  const count = await prisma.searchOperation.count({ where: { profileId, profile: { userId } } });
  if (count >= OPERATIONS_PER_PROFILE_MAX)
    throw new OperationError(`Cada perfil pode ter até ${OPERATIONS_PER_PROFILE_MAX} operações. Exclua ou combine alguma antes de criar outra.`);
}

/**
 * Busca automática exige consentimento do perfil (e, para menores, a autorização do responsável).
 * Devolve true quando o consentimento acabou de ser dado no formulário e precisa ser registrado.
 */
export async function autoRunConsent(userId: string, profileId: string, autoRun: boolean, consentGiven: boolean, kind: OperationKind = "JOBS"): Promise<boolean> {
  if (!autoRun) return false;
  if (await minorWithoutGuardian(profileId))
    throw new OperationError(
      "Este perfil é de menor de idade: registre antes a autorização do responsável legal (Perfil › Dados pessoais) para ligar a busca automática.",
      "autoRun",
    );
  if (await hasAutomatedSearchConsent(userId, profileId, kind)) return false;
  if (!consentGiven) throw new OperationError("Para a busca automática, marque a autorização abaixo.", "consent");
  return true;
}

function dataFrom(input: OperationInput, boards: string[]) {
  return {
    name: input.name,
    objective: input.objective,
    keywords: input.keywords,
    excludedKeywords: input.excludedKeywords,
    searchDescription: input.searchDescription,
    areas: input.areas,
    countries: input.countries,
    excludedCountries: input.excludedCountries,
    cities: input.cities,
    workModes: input.workModes,
    contractTypes: input.contractTypes,
    seniorities: input.seniorities,
    languages: input.languages,
    salaryMin: input.salaryMin,
    salaryCurrency: input.salaryMin ? input.salaryCurrency : null,
    salaryPeriod: input.salaryMin ? input.salaryPeriod : null,
    maxAgeDays: input.maxAgeDays,
    sources: input.sources,
    boards,
    intervalMinutes: input.intervalMinutes,
    autoRun: input.autoRun,
    notify: input.notify,
    notifyOutside: input.notifyOutside,
  } satisfies Prisma.SearchOperationUncheckedUpdateInput;
}

async function saveBoardFeeds(keys: string[], labels: Record<string, string>) {
  await ensureFeeds(keys, labels);
  for (const [key, label] of Object.entries(labels)) await prisma.sourceFeed.updateMany({ where: { key, label: null }, data: { label } });
}

export async function createOperation(userId: string, profileId: string, input: OperationInput, opts: { consent: boolean; meta: RequestMeta }) {
  await assertRoomForOperation(userId, profileId);
  const grant = await autoRunConsent(userId, profileId, input.autoRun, opts.consent);
  const { keys, labels } = await resolveBoards(input.boards, []);
  await saveBoardFeeds(keys, labels);
  if (grant) await grantAutomatedSearch(userId, profileId, opts.meta);
  const op = await prisma.searchOperation.create({
    data: { profileId, ...dataFrom(input, keys), status: "ACTIVE", nextRunAt: new Date() },
  });
  await audit({ action: "operation.create", userId, profileId, entityType: "operation", entityId: op.id, metadata: { sources: op.sources, boards: keys.length }, ...opts.meta });
  return op;
}

export async function updateOperation(userId: string, operationId: string, input: OperationInput, opts: { consent: boolean; meta: RequestMeta }) {
  const current = await getOwnedOperation(userId, operationId);
  if (current.kind !== "JOBS") throw new NotFoundError("Operação não encontrada");
  const grant = await autoRunConsent(userId, current.profileId, input.autoRun, opts.consent);
  const { keys, labels } = await resolveBoards(input.boards, current.boards);
  await saveBoardFeeds(keys, labels);
  if (grant) await grantAutomatedSearch(userId, current.profileId, opts.meta);
  // Com critérios novos, a próxima execução reavalia as fontes inteiras (o runner guarda a impressão dos critérios).
  const op = await prisma.searchOperation.update({
    where: { id: current.id },
    data: { ...dataFrom(input, keys), nextRunAt: current.status === "ACTIVE" ? new Date() : current.nextRunAt },
  });
  await audit({ action: "operation.update", userId, profileId: current.profileId, entityType: "operation", entityId: op.id, ...opts.meta });
  return op;
}

export async function deleteOperation(userId: string, operationId: string, meta: RequestMeta) {
  const op = await getOwnedOperation(userId, operationId);
  await prisma.$transaction([
    // O que ela encontrou continua no perfil; só perde a ligação com a operação.
    op.kind === "EVENTS"
      ? prisma.$executeRaw`UPDATE "EventMatch" SET "operationIds" = array_remove("operationIds", ${op.id}) WHERE "profileId" = ${op.profileId} AND ${op.id} = ANY("operationIds")`
      : prisma.$executeRaw`UPDATE "OpportunityMatch" SET "operationIds" = array_remove("operationIds", ${op.id}) WHERE "profileId" = ${op.profileId} AND ${op.id} = ANY("operationIds")`,
    prisma.eventWebPage.updateMany({ where: { profileId: op.profileId, operationId: op.id }, data: { operationId: null } }),
    prisma.searchOperation.delete({ where: { id: op.id } }),
  ]);
  await audit({ action: "operation.delete", userId, profileId: op.profileId, entityType: "operation", entityId: op.id, subject: op.name, ...meta });
  return op;
}

export async function duplicateOperation(userId: string, operationId: string, meta: RequestMeta) {
  const op = await getOwnedOperation(userId, operationId);
  await assertRoomForOperation(userId, op.profileId);
  const copy = await prisma.searchOperation.create({
    data: {
      profileId: op.profileId,
      kind: op.kind,
      name: `${op.name} (cópia)`.slice(0, 80),
      status: "PAUSED",
      autoRun: op.autoRun,
      notify: op.notify,
      notifyOutside: op.notifyOutside,
      objective: op.objective,
      keywords: op.keywords,
      excludedKeywords: op.excludedKeywords,
      searchDescription: op.searchDescription,
      areas: op.areas,
      countries: op.countries,
      cities: op.cities,
      workModes: op.workModes,
      contractTypes: op.contractTypes,
      seniorities: op.seniorities,
      languages: op.languages,
      salaryMin: op.salaryMin,
      salaryCurrency: op.salaryCurrency,
      salaryPeriod: op.salaryPeriod,
      maxAgeDays: op.maxAgeDays,
      sources: op.sources,
      boards: op.boards,
      intervalMinutes: op.intervalMinutes,
      excludedCountries: op.excludedCountries,
      eventCategories: op.eventCategories,
      eventFormats: op.eventFormats,
      horizonDays: op.horizonDays,
      freeOnly: op.freeOnly,
    },
  });
  await audit({ action: "operation.duplicate", userId, profileId: op.profileId, entityType: "operation", entityId: copy.id, metadata: { from: op.id }, ...meta });
  return copy;
}

export async function setOperationStatus(userId: string, operationId: string, status: "ACTIVE" | "PAUSED", meta: RequestMeta) {
  const op = await getOwnedOperation(userId, operationId);
  if (status === "ACTIVE" && op.autoRun) {
    if (await minorWithoutGuardian(op.profileId))
      throw new OperationError("Registre a autorização do responsável legal no perfil antes de retomar a busca automática.");
    if (!(await hasAutomatedSearchConsent(userId, op.profileId, op.kind)))
      throw new OperationError("A autorização de buscas automáticas deste perfil foi revogada. Edite a operação e autorize de novo para retomar.");
  }
  await prisma.searchOperation.update({
    where: { id: op.id },
    data: { status, ...(status === "ACTIVE" ? { nextRunAt: new Date() } : {}) },
  });
  await audit({ action: status === "ACTIVE" ? "operation.resume" : "operation.pause", userId, profileId: op.profileId, entityType: "operation", entityId: op.id, ...meta });
}

/**
 * "Buscar agora": executa a operação na hora (mesmo pausada ou sem busca automática — é uma ação da
 * própria pessoa). Uma execução por vez por operação e um intervalo mínimo entre execuções manuais.
 */
export async function runOperationNow(userId: string, operationId: string, meta: RequestMeta, opts: { deadlineMs?: number } = {}): Promise<RunSummary> {
  const op = await getOwnedOperation(userId, operationId);
  const now = new Date();
  const recent = await prisma.searchRun.findFirst({
    where: { operationId: op.id, trigger: "MANUAL", startedAt: { gt: new Date(now.getTime() - MANUAL_RUN_COOLDOWN_MS) } },
    select: { id: true },
  });
  if (recent) throw new OperationError("Esta operação acabou de ser executada. Aguarde um minuto para buscar de novo.");
  const { count } = await prisma.searchOperation.updateMany({
    where: { id: op.id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    data: { leaseUntil: new Date(now.getTime() + MANUAL_LEASE_MS) },
  });
  if (!count) throw new OperationError("Esta operação já está em execução. Os resultados aparecem em instantes.");
  await audit({ action: "operation.run", userId, profileId: op.profileId, entityType: "operation", entityId: op.id, ...meta });
  return runOperation(op.id, "MANUAL", { deadline: Date.now() + (opts.deadlineMs ?? 80_000), now });
}

/** Resumo para o painel: quantas operações ativas, de vagas e de eventos, e quando roda a próxima. */
export async function operationsOverview(userId: string, profileId: string) {
  const [active, paused, nextRun] = await Promise.all([
    prisma.searchOperation.count({ where: { profileId, profile: { userId }, status: "ACTIVE", autoRun: true } }),
    prisma.searchOperation.count({ where: { profileId, profile: { userId }, OR: [{ status: "PAUSED" }, { autoRun: false }] } }),
    prisma.searchOperation.findFirst({
      where: { profileId, profile: { userId }, status: "ACTIVE", autoRun: true },
      orderBy: { nextRunAt: "asc" },
      select: { nextRunAt: true },
    }),
  ]);
  return { active, paused, nextRunAt: nextRun?.nextRunAt ?? null };
}
