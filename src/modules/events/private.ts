import "server-only";
import { prisma } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { SafeFetchError } from "@/lib/safe-fetch";
import type { Event, Prisma } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { syncCalendarsSoon } from "@/modules/calendars/soon";
import { NotFoundError } from "@/modules/profiles/access";
import { cleanCategories } from "./categories";
import type { EventPage } from "./connectors/page";
import { eventFromForm, formFromPage, type EventFormInput, type EventFormValues } from "./event-form";
import { eventUrlKey, finishEvent, normalizeEvent } from "./normalize";
import { cleanPageUrl, mayReadAlone, readPage } from "./page-reader";
import { EventError, setSavedStatus } from "./saved";
import { profileTimeZone } from "./settings";
import { markEventsMissing, upsertEvents } from "./store";
import type { MissingKey, NormalizedEvent } from "./types";

/**
 * Eventos que a própria pessoa registra, por link ou à mão. Só o perfil dela os vê. Os registrados por
 * link são conferidos uma vez por dia na página oficial, quando o site permite.
 */

const LINKS_PER_HOUR = 30;
const PRIVATE_MAX = 500;
const CHECK_EVERY_MS = 24 * 3_600_000;
/** Eventos que a pessoa pode editar. Os de agendas .ics voltariam ao que a agenda diz na leitura seguinte. */
export const EDITABLE_SOURCES = ["link", "manual", "web"] as const;
type EditableSource = (typeof EDITABLE_SOURCES)[number];
export const isEditable = (e: { source: string; ownerProfileId: string | null }) => e.ownerProfileId !== null && (EDITABLE_SOURCES as readonly string[]).includes(e.source);

const linkId = (profileId: string, url: string) => `${profileId}:${sha256Hex(url).slice(0, 24)}`;

// ───────────────────────────── O que a página dizia ─────────────────────────────

const PAGE_GROUPS = {
  timing: ["startsAt", "endsAt", "allDay", "timeZone"],
  format: ["format"],
  place: ["venue", "address", "city", "cityKey", "region", "countryCode", "latitude", "longitude"],
  status: ["status"],
  soldOut: ["soldOut"],
  deadline: ["registrationDeadline"],
  price: ["isFree", "priceMin", "priceMax", "priceCurrency", "priceText"],
} as const satisfies Record<string, readonly (keyof NormalizedEvent)[]>;
type PageGroup = keyof typeof PAGE_GROUPS;
type PageFacts = Partial<Record<PageGroup, unknown[]>>;

const factsOf = (e: Pick<NormalizedEvent, (typeof PAGE_GROUPS)[PageGroup][number]>): PageFacts =>
  Object.fromEntries(Object.entries(PAGE_GROUPS).map(([group, keys]) => [group, keys.map((k) => JSON.parse(JSON.stringify(e[k as keyof typeof e] ?? null)) as unknown)]));

/** Um evento gravado, de volta ao formato em que os conectores entregam. */
export function toNormalized(e: Event): NormalizedEvent {
  const { source, externalId, feedKey, seriesKey, title, description, url, sourceUrl, registrationUrl, registrationDeadline, cfpUrl, cfpEndsAt, startsAt, endsAt, allDay, timeZone, lastsUntil, format, venue, address, city, cityKey, region, countryCode, latitude, longitude, isFree, priceMin, priceMax, priceCurrency, priceText, organizer, audience, requirements, minAge, maxAge, language, tags, status, soldOut, searchText, dedupKey, urlKey, contentHash } = e;
  return { source: source as NormalizedEvent["source"], externalId, feedKey, seriesKey, title, description, url, sourceUrl, registrationUrl, registrationDeadline, cfpUrl, cfpEndsAt, startsAt, endsAt, allDay, timeZone, lastsUntil, format, venue, address, city, cityKey, region, countryCode, latitude, longitude, isFree, priceMin, priceMax, priceCurrency, priceText, organizer, audience, requirements, minAge, maxAge, language, categories: cleanCategories(e.categories), tags, status, soldOut, missing: e.missing as MissingKey[], searchText, dedupKey, urlKey, contentHash };
}

function fromPage(profileId: string, page: EventPage, url: string, timeZone: string, now: Date): NormalizedEvent | null {
  if (!page.start) return null;
  return normalizeEvent("link", { ...page.data, externalId: linkId(profileId, url), title: page.title, start: page.start, url: page.data.url ?? url, sourceUrl: url }, { defaultTimeZone: timeZone, now });
}

// ───────────────────────────── Registrar por link ─────────────────────────────

/** Evento já conhecido com este endereço (público ou do perfil), de preferência o que ainda vai acontecer. */
async function knownByUrl(profileId: string, url: string, now: Date): Promise<string | null> {
  const page = eventUrlKey(url, "")!;
  const found = await prisma.event.findMany({
    where: {
      AND: [{ OR: [{ ownerProfileId: null, missingSince: null }, { ownerProfileId: profileId }] }, { OR: [{ urlKey: { startsWith: page } }, { url }, { sourceUrl: url }, { registrationUrl: url }, { externalId: linkId(profileId, url) }] }],
    },
    select: { id: true, canonicalId: true, lastsUntil: true, urlKey: true, url: true, sourceUrl: true, registrationUrl: true, externalId: true },
    orderBy: { startsAt: "asc" },
    take: 50,
  });
  // No LIKE do banco, "_" vale por qualquer letra: a comparação exata é feita aqui.
  const rows = found.filter((r) => r.urlKey?.startsWith(page) || [r.url, r.sourceUrl, r.registrationUrl].includes(url) || r.externalId === linkId(profileId, url));
  // Uma página com várias datas não diz qual delas a pessoa quer.
  const next = rows.filter((r) => r.lastsUntil > now);
  const roots = new Set(next.map((r) => r.canonicalId ?? r.id));
  return roots.size === 1 ? [...roots][0]! : null;
}

export type LinkRegistration =
  | { kind: "saved"; eventId: string; existing: boolean; several: number }
  /** A página não trouxe o suficiente: a pessoa completa o formulário. */
  | { kind: "form"; values: EventFormValues; message: string };

export async function registerEventLink(userId: string, profileId: string, rawUrl: string, meta: RequestMeta, now = new Date()): Promise<LinkRegistration> {
  let url: string;
  try {
    url = cleanPageUrl(rawUrl).toString();
  } catch (err) {
    throw new EventError(err instanceof SafeFetchError ? err.message : "Endereço inválido.", "url");
  }
  const recent = await prisma.auditLog.count({ where: { userId, action: "event.link.register", createdAt: { gt: new Date(now.getTime() - 3_600_000) } } });
  if (recent >= LINKS_PER_HOUR) throw new EventError(`O limite é de ${LINKS_PER_HOUR} links por hora. Tente de novo mais tarde.`, "url");
  const registered = (eventId: string, metadata: Prisma.InputJsonValue) => audit({ action: "event.link.register", userId, profileId, entityType: "event", entityId: eventId, metadata, ...meta });
  const host = new URL(url).hostname;

  const known = await knownByUrl(profileId, url, now);
  if (known) {
    await keepSaved(userId, profileId, known, meta, now);
    await registered(known, { host, read: "existing" });
    return { kind: "saved", eventId: known, existing: true, several: 0 };
  }

  const timeZone = await profileTimeZone(profileId);
  const reading = await readPage(url, { automatic: false, now });
  if (reading.kind === "gone") throw new EventError("A página não existe mais. Confira o endereço.", "url");
  const page = reading.kind === "read" ? reading.page : null;
  const event = page ? fromPage(profileId, page, url, timeZone, now) : null;
  if (!event || !page) {
    await registered(url.slice(0, 60), { host, read: reading.kind === "read" ? "partial" : reading.kind });
    return {
      kind: "form",
      values: formFromPage(page, url, timeZone),
      message: reading.kind === "read" ? "A página não informa a data de um jeito que o Farol consiga ler. Complete os dados abaixo." : `${reading.message} Preencha os dados abaixo para registrar mesmo assim.`,
    };
  }
  await checkRoom(profileId);
  const eventId = await storeOwn(profileId, event, { pageFacts: factsOf(event), url, now });
  await keepSaved(userId, profileId, eventId, meta, now);
  await registered(eventId, { host, read: page.from });
  return { kind: "saved", eventId, existing: false, several: page.found > 1 ? page.found : 0 };
}

/** Salva no calendário sem rebaixar quem já marcou interesse ou inscrição. */
async function keepSaved(userId: string, profileId: string, eventId: string, meta: RequestMeta, now: Date): Promise<void> {
  if (!(await prisma.savedEvent.count({ where: { profileId, eventId } }))) await setSavedStatus(userId, profileId, eventId, "SAVED", meta, now);
}

async function checkRoom(profileId: string): Promise<void> {
  const count = await prisma.event.count({ where: { ownerProfileId: profileId, source: { in: ["link", "manual"] } } });
  if (count >= PRIVATE_MAX) throw new EventError(`Cada perfil pode ter até ${PRIVATE_MAX} eventos registrados. Exclua os que não interessam mais.`);
}

async function storeOwn(profileId: string, event: NormalizedEvent, opts: { pageFacts: PageFacts | null; url: string | null; now: Date }): Promise<string> {
  const [ref] = await upsertEvents([event], { ownerProfileId: profileId, byOwner: true, now: opts.now });
  if (!ref) throw new EventError("Não foi possível guardar este evento.");
  const checks = event.source === "link" && opts.url !== null && event.lastsUntil > opts.now && mayReadAlone(new URL(opts.url).hostname);
  await prisma.event.update({ where: { id: ref.id }, data: { ...(opts.pageFacts ? { pageFacts: opts.pageFacts as Prisma.InputJsonValue } : {}), nextCheckAt: checks ? new Date(opts.now.getTime() + CHECK_EVERY_MS) : null } });
  return ref.id;
}

// ───────────────────────────── Cadastro, edição e exclusão ─────────────────────────────

/** Cadastra um evento preenchido pela pessoa. `link`: o endereço que ela colou e que não pôde ser lido por inteiro. */
export async function createEvent(userId: string, profileId: string, input: EventFormInput, opts: { link: string | null; meta: RequestMeta; now?: Date }): Promise<string> {
  const now = opts.now ?? new Date();
  await checkRoom(profileId);
  const viewerZone = await profileTimeZone(profileId);
  let link: string | null = null;
  if (opts.link) {
    try {
      link = cleanPageUrl(opts.link).toString();
    } catch {
      link = null;
    }
  }
  const externalId = link ? linkId(profileId, link) : `${profileId}:${randomToken(12)}`;
  if (link && (await prisma.event.count({ where: { source: "link", externalId } }))) throw new EventError("Este link já está registrado no perfil.", "url");
  const event = eventFromForm(input, { source: link ? "link" : "manual", externalId, viewerZone, now });
  if (!event) throw new EventError("Confira a data do evento.", "startDate");
  const eventId = await storeOwn(profileId, finishEvent({ ...event, sourceUrl: link }), { pageFacts: null, url: link, now });
  await setSavedStatus(userId, profileId, eventId, "SAVED", opts.meta, now);
  await audit({ action: "event.create", userId, profileId, entityType: "event", entityId: eventId, metadata: { source: event.source }, ...opts.meta });
  return eventId;
}

/** Evento que a pessoa pode editar, ou erro de "não encontrado". */
export async function ownEvent(userId: string, eventId: string): Promise<Event> {
  const event = eventId && typeof eventId === "string" ? await prisma.event.findFirst({ where: { id: eventId, source: { in: [...EDITABLE_SOURCES] }, ownerProfile: { userId } } }) : null;
  if (!event) throw new NotFoundError("Evento não encontrado");
  return event;
}

export async function updateEvent(userId: string, eventId: string, input: EventFormInput, meta: RequestMeta, now = new Date()): Promise<Event> {
  const current = await ownEvent(userId, eventId);
  const profileId = current.ownerProfileId!;
  const event = eventFromForm(input, { source: current.source as EditableSource, externalId: current.externalId, viewerZone: await profileTimeZone(profileId), existing: current, now });
  if (!event) throw new EventError("Confira a data do evento.", "startDate");
  await storeOwn(profileId, event, { pageFacts: null, url: current.sourceUrl, now });
  syncCalendarsSoon(profileId);
  await audit({ action: "event.edit", userId, profileId, entityType: "event", entityId: current.id, ...meta });
  return current;
}

/** "Conferi os dados": o evento lido por IA deixa de contar como incompleto por isso. */
export async function confirmEvent(userId: string, eventId: string, meta: RequestMeta, now = new Date()): Promise<Event> {
  const current = await ownEvent(userId, eventId);
  if (current.missing.includes("check")) {
    const { missing, ...facts } = toNormalized(current);
    await upsertEvents([finishEvent(facts, { tentative: missing.includes("tentative") })], { ownerProfileId: current.ownerProfileId, byOwner: true, now });
    await audit({ action: "event.edit", userId, profileId: current.ownerProfileId, entityType: "event", entityId: current.id, metadata: { confirmed: true }, ...meta });
  }
  return current;
}

export async function deleteEvent(userId: string, eventId: string, meta: RequestMeta): Promise<Event> {
  const event = await ownEvent(userId, eventId);
  await prisma.event.delete({ where: { id: event.id } });
  syncCalendarsSoon(event.ownerProfileId!);
  await audit({ action: "event.delete", userId, profileId: event.ownerProfileId, entityType: "event", entityId: event.id, metadata: { source: event.source }, ...meta });
  return event;
}

// ───────────────────────────── Conferência da página ─────────────────────────────

export type CheckOutcome = { status: "same" | "changed" | "partial" | "gone" | "error" | "refused"; message: string };

const GONE = "A página não foi encontrada.";

/** Relê a página de um evento registrado por link e aplica só o que mudou nela. */
export async function checkLinkEvent(event: Event, opts: { automatic: boolean; now?: Date; robots?: Map<string, Promise<string | null>> }): Promise<CheckOutcome> {
  const now = opts.now ?? new Date();
  const profileId = event.ownerProfileId!;
  const url = event.sourceUrl ?? event.url;
  if (!url) return { status: "error", message: "Este evento não tem link." };
  const next = event.lastsUntil > now && mayReadAlone(new URL(url).hostname) ? new Date(now.getTime() + CHECK_EVERY_MS) : null;
  const note = (checkError: string | null, data: Prisma.EventUpdateInput = {}) => prisma.event.update({ where: { id: event.id }, data: { checkError, nextCheckAt: next, ...data } });

  const reading = await readPage(url, { automatic: opts.automatic, now, robots: opts.robots });
  if (reading.kind === "refused") {
    await note(reading.message, { nextCheckAt: null });
    return { status: "refused", message: reading.message };
  }
  if (reading.kind === "error") {
    await note(reading.message);
    return { status: "error", message: reading.message };
  }
  if (reading.kind === "gone") {
    // Uma falha isolada não é sumiço: só na segunda leitura seguida sem a página.
    if (event.checkError === GONE && !event.missingSince) await markEventsMissing([event.id], now);
    await note(GONE);
    return { status: "gone", message: GONE };
  }
  const fresh = reading.page ? fromPage(profileId, reading.page, url, event.timeZone ?? (await profileTimeZone(profileId)), now) : null;
  if (!fresh) {
    await note("A página abriu, mas não trouxe a data do evento de um jeito que o Farol consiga ler.", { checkedAt: now });
    return { status: "partial", message: "A página abriu, mas o Farol não conseguiu ler a data nela. Confira direto no site." };
  }
  const facts = factsOf(fresh);
  const before = event.pageFacts as PageFacts | null;
  // Sem leitura anterior, esta vira a base de comparação: o que a pessoa preencheu não é trocado.
  const moved = before ? (Object.keys(PAGE_GROUPS) as PageGroup[]).filter((g) => JSON.stringify(before[g]) !== JSON.stringify(facts[g])) : [];
  const { missing, ...current } = toNormalized(event);
  const patch = Object.fromEntries(moved.flatMap((g) => PAGE_GROUPS[g].map((k) => [k, fresh[k]])));
  const updated = finishEvent({ ...current, ...patch }, { tentative: missing.includes("tentative"), needsCheck: missing.includes("check") });
  await upsertEvents([updated], { ownerProfileId: profileId, now });
  await note(null, { pageFacts: facts as Prisma.InputJsonValue, checkedAt: now });
  return moved.length ? { status: "changed", message: "A página mudou, e o evento foi atualizado." } : { status: "same", message: "Nada mudou na página." };
}

/** Conferência diária dos eventos registrados por link que ainda vão acontecer. */
export async function checkDueLinkEvents(opts: { deadline: number; now?: Date }): Promise<{ checked: number; changed: number }> {
  const now = opts.now ?? new Date();
  const robots = new Map<string, Promise<string | null>>();
  let [checked, changed] = [0, 0];
  while (Date.now() < opts.deadline - 15_000) {
    const [due] = await prisma.event.findMany({ where: { source: "link", nextCheckAt: { lte: now }, lastsUntil: { gt: now } }, orderBy: { nextCheckAt: "asc" }, take: 1 });
    if (!due) break;
    // A reserva empurra a próxima conferência: duas rodadas simultâneas não leem a mesma página.
    const { count } = await prisma.event.updateMany({ where: { id: due.id, nextCheckAt: due.nextCheckAt }, data: { nextCheckAt: new Date(now.getTime() + 3_600_000) } });
    if (!count) continue;
    const outcome = await checkLinkEvent(due, { automatic: true, now, robots });
    checked++;
    if (outcome.status === "changed") changed++;
  }
  return { checked, changed };
}

/** "Conferir agora", pedido pela pessoa. */
export async function checkNow(userId: string, eventId: string): Promise<CheckOutcome> {
  const event = await ownEvent(userId, eventId);
  if (event.source !== "link") throw new EventError("Só os eventos registrados por link têm uma página para conferir.");
  if (Date.now() - event.checkedAt.getTime() < 60_000) throw new EventError("A página acabou de ser lida. Tente de novo em um minuto.");
  return checkLinkEvent(event, { automatic: false });
}
