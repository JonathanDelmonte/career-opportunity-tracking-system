import "server-only";
import { prisma } from "@/lib/db";
import { parseDateInput, utcParts } from "@/lib/dates";
import { zonedParts } from "@/lib/timezone";
import type { Prisma, SearchOperation } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { classifyEvent } from "@/modules/events/categories";
import { criteriaOfOperation, criteriaTitle, HORIZON_OPTIONS, isEmptyCriteria, type EventCriteria } from "@/modules/events/criteria";
import { withHomeCountry, type EventView } from "@/modules/events/params";
import { profileHome, profileTimeZone } from "@/modules/events/settings";
import { DEFAULT_EVENT_SOURCES, EVENT_INTERVAL_DEFAULT } from "@/modules/events/types";
import { NotFoundError } from "@/modules/profiles/access";
import { grantAutomatedSearch } from "./consent";
import type { EventOperationInput } from "./event-schemas";
import { OPERATION_NAME_MAX } from "./options";
import { assertRoomForOperation, autoRunConsent, getOwnedOperation } from "./service";

/** Operações de eventos: o mesmo ciclo das de vagas, com critérios próprios. */

/** Período padrão: longe o bastante para se programar, perto o bastante para a fonte já ter a data. */
const DEFAULT_OPERATION_HORIZON = 90;

/** Uma operação olha sempre para a frente: as datas marcadas na busca viram um número de dias. */
function horizonOf(c: EventCriteria, now: Date, timeZone: string): number {
  if (c.horizonDays) return HORIZON_OPTIONS.find((d) => d >= c.horizonDays!) ?? 365;
  const until = c.until ? parseDateInput(c.until) : null;
  if (!until) return DEFAULT_OPERATION_HORIZON;
  const today = zonedParts(now, timeZone);
  const day = utcParts(until);
  const days = Math.round((Date.UTC(day.year, day.month - 1, day.day) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000);
  return HORIZON_OPTIONS.find((d) => d >= days) ?? 365;
}

/**
 * Rascunho de operação: os critérios da busca aberta na tela ou, sem busca, as áreas de interesse do
 * perfil e o país onde a pessoa mora.
 */
export async function eventOperationDraft(profileId: string, view: EventView, now = new Date()) {
  const [home, prefs, timeZone] = await Promise.all([
    profileHome(profileId),
    prisma.profilePreferences.findUnique({ where: { profileId }, select: { desiredAreas: true, desiredRoles: true } }),
    profileTimeZone(profileId),
  ]);
  const fromSearch = !isEmptyCriteria(view.criteria) || view.anywhere;
  const criteria = { ...withHomeCountry(view, home.country).criteria };
  if (!fromSearch) criteria.categories = classifyEvent({ title: [...(prefs?.desiredAreas ?? []), ...(prefs?.desiredRoles ?? [])].join(" · "), tags: [] });
  return {
    ...valuesFromCriteria({ ...criteria, horizonDays: horizonOf(criteria, now, timeZone) }),
    name: fromSearch ? criteriaTitle({ ...criteria, horizonDays: null, from: null, until: null }).slice(0, OPERATION_NAME_MAX) : "",
    objective: "",
    sources: [...DEFAULT_EVENT_SOURCES] as string[],
    intervalMinutes: EVENT_INTERVAL_DEFAULT as number,
    autoRun: true,
    notify: true,
    notifyOutside: true,
  };
}

function valuesFromCriteria(c: EventCriteria) {
  return {
    categories: c.categories as string[],
    keywords: c.keywords,
    excludedKeywords: c.excludedKeywords,
    places: c.places,
    cities: c.cities,
    excludedCountries: c.excludedCountries,
    formats: c.formats as string[],
    horizonDays: c.horizonDays ?? DEFAULT_OPERATION_HORIZON,
    freeOnly: c.freeOnly,
    languages: c.languages,
  };
}

export type EventOperationValues = Awaited<ReturnType<typeof eventOperationDraft>>;

export function eventOperationValues(op: SearchOperation): EventOperationValues {
  return {
    ...valuesFromCriteria(criteriaOfOperation(op)),
    name: op.name,
    objective: op.objective ?? "",
    sources: op.sources,
    intervalMinutes: op.intervalMinutes ?? EVENT_INTERVAL_DEFAULT,
    autoRun: op.autoRun,
    notify: op.notify,
    notifyOutside: op.notifyOutside,
  };
}

function dataFrom(input: EventOperationInput) {
  return {
    name: input.name,
    objective: input.objective,
    eventCategories: input.categories,
    keywords: input.keywords,
    excludedKeywords: input.excludedKeywords,
    countries: input.places,
    cities: input.cities,
    excludedCountries: input.excludedCountries,
    eventFormats: input.formats,
    horizonDays: input.horizonDays,
    freeOnly: input.freeOnly,
    languages: input.languages,
    sources: input.sources,
    intervalMinutes: input.intervalMinutes,
    autoRun: input.autoRun,
    notify: input.notify,
    notifyOutside: input.notifyOutside,
  } satisfies Prisma.SearchOperationUncheckedUpdateInput;
}

export async function createEventOperation(userId: string, profileId: string, input: EventOperationInput, opts: { consent: boolean; meta: RequestMeta }) {
  await assertRoomForOperation(userId, profileId);
  const grant = await autoRunConsent(userId, profileId, input.autoRun, opts.consent, "EVENTS");
  if (grant) await grantAutomatedSearch(userId, profileId, opts.meta, "EVENTS");
  const op = await prisma.searchOperation.create({ data: { profileId, kind: "EVENTS", ...dataFrom(input), status: "ACTIVE", nextRunAt: new Date() } });
  await audit({ action: "operation.create", userId, profileId, entityType: "operation", entityId: op.id, metadata: { kind: "EVENTS", sources: op.sources }, ...opts.meta });
  return op;
}

export async function updateEventOperation(userId: string, operationId: string, input: EventOperationInput, opts: { consent: boolean; meta: RequestMeta }) {
  const current = await getOwnedOperation(userId, operationId);
  if (current.kind !== "EVENTS") throw new NotFoundError("Operação não encontrada");
  const grant = await autoRunConsent(userId, current.profileId, input.autoRun, opts.consent, "EVENTS");
  if (grant) await grantAutomatedSearch(userId, current.profileId, opts.meta, "EVENTS");
  const op = await prisma.searchOperation.update({
    where: { id: current.id },
    data: { ...dataFrom(input), nextRunAt: current.status === "ACTIVE" ? new Date() : current.nextRunAt },
  });
  await audit({ action: "operation.update", userId, profileId: current.profileId, entityType: "operation", entityId: op.id, ...opts.meta });
  return op;
}
