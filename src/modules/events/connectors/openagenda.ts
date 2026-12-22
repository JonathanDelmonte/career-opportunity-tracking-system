import { fetchJson } from "@/modules/sources/http";
import { SourceError } from "@/modules/sources/types";
import { normalizeText, truncate } from "@/modules/sources/text";
import { CITY_ROWS } from "../data/cities";
import type { EventCategory } from "../categories";
import { eventTitleKey } from "../normalize";
import type { RawEvent } from "../types";

/**
 * OpenAgenda, pela base pública do OpenDataSoft (Licence Ouverte): eventos de prefeituras, universidades,
 * serviços de emprego e associações, quase todos na França, com alguns nos países vizinhos.
 *
 * A base é em francês. As categorias viram termos em francês; as palavras digitadas pela pessoa vão como
 * estão. Os campos `contributor_*` trazem dados de contato de pessoas e nunca são pedidos.
 */

const RECORDS = "https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/records";
export const OPENAGENDA_COUNTRIES = ["FR", "CH", "BE", "LU", "GB", "IT", "ES", "DE", "HU", "NL", "PT"];
const PAGE_SIZE = 100;

const FIELDS =
  "uid,canonicalurl,title_fr,description_fr,longdescription_fr,conditions_fr,keywords_fr,firstdate_begin,lastdate_end,timings," +
  "location_name,location_address,location_city,location_region,location_countrycode,location_coordinates,attendancemode,onlineaccesslink," +
  "status,age_min,age_max,registration,originagenda_title";

/** Termos em francês de cada categoria. Nos tipos de encontro, o termo se soma ao do assunto. */
const TERMS: Record<EventCategory, string[]> = {
  TECHNOLOGY: ["numérique", "informatique", "cybersécurité", "technologie"],
  AI: ["intelligence artificielle", "machine learning", "ChatGPT"],
  SOFTWARE: ["programmation informatique", "développement web", "développeur", "hackathon", "logiciel libre"],
  ENTREPRENEURSHIP: ["entrepreneuriat", "création d'entreprise", "entrepreneur"],
  STARTUPS: ["startup", "start-up", "incubateur"],
  INNOVATION: ["innovation", "transformation numérique"],
  BUSINESS: ["management", "chef d'entreprise", "dirigeants"],
  MARKETING: ["marketing", "réseaux sociaux professionnels", "communication digitale"],
  FINANCE: ["finance", "investissement", "comptabilité"],
  DESIGN: ["design", "graphisme"],
  AUDIOVISUAL: ["audiovisuel", "montage vidéo", "podcast"],
  ENGINEERING: ["ingénierie", "robotique", "ingénieur"],
  SCIENCE: ["culture scientifique", "sciences", "chercheurs"],
  EDUCATION: ["enseignement supérieur", "formation professionnelle", "orientation scolaire"],
  CAREER: ["recrutement", "job dating", "forum de l'emploi", "orientation professionnelle", "recherche d'emploi"],
  WORKSHOP: ["atelier numérique", "atelier professionnel", "masterclass"],
  CONFERENCE: ["congrès", "colloque", "séminaire professionnel"],
  TRADE_FAIR: ["salon professionnel", "salon de l'emploi", "forum de l'emploi", "salon de l'étudiant"],
  UNIVERSITY: ["portes ouvertes université", "vie étudiante", "étudiants"],
  NETWORKING: ["networking", "afterwork", "réseautage"],
};
const TYPE_WORDS: Partial<Record<EventCategory, string[]>> = {
  WORKSHOP: ["atelier", "masterclass"],
  CONFERENCE: ["conférence", "congrès", "colloque", "séminaire", "forum"],
  TRADE_FAIR: ["salon", "forum"],
  UNIVERSITY: ["université", "étudiants", "campus"],
  NETWORKING: ["rencontre", "afterwork", "networking"],
};

export interface OpenAgendaQuery {
  themes: EventCategory[];
  types: EventCategory[];
  keywords: string[];
  /** Países da base que interessam; vazio = todos. */
  countries: string[];
  /** Chave da cidade ("genebra"), quando a busca é por cidade. */
  cityKeys: string[];
  /** "AAAA-MM-DD" */
  until: string | null;
}

const quote = (s: string) => `"${s.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim()}"`;
const anyOf = (terms: string[]) => `(${terms.map((t) => `search(title_fr, description_fr, keywords_fr, ${quote(t)})`).join(" or ")})`;

/** Nome da cidade como a base a escreve: em francês ou no idioma local. */
function cityNames(key: string): string[] {
  const row = CITY_ROWS.find((r) => normalizeText(r.name) === key);
  return row ? [normalizeText(row.name), ...row.aliases.map(normalizeText)].filter((n, i, all) => all.indexOf(n) === i) : [key];
}

/** Condição da consulta (linguagem ODSQL); null quando não há termo algum para procurar. */
export function openAgendaWhere(q: OpenAgendaQuery): string | null {
  const parts: string[] = ["firstdate_begin >= now()"];
  const themeTerms = q.themes.flatMap((c) => TERMS[c]);
  if (themeTerms.length) {
    parts.push(anyOf(themeTerms));
    const typeWords = q.types.flatMap((c) => TYPE_WORDS[c] ?? []);
    if (typeWords.length) parts.push(anyOf(typeWords));
  } else if (q.types.length) parts.push(anyOf(q.types.flatMap((c) => TERMS[c])));
  if (q.keywords.length) parts.push(anyOf(q.keywords.slice(0, 15)));
  if (parts.length === 1) return null;
  if (q.countries.length) parts.push(`location_countrycode in (${q.countries.map(quote).join(", ")})`);
  if (q.cityKeys.length) parts.push(`(${q.cityKeys.flatMap(cityNames).slice(0, 20).map((n) => `search(location_city, ${quote(n)})`).join(" or ")})`);
  if (q.until && /^\d{4}-\d{2}-\d{2}$/.test(q.until)) parts.push(`firstdate_begin <= "${q.until}T23:59:59"`);
  return parts.join(" and ");
}

export interface OpenAgendaRecord {
  uid?: string;
  canonicalurl?: string | null;
  title_fr?: string | null;
  description_fr?: string | null;
  longdescription_fr?: string | null;
  conditions_fr?: string | null;
  keywords_fr?: string[] | null;
  firstdate_begin?: string | null;
  lastdate_end?: string | null;
  timings?: string | null;
  location_name?: string | null;
  location_address?: string | null;
  location_city?: string | null;
  location_region?: string | null;
  location_countrycode?: string | null;
  location_coordinates?: { lat?: number; lon?: number } | null;
  attendancemode?: string | null;
  onlineaccesslink?: string | null;
  status?: string | null;
  age_min?: number | null;
  age_max?: number | null;
  registration?: string | null;
  originagenda_title?: string | null;
}

function parseJson<T>(value: string | null | undefined): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/** Links de afiliados levam a uma venda de ingressos com comissão; o link oficial é o da agenda. */
const AFFILIATE = /(^|\.)(awin1|zanox|tradedoubler|effiliation|kwanko)\.com$/i;

function registrationLink(value: string | null | undefined): string | null {
  for (const item of parseJson<{ type?: string; value?: string }[]>(value) ?? []) {
    // E-mails e telefones de inscrição podem ser de pessoas: a página oficial os mostra.
    if (item?.type !== "link" || !item.value) continue;
    try {
      if (!AFFILIATE.test(new URL(item.value).hostname)) return item.value;
    } catch {
      /* endereço malformado: ignora */
    }
  }
  return null;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const DAY_MS = 86_400_000;

interface Session {
  begin: Date;
  end: Date;
}

function sessionsOf(record: OpenAgendaRecord): Session[] {
  const list = (parseJson<{ begin?: string; end?: string }[]>(record.timings) ?? [])
    .map((t) => ({ begin: new Date(t.begin ?? ""), end: new Date(t.end ?? t.begin ?? "") }))
    .filter((t) => !Number.isNaN(t.begin.getTime()) && !Number.isNaN(t.end.getTime()));
  if (list.length === 0) {
    const [begin, end] = [new Date(record.firstdate_begin ?? ""), new Date(record.lastdate_end ?? record.firstdate_begin ?? "")];
    if (!Number.isNaN(begin.getTime()) && !Number.isNaN(end.getTime())) list.push({ begin, end });
  }
  return list.sort((a, b) => a.begin.getTime() - b.begin.getTime());
}

/** Vários dias quase seguidos são um evento só: um congresso, um salão. */
function isOneEvent(sessions: Session[]): boolean {
  const compact = sessions.every((t, i) => i === 0 || t.begin.getTime() - sessions[i - 1]!.begin.getTime() <= 1.6 * DAY_MS);
  return sessions.length === 1 || (compact && sessions[sessions.length - 1]!.end.getTime() - sessions[0]!.begin.getTime() <= 14 * DAY_MS);
}

export interface OpenAgendaDates {
  start: Date;
  end: Date;
  /** Uma data entre várias: as outras vão no texto. */
  series: boolean;
  others: Date[];
}

const whole = (sessions: Session[]): OpenAgendaDates => ({ start: sessions[0]!.begin, end: sessions[sessions.length - 1]!.end, series: false, others: [] });
const single = (session: Session, sessions: Session[], now: Date): OpenAgendaDates => ({
  start: session.begin,
  end: session.end,
  series: true,
  others: sessions.filter((t) => t !== session && t.end > now).map((t) => t.begin),
});

/** Datas de um registro. Sessões espalhadas são uma série: vale a próxima, com as demais citadas no texto. */
export function openAgendaDates(record: OpenAgendaRecord, now: Date): OpenAgendaDates | null {
  const sessions = sessionsOf(record);
  const next = sessions.find((t) => t.end > now);
  if (!next) return null;
  return isOneEvent(sessions) ? whole(sessions) : single(next, sessions, now);
}

const br = (iso: string) => iso.split("-").reverse().join("/");

function toRaw(r: OpenAgendaRecord, dates: OpenAgendaDates, externalId: string): RawEvent {
  const mode = parseJson<{ id?: number }>(r.attendancemode)?.id;
  const status = parseJson<{ id?: number }>(r.status)?.id;
  const otherDays = [...new Set(dates.others.map(day))].filter((d) => d !== day(dates.start));
  const more = otherDays.length ? `Outras datas: ${otherDays.slice(0, 8).map(br).join(", ")}${otherDays.length > 8 ? ` e mais ${otherDays.length - 8}` : ""}.` : null;
  const online = mode === 2 || status === 3;
  return {
    externalId,
    // A mesma atividade costuma ser cadastrada uma vez por data: o título e a cidade juntam todas.
    seriesId: `${eventTitleKey(r.title_fr!)}|${normalizeText(r.location_city)}`,
    title: r.title_fr!,
    summary: truncate(r.description_fr, 500),
    description: [r.longdescription_fr, more ? `<p>${more}</p>` : null].filter(Boolean).join("\n") || null,
    url: r.canonicalurl ?? null,
    sourceUrl: r.canonicalurl ?? null,
    registrationUrl: registrationLink(r.registration) ?? (online ? (r.onlineaccesslink ?? null) : null),
    start: { at: dates.start },
    end: { at: dates.end },
    format: online ? "ONLINE" : mode === 3 ? "HYBRID" : "ONSITE",
    venue: online ? null : (r.location_name ?? null),
    address: online ? null : (r.location_address ?? null),
    city: online ? null : (r.location_city ?? null),
    region: online ? null : (r.location_region ?? null),
    country: r.location_countrycode ?? null,
    latitude: online ? null : (r.location_coordinates?.lat ?? null),
    longitude: online ? null : (r.location_coordinates?.lon ?? null),
    priceText: r.conditions_fr ?? null,
    minAge: r.age_min ?? null,
    maxAge: r.age_max ?? null,
    organizer: r.originagenda_title ?? null,
    tags: r.keywords_fr ?? [],
    language: "fr",
    // 1 programado, 2 remarcado, 3 passou a ser online, 4 adiado, 5 lotado, 6 cancelado
    status: status === 6 ? "CANCELLED" : status === 4 ? "POSTPONED" : "SCHEDULED",
    soldOut: status === 5,
  };
}

export function parseOpenAgenda(records: OpenAgendaRecord[], now: Date): RawEvent[] {
  return records.flatMap((r) => {
    const dates = openAgendaDates(r, now);
    if (!r.uid || !r.title_fr || !dates) return [];
    return [toRaw(r, dates, dates.series ? `${r.uid}@${dates.start.toISOString()}` : r.uid)];
  });
}

export interface KnownSession {
  externalId: string;
  startsAt: Date;
}

export const openAgendaUid = (externalId: string) => externalId.split("@")[0]!;

/**
 * O estado atual de um evento já guardado, mantendo a identificação dele. Se aquela data saiu do
 * registro, vale a do mesmo dia (mudou o horário); sem nenhuma, o evento não está mais lá (`null`).
 */
export function openAgendaKnown(r: OpenAgendaRecord, known: KnownSession, now: Date): RawEvent | null {
  const sessions = sessionsOf(r);
  if (!r.title_fr || sessions.length === 0) return null;
  if (isOneEvent(sessions) && !known.externalId.includes("@")) return toRaw(r, whole(sessions), known.externalId);
  const session =
    sessions.find((t) => t.begin.getTime() === known.startsAt.getTime()) ??
    sessions.find((t) => day(t.begin) === day(known.startsAt)) ??
    // Registro que tinha uma data só e passou a ter várias: a data foi trocada.
    (known.externalId.includes("@") ? undefined : sessions.find((t) => t.end > now));
  return session ? toRaw(r, single(session, sessions, now), known.externalId) : null;
}

async function request(where: string, limit: number): Promise<{ total: number; records: OpenAgendaRecord[] }> {
  const params = new URLSearchParams({ where, limit: String(limit), order_by: "firstdate_begin", select: FIELDS });
  const data = await fetchJson<{ total_count?: number; results?: OpenAgendaRecord[] }>(`${RECORDS}?${params}`, "OpenAgenda", { maxBytes: 8 * 1024 * 1024 });
  if (!Array.isArray(data?.results)) throw new SourceError("OpenAgenda: resposta em formato inesperado.", "invalid_response");
  return { total: data.total_count ?? data.results.length, records: data.results };
}

/** Os 100 próximos eventos que combinam. Os que já começaram (exposições, cursos em andamento) ficam de fora. */
export async function searchOpenAgenda(q: OpenAgendaQuery, now = new Date()): Promise<{ events: RawEvent[]; total: number } | null> {
  const where = openAgendaWhere(q);
  if (!where) return null;
  const { total, records } = await request(where, PAGE_SIZE);
  return { events: parseOpenAgenda(records, now), total };
}

/** Relê registros pelo código, para conferir os eventos que alguém salvou. */
export async function readOpenAgendaRecords(uids: string[]): Promise<Map<string, OpenAgendaRecord>> {
  const clean = [...new Set(uids)].filter((u) => /^\d{1,20}$/.test(u)).slice(0, PAGE_SIZE);
  if (clean.length === 0) return new Map();
  const { records } = await request(`uid in (${clean.map(quote).join(", ")})`, PAGE_SIZE);
  return new Map(records.filter((r) => r.uid).map((r) => [r.uid!, r]));
}
