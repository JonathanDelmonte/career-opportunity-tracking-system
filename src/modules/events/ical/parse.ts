import ICAL from "ical.js";
import { isTimeZone, zonedTimeToUtc } from "@/lib/timezone";
import { SourceError } from "@/modules/sources/types";
import type { EventTime } from "../types";

/**
 * Leitura de calendários iCalendar (RFC 5545): agendas públicas do Luma e do Meetup, endereços .ics da
 * pessoa e arquivos importados. A biblioteca cuida do formato (linhas dobradas, escapes, repetições e
 * fusos definidos no próprio arquivo); aqui ficam os limites e a tradução para os tipos do Farol.
 */

export interface IcsEvent {
  uid: string;
  /** Data de início da ocorrência, nos eventos que se repetem. */
  recurrenceId: string | null;
  recurring: boolean;
  summary: string;
  description: string | null;
  location: string | null;
  url: string | null;
  organizer: string | null;
  categories: string[];
  start: EventTime;
  end: EventTime | null;
  timeZone: string | null;
  latitude: number | null;
  longitude: number | null;
  status: "CONFIRMED" | "TENTATIVE" | "CANCELLED" | null;
}

export interface IcsCalendar {
  name: string | null;
  timeZone: string | null;
  events: IcsEvent[];
  /** Ocorrências deixadas de fora pelo limite. */
  truncated: number;
}

export interface IcsOptions {
  /** Só ocorrências que terminam depois deste instante. */
  from: Date;
  /** E que começam antes deste. */
  until: Date;
  maxEvents?: number;
  maxOccurrences?: number;
}

/** Nomes de fuso do Outlook, quando o arquivo não traz a definição deles. */
const WINDOWS_ZONES: Record<string, string> = {
  "E. South America Standard Time": "America/Sao_Paulo",
  "SA Eastern Standard Time": "America/Fortaleza",
  "Central Brazilian Standard Time": "America/Cuiaba",
  "SA Western Standard Time": "America/Manaus",
  "Bahia Standard Time": "America/Bahia",
  "GMT Standard Time": "Europe/London",
  "Romance Standard Time": "Europe/Paris",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Central European Standard Time": "Europe/Warsaw",
  "E. Europe Standard Time": "Europe/Bucharest",
  "GTB Standard Time": "Europe/Athens",
  "Eastern Standard Time": "America/New_York",
  "Central Standard Time": "America/Chicago",
  "Mountain Standard Time": "America/Denver",
  "Pacific Standard Time": "America/Los_Angeles",
  "Argentina Standard Time": "America/Argentina/Buenos_Aires",
};

/** Fuso IANA de um TZID: aceita prefixos de alguns programas ("/mozilla.org/20050126_1/Europe/Rome"). */
function ianaZone(tzid: string | null | undefined): string | null {
  if (!tzid) return null;
  const id = tzid.trim().replace(/^"|"$/g, "");
  const direct = WINDOWS_ZONES[id] ?? id;
  if (isTimeZone(direct) && /\/|^UTC$|^GMT$/.test(direct)) return direct;
  const tail = /([A-Z][A-Za-z_]+\/[A-Z][A-Za-z_]+(?:\/[A-Z][A-Za-z_]+)?)$/.exec(id)?.[1];
  return tail && isTimeZone(tail) ? tail : null;
}

const pad = (n: number, size = 2) => String(n).padStart(size, "0");

type Converted = { time: EventTime; zone: string | null; instant: number };

/** Converte um horário do calendário: dia inteiro, instante exato ou, sem fuso algum, horário local. */
function convert(t: ICAL.Time, tzid: string | null, calendarZone: string | null): Converted {
  const day = `${pad(t.year, 4)}-${pad(t.month)}-${pad(t.day)}`;
  if (t.isDate) return { time: { date: day }, zone: null, instant: Date.UTC(t.year, t.month - 1, t.day) };
  if (t.zone?.tzid === "UTC") {
    const at = new Date(Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second));
    return { time: { at }, zone: calendarZone, instant: at.getTime() };
  }
  const named = ianaZone(tzid);
  if (named) {
    const at = zonedTimeToUtc({ year: t.year, month: t.month, day: t.day }, t.hour * 60 + t.minute, named);
    return { time: { at }, zone: named, instant: at.getTime() };
  }
  // Fuso definido só no próprio arquivo: a biblioteca calcula o instante pelas regras dele.
  if (tzid && t.zone && t.zone.tzid !== "floating" && t.zone.component) {
    const at = t.toJSDate();
    return { time: { at }, zone: calendarZone, instant: at.getTime() };
  }
  if (calendarZone) {
    const at = zonedTimeToUtc({ year: t.year, month: t.month, day: t.day }, t.hour * 60 + t.minute, calendarZone);
    return { time: { at }, zone: calendarZone, instant: at.getTime() };
  }
  return { time: { local: `${day}T${pad(t.hour)}:${pad(t.minute)}` }, zone: null, instant: Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute) };
}

const first = (c: ICAL.Component, name: string): string | null => {
  const v = c.getFirstPropertyValue(name);
  return v === null || v === undefined ? null : String(v).trim() || null;
};

/** O nome da agenda vem em campos que a biblioteca não conhece e entrega com os escapes ("Eventos\, SP"). */
const calendarName = (c: ICAL.Component): string | null => (first(c, "x-wr-calname") ?? first(c, "name"))?.replace(/\\n/gi, " ").replace(/\\([\\;,])/g, "$1") ?? null;

const tzidOf = (c: ICAL.Component, name: string): string | null => {
  const v = c.getFirstProperty(name)?.getParameter("tzid");
  return typeof v === "string" ? v : null;
};

/** DTEND de dia inteiro é o dia seguinte ao último: "16 a 18" termina em 17. */
function inclusiveEnd(end: Converted | null, start: Converted): EventTime | null {
  if (!end) return null;
  if (!("date" in end.time)) return end.instant > start.instant ? end.time : null;
  if (end.instant <= start.instant + 86_400_000) return null;
  const last = new Date(end.instant - 86_400_000);
  return { date: last.toISOString().slice(0, 10) };
}

export function parseCalendar(text: string, opts: IcsOptions): IcsCalendar {
  const maxEvents = opts.maxEvents ?? 1000;
  const maxOccurrences = opts.maxOccurrences ?? 60;
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 5000))) throw new SourceError("O endereço não devolveu um calendário (.ics).", "invalid_response");

  let roots: ICAL.Component[];
  try {
    const parsed = ICAL.parse(text.replace(/^\ufeff/, "")) as unknown[];
    roots = (Array.isArray(parsed[0]) ? (parsed as unknown[][]) : [parsed]).map((c) => new ICAL.Component(c as ConstructorParameters<typeof ICAL.Component>[0]));
  } catch {
    throw new SourceError("O calendário está num formato que não consegui ler.", "invalid_response");
  }

  const events: IcsEvent[] = [];
  let truncated = 0;
  let name: string | null = null;
  let calendarZone: string | null = null;

  for (const root of roots) {
    name ??= calendarName(root);
    const zone = ianaZone(first(root, "x-wr-timezone"));
    calendarZone ??= zone;

    const all = root.getAllSubcomponents("vevent");
    // Ocorrências alteradas de um evento que se repete vêm em separado, com RECURRENCE-ID.
    const exceptions = new Map<string, ICAL.Component[]>();
    const masters: ICAL.Component[] = [];
    for (const c of all) {
      const uid = first(c, "uid");
      if (uid && c.hasProperty("recurrence-id")) exceptions.set(uid, [...(exceptions.get(uid) ?? []), c]);
      else masters.push(c);
    }
    // Alteração sem o evento original no arquivo: vale sozinha.
    const masterUids = new Set(masters.map((c) => first(c, "uid")));
    for (const [uid, list] of exceptions) if (!masterUids.has(uid)) masters.push(...list);

    for (const component of masters) {
      try {
        if (!component.hasProperty("dtstart")) continue;
        const uid = first(component, "uid") ?? `${first(component, "summary") ?? ""}|${first(component, "dtstart") ?? ""}`;
        const event = new ICAL.Event(component, { exceptions: exceptions.get(uid) ?? [], strictExceptions: false });
        const recurring = event.isRecurring() && !event.isRecurrenceException();

        const push = (item: ICAL.Event, startTime: ICAL.Time, endTime: ICAL.Time | null, occurrence: ICAL.Time | null): "ok" | "past" | "future" | "full" => {
          const c = item.component;
          const start = convert(startTime, tzidOf(c, "dtstart"), zone);
          const hasEnd = c.hasProperty("dtend") || c.hasProperty("duration");
          const end = endTime && hasEnd ? convert(endTime, tzidOf(c, "dtend") ?? tzidOf(c, "dtstart"), zone) : null;
          const over = end ? end.instant : start.instant + (startTime.isDate ? 86_400_000 : 3 * 3_600_000);
          if (over <= opts.from.getTime()) return "past";
          if (start.instant >= opts.until.getTime()) return "future";
          if (events.length >= maxEvents) {
            truncated++;
            return "full";
          }
          const geo = c.getFirstPropertyValue("geo") as unknown;
          const [lat, lon] = Array.isArray(geo) ? geo.map(Number) : [NaN, NaN];
          const organizer = c.getFirstProperty("organizer")?.getParameter("cn");
          const status = first(c, "status")?.toUpperCase() ?? null;
          events.push({
            uid,
            recurrenceId: occurrence ? occurrence.toString() : null,
            recurring,
            summary: first(c, "summary") ?? "",
            description: first(c, "description"),
            location: first(c, "location"),
            url: first(c, "url"),
            organizer: typeof organizer === "string" ? organizer : null,
            categories: c.getAllProperties("categories").flatMap((p) => p.getValues().map(String)),
            start: start.time,
            end: inclusiveEnd(end, start),
            timeZone: start.zone,
            latitude: Number.isFinite(lat) ? lat! : null,
            longitude: Number.isFinite(lon) ? lon! : null,
            status: status === "CONFIRMED" || status === "TENTATIVE" || status === "CANCELLED" ? status : null,
          });
          return "ok";
        };

        if (!recurring) {
          push(event, event.startDate, event.endDate, null);
          continue;
        }
        const iterator = event.iterator();
        // Uma regra diária antiga tem milhares de datas passadas; o teto evita percorrer para sempre.
        for (let steps = 0, kept = 0; steps < 5000; steps++) {
          const next = iterator.next();
          if (!next) break;
          const details = event.getOccurrenceDetails(next);
          const result = push(details.item, details.startDate, details.endDate, next);
          if (result === "future" || result === "full") break;
          if (result === "ok" && ++kept >= maxOccurrences) {
            truncated++;
            break;
          }
        }
      } catch {
        // Um evento malformado não impede a leitura dos demais.
        truncated++;
      }
    }
  }
  return { name, timeZone: calendarZone, events, truncated };
}
