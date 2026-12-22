import { z } from "zod";
import { countryName, isCountryCode } from "@/lib/countries";
import { addDays, zonedTimeToUtc } from "@/lib/timezone";
import { parseDateInput, utcParts, type DateParts } from "@/lib/dates";
import { containsPhrase, normalizeText, oneLine } from "@/modules/sources/text";
import { datesWithin, findDates, mentionsDay, mentionsTime } from "./dates-in-text";
import { detectPrice, parseAmount } from "./facts";
import { findCity } from "./places";
import { eventTitleKey } from "./normalize";
import type { EventTime, RawEvent } from "./types";

/**
 * Eventos que a IA lê no texto de uma página. A IA só aponta: o código confere cada fato no texto e
 * descarta o que não está escrito lá. Sem nome ou data conferidos, não há evento.
 */

export const EVENTS_PER_PAGE = 10;

export const EventsOutput = z.object({
  events: z
    .array(
      z.object({
        title: z.string().describe("Nome do evento, copiado da página."),
        summary: z.string().nullable().describe("Do que se trata, em português, em até duas frases, só com o que a página diz."),
        startDate: z.string().describe("Data de início, AAAA-MM-DD."),
        endDate: z.string().nullable().describe("Data de término, AAAA-MM-DD, se for outra."),
        startTime: z.string().nullable().describe("Horário de início, HH:MM em 24 horas, no horário do lugar."),
        endTime: z.string().nullable().describe("Horário de término, HH:MM em 24 horas."),
        format: z.enum(["ONSITE", "ONLINE", "HYBRID"]).nullable().describe("Presencial, online ou híbrido, se a página disser."),
        venue: z.string().nullable().describe("Nome do local, copiado da página."),
        city: z.string().nullable().describe("Cidade, copiada da página."),
        country: z.string().nullable().describe("País, código ISO de duas letras."),
        free: z.boolean().nullable().describe("true se a página disser que é gratuito; false se cobrar; null se não disser."),
        price: z.string().nullable().describe("Preço copiado da página."),
        organizer: z.string().nullable().describe("Organização responsável (nunca o nome de uma pessoa), copiada da página."),
        audience: z.string().nullable().describe("Público-alvo, em português, se a página disser."),
        requirements: z.string().nullable().describe("Requisitos de participação, em português, se a página disser."),
        minAge: z.number().int().nullable().describe("Idade mínima, se a página disser."),
        registrationDeadline: z.string().nullable().describe("Último dia de inscrição, AAAA-MM-DD, se a página disser."),
      }),
    )
    .describe(`Até ${EVENTS_PER_PAGE} eventos que ainda vão acontecer, os mais ligados ao assunto primeiro. Lista vazia se não houver.`),
});
export type ExtractedEvent = z.infer<typeof EventsOutput>["events"][number];

/** Trecho da página que vai para a IA: o começo e o entorno das datas. */
export function eventExcerpt(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max / 3);
  const parts: [number, number][] = [[0, head]];
  let used = head;
  for (const d of findDates(text)) {
    if (used >= max) break;
    const last = parts[parts.length - 1]!;
    const [from, to] = [Math.max(last[1], d.index - 300), Math.min(text.length, d.index + 500)];
    if (to <= last[1]) continue;
    const size = Math.min(to - from, max - used);
    if (from === last[1]) last[1] = from + size;
    else parts.push([from, from + size]);
    used += size;
  }
  return parts.map(([a, b]) => text.slice(a, b).trim()).join("\n[…]\n");
}

/** A página cita alguma data dentro da janela? Sem isso, não vale gastar uma leitura por IA. */
export function hasDateWithin(page: { title: string; text: string }, from: DateParts, until: DateParts): boolean {
  return datesWithin(`${page.title}\n${page.text}`, from, until).length > 0;
}

const SMALL = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "em", "para", "the", "of", "and", "for", "in", "on", "to"]);

/** O nome aparece na página: inteiro ou com pelo menos quatro em cada cinco palavras. */
function titleOnPage(title: string, plain: string): boolean {
  const name = normalizeText(title);
  if (name.length < 3) return false;
  if (plain.includes(name)) return true;
  const words = name.split(" ").filter((w) => !SMALL.has(w));
  return words.length >= 2 && words.filter((w) => containsPhrase(plain, w)).length / words.length >= 0.8;
}

const FREE_WORD = /\b(gratuit[oae]?s?|gratis|gratuitamente|free|franca|kostenlos|kostenfrei|sem custo|libero)\b/;

export interface CheckContext {
  page: { url: string; title: string; text: string };
  /** Só entram eventos que terminam depois deste dia. */
  today: DateParts;
  /** Prefixo da identificação (o perfil e a página). */
  idPrefix: string;
  /** Fuso usado quando a cidade não informa um. */
  timeZone: string;
}

export interface CheckedEvents {
  events: RawEvent[];
  /** Eventos que a IA apontou e que a conferência recusou. */
  refused: number;
}

/** Confere o que a IA leu e devolve só os eventos cujos fatos estão na página. */
export function checkExtracted(list: ExtractedEvent[], ctx: CheckContext): CheckedEvents {
  const text = `${ctx.page.title}\n${ctx.page.text}`;
  const plain = normalizeText(text);
  const dates = findDates(text);
  const onPage = (value: string | null, max = 200): string | null => {
    const clean = oneLine(value, max);
    return clean && plain.includes(normalizeText(clean)) && normalizeText(clean).length >= 2 ? clean : null;
  };
  const dayOf = (value: string | null): DateParts | null => {
    const date = parseDateInput(value);
    const day = date ? utcParts(date) : null;
    return day && mentionsDay(dates, text, day) ? day : null;
  };
  const iso = (d: DateParts) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  const seen = new Set<string>();
  const events: RawEvent[] = [];
  let refused = 0;

  for (const e of list.slice(0, EVENTS_PER_PAGE)) {
    const title = oneLine(e.title, 240);
    const start = dayOf(e.startDate);
    if (!title || !titleOnPage(title, plain) || !start) {
      refused++;
      continue;
    }
    const lastDay = dayOf(e.endDate);
    const end = lastDay && iso(lastDay) > iso(start) ? lastDay : null;
    if (iso(end ?? start) < iso(ctx.today)) continue;
    const key = `${eventTitleKey(title)}|${iso(start)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const startTime = e.startTime && mentionsTime(text, e.startTime) ? e.startTime : null;
    const endTime = startTime && e.endTime && mentionsTime(text, e.endTime) ? e.endTime : null;
    const at = (day: DateParts, time: string | null): EventTime => (time ? { local: `${iso(day)}T${time.padStart(5, "0")}` } : { date: iso(day) });
    // Término depois da meia-noite: "das 19h à 1h".
    const endDay = end ?? (endTime && startTime && endTime.padStart(5, "0") < startTime.padStart(5, "0") ? addDays(start, 1) : start);

    const city = onPage(e.city, 120);
    const code = e.country?.trim().toUpperCase() ?? "";
    const named = isCountryCode(code) && (Boolean(city && findCity(city, { country: code })) || [countryName(code, "pt"), countryName(code, "en")].some((name) => containsPhrase(plain, normalizeText(name))));
    const price = onPage(e.price, 200);
    const amount = price ? detectPrice(price) : null;
    const deadline = dayOf(e.registrationDeadline);
    const age = e.minAge && e.minAge >= 3 && e.minAge <= 60 && containsPhrase(plain, String(e.minAge)) ? e.minAge : null;
    events.push({
      externalId: `${ctx.idPrefix}:${key}`,
      title,
      description: oneLine(e.summary, 500),
      url: ctx.page.url,
      sourceUrl: ctx.page.url,
      start: at(start, startTime),
      end: end || endTime ? at(endDay, startTime ? (endTime ?? null) : null) : null,
      format: e.format === "ONLINE" && city ? null : e.format,
      venue: onPage(e.venue),
      city: e.format === "ONLINE" ? null : city,
      country: named ? code : null,
      isFree: e.free === true && FREE_WORD.test(plain) ? true : e.free === false && price && (amount?.min ?? parseAmount(price) ?? 0) > 0 ? false : null,
      priceText: price,
      organizer: onPage(e.organizer, 120),
      audience: oneLine(e.audience, 300),
      requirements: oneLine(e.requirements, 300),
      minAge: age,
      // Sem horário, o prazo vale até o fim do dia no lugar do evento.
      registrationDeadline: deadline && iso(deadline) <= iso(end ?? start) ? zonedTimeToUtc(deadline, 23 * 60 + 59, (city ? findCity(city, { country: named ? code : null })?.timeZone : null) ?? ctx.timeZone) : null,
    });
  }
  return { events, refused };
}
