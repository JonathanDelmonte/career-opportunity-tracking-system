import type { EventFormat, EventStatus } from "@/generated/prisma/enums";
import { normalizeText } from "@/modules/sources/text";
import { dayIso, eventDays, type EventTiming } from "./timing";
import { placeLabel } from "./places";
import { FORMAT_LABELS, whenText } from "./present";
import { eventSourceLabel, isPageSource, sourceInText } from "./registry";

/** Mudanças que importam para quem salvou um evento: situação, data, horário, lugar e formato. */

export const CHANGE_KINDS = ["cancelled", "postponed", "restored", "date", "time", "place", "format", "missing", "back"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export interface EventChangeData {
  kind: ChangeKind;
  before: string | null;
  after: string | null;
}

export interface EventFacts extends EventTiming {
  timeZone: string | null;
  format: EventFormat | null;
  venue: string | null;
  address: string | null;
  city: string | null;
  cityKey: string | null;
  region: string | null;
  countryCode: string | null;
  status: EventStatus;
}

const place = (e: EventFacts) => [e.venue ?? e.address, placeLabel(e)].filter(Boolean).join(", ") || null;

/** Um texto que só completa o outro ("Loft SP" e "Loft SP, Rua X") não é mudança de lugar. */
function samePlace(a: string | null, b: string | null): boolean {
  const [x, y] = [normalizeText(a), normalizeText(b)];
  return x === y || (x.length > 3 && y.includes(x)) || (y.length > 3 && x.includes(y));
}

function placeChange(before: EventFacts, after: EventFacts): EventChangeData | null {
  // Um evento que virou online (ou o contrário) aparece como mudança de formato.
  if (after.format === "ONLINE") return null;
  const cityMoved = before.cityKey !== null && after.cityKey !== null && before.cityKey !== after.cityKey;
  const [was, is] = [before.venue ?? before.address, after.venue ?? after.address];
  if (cityMoved) return { kind: "place", before: place(before), after: place(after) };
  if (!is) return null;
  if (!was) return before.format === "ONLINE" ? null : { kind: "place", before: null, after: place(after) };
  const same = samePlace(before.venue, after.venue) || (before.address !== null && after.address !== null && samePlace(before.address, after.address));
  return same || samePlace(was, is) ? null : { kind: "place", before: place(before), after: place(after) };
}

function timingChange(before: EventFacts, after: EventFacts, now: Date): EventChangeData | null {
  const zone = after.timeZone ?? before.timeZone ?? "America/Sao_Paulo";
  const [a, b] = [eventDays({ ...before, timeZone: zone }), eventDays({ ...after, timeZone: zone })];
  const text = (e: EventFacts) => whenText({ ...e, timeZone: zone, format: null }, zone, now);
  if (dayIso(a.start) !== dayIso(b.start) || dayIso(a.end) !== dayIso(b.end)) {
    // Mesma data de início e um fim que antes ninguém informava: é complemento, não mudança.
    const onlyEnd = dayIso(a.start) === dayIso(b.start) && before.endsAt === null;
    return onlyEnd && !before.allDay ? null : { kind: "date", before: text(before), after: text(after) };
  }
  if (after.allDay) return null;
  if (before.allDay) return { kind: "time", before: null, after: text(after) };
  const moved = before.startsAt.getTime() !== after.startsAt.getTime();
  const endMoved = before.endsAt !== null && after.endsAt !== null && before.endsAt.getTime() !== after.endsAt.getTime();
  return moved || endMoved ? { kind: "time", before: text(before), after: text(after) } : null;
}

export function detectChanges(before: EventFacts, after: EventFacts, now: Date): EventChangeData[] {
  const out: EventChangeData[] = [];
  if (before.status !== after.status)
    out.push({ kind: after.status === "CANCELLED" ? "cancelled" : after.status === "POSTPONED" ? "postponed" : "restored", before: null, after: null });
  const timing = timingChange(before, after, now);
  if (timing) out.push(timing);
  if (before.format && after.format && before.format !== after.format) out.push({ kind: "format", before: FORMAT_LABELS[before.format], after: FORMAT_LABELS[after.format] });
  const where = placeChange(before, after);
  if (where) out.push(where);
  return out;
}

const TITLES: Record<ChangeKind, string> = {
  cancelled: "Cancelado",
  postponed: "Adiado",
  restored: "Voltou a ser previsto",
  date: "Nova data",
  time: "Novo horário",
  place: "Novo local",
  format: "Novo formato",
  missing: "Saiu da lista da fonte",
  back: "Voltou à lista da fonte",
};

/** Rótulo de uma mudança: "Novo horário", ou "Horário divulgado" quando antes não havia. */
export function changeLabel(change: EventChangeData, source?: string): string {
  if (source && isPageSource(source) && change.kind === "missing") return "Página fora do ar";
  if (source && isPageSource(source) && change.kind === "back") return "Página de volta ao ar";
  if (change.before === null && change.kind === "time") return "Horário divulgado";
  if (change.before === null && change.kind === "place") return "Local divulgado";
  return TITLES[change.kind] ?? "Mudança";
}

/** Frase do histórico e da notificação. `source` é a chave da fonte. */
export function changeSentence(change: EventChangeData, source: string): string {
  const who = isPageSource(source) ? "Página do evento" : eventSourceLabel(source);
  switch (change.kind) {
    case "cancelled":
      return `${who}: o evento foi cancelado.`;
    case "postponed":
      return `${who}: o evento foi adiado. A data mostrada pode não valer mais.`;
    case "restored":
      return `${who}: o evento voltou a constar como previsto.`;
    case "missing":
      return isPageSource(source)
        ? "A página do evento saiu do ar. Isso não quer dizer que ele foi cancelado: confira com a organização."
        : `O evento não aparece mais ${sourceInText(source, "n")}. Isso não quer dizer que foi cancelado: confira na página oficial.`;
    case "back":
      return isPageSource(source) ? "A página do evento voltou ao ar." : `O evento voltou a aparecer ${sourceInText(source, "n")}.`;
    default:
      return change.before ? `${changeLabel(change)}: ${change.after ?? "não informado"} (antes: ${change.before}).` : `${changeLabel(change)}: ${change.after}.`;
  }
}

/** Da mais para a menos urgente: a primeira dá o título da notificação. */
export const CHANGE_ORDER: ChangeKind[] = ["cancelled", "postponed", "date", "time", "place", "format", "restored", "missing", "back"];
