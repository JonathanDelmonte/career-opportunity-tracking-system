import { isValidDateParts } from "@/lib/dates";
import { robotsAllows } from "@/lib/robots";
import { toLocalInput } from "@/lib/timezone";
import { fetchText } from "@/modules/sources/http";
import { htmlToText, normalizeText, oneLine } from "@/modules/sources/text";
import { SourceError } from "@/modules/sources/types";
import type { EventCategory } from "../categories";
import { BR_STATE_TIME_ZONES } from "../data/cities";
import { parseAmount } from "../facts";
import { tidyName } from "../places";
import type { EventTime, RawEvent } from "../types";
import type { EventFeedData } from "./shared";

/**
 * Lojas estaduais do Sebrae: palestras, oficinas e cursos presenciais e a distância, quase todos
 * gratuitos, voltados a quem empreende.
 *
 * Cada loja declara no robots.txt um sitemap com as páginas dos eventos, e cada página traz tema, tipo,
 * público, endereço, horários e preço em campos próprios. O Farol abre só as páginas novas, as alteradas e
 * as que não confere há alguns dias.
 */

export interface SebraePage {
  id: string;
  url: string;
  modifiedAt: Date | null;
}

export interface SebraeKnown {
  /** Eventos já guardados desta loja que ainda vão acontecer. */
  upcoming: Map<string, { url: string; checkedAt: Date; saved: boolean }>;
  /** Guardados que já aconteceram: não precisam ser relidos. */
  past: Set<string>;
  /** Páginas sem evento a mostrar (encerrado, removido) → dia em que foram abertas. */
  empty: Record<string, string>;
}

export interface SebraeRead extends EventFeedData {
  /** Eventos guardados cuja página saiu do ar. */
  gone: string[];
  emptyPages: Record<string, string>;
  /** Páginas que ficaram para a próxima rodada. */
  pending: number;
}

export const sebraeStore = (state: string) => `https://${state.toLowerCase()}.loja.sebrae.com.br`;

// ───────────────────────────── Lista de páginas ─────────────────────────────

export function parseSebraeSitemap(xml: string, state: string): SebraePage[] {
  if (!/<urlset[\s>]/.test(xml)) throw new SourceError(`Sebrae ${state}: a lista de páginas veio em formato inesperado.`, "invalid_response");
  const store = `${sebraeStore(state)}/`;
  const pages = new Map<string, SebraePage>();
  for (const [block] of xml.matchAll(/<url>[\s\S]*?<\/url>/g)) {
    const url = oneLine(/<loc>([\s\S]*?)<\/loc>/.exec(block)?.[1], 500);
    const id = /-ev-(\d{3,12})$/.exec(url ?? "")?.[1];
    if (!url || !id || !url.startsWith(store) || /[?#\s]/.test(url)) continue;
    const modified = new Date(/<lastmod>([^<]+)<\/lastmod>/.exec(block)?.[1] ?? "");
    pages.set(id, { id, url, modifiedAt: Number.isNaN(modified.getTime()) ? null : modified });
  }
  return [...pages.values()];
}

const HOUR_MS = 3_600_000;
/** O que alguém salvou é conferido a cada leitura diária; os demais eventos, a cada três; páginas sem evento, a cada sete. */
const CHECK_AFTER = { saved: 20 * HOUR_MS, others: 68 * HOUR_MS, empty: 164 * HOUR_MS } as const;

/**
 * Páginas a abrir agora: primeiro as nunca lidas, depois as alteradas e as que não são conferidas há mais
 * tempo. A lista da loja fica em cache e pode estar alguns dias atrasada; por isso um evento guardado que
 * não está nela continua sendo conferido na própria página.
 */
export function pagesToRead(listed: SebraePage[], known: SebraeKnown, now: Date): SebraePage[] {
  const pages = new Map(listed.map((p) => [p.id, p]));
  for (const [id, e] of known.upcoming) if (!pages.has(id)) pages.set(id, { id, url: e.url, modifiedAt: null });

  const turn = (p: SebraePage): number | null => {
    if (known.past.has(p.id)) return null;
    const event = known.upcoming.get(p.id);
    const emptyAt = known.empty[p.id];
    if (!event && !emptyAt) return 0;
    const readAt = event?.checkedAt ?? new Date(emptyAt!);
    if (p.modifiedAt && p.modifiedAt > readAt) return 1;
    const age = now.getTime() - readAt.getTime();
    if (event) return age > (event.saved ? CHECK_AFTER.saved : CHECK_AFTER.others) ? 2 : null;
    return age > CHECK_AFTER.empty ? 3 : null;
  };
  return [...pages.values()]
    .map((page) => ({ page, turn: turn(page) }))
    .filter((x): x is { page: SebraePage; turn: number } => x.turn !== null)
    .sort((a, b) => a.turn - b.turn || (b.page.modifiedAt?.getTime() ?? 0) - (a.page.modifiedAt?.getTime() ?? 0) || Number(b.page.id) - Number(a.page.id))
    .map((x) => x.page);
}

// ───────────────────────────── Página do evento ─────────────────────────────

const pad = (n: string) => n.padStart(2, "0");
const validDay = (year: string, month: string, day: string) => (isValidDateParts(Number(year), Number(month), Number(day)) ? `${year}-${month}-${day}` : null);

/** "R$ 20.270.128,00": a loja guarda o dia (aaaammdd) num campo que ela mostra como preço. */
export function sebraeStartDay(value: string | null | undefined): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec((value ?? "").replace(/,\d{2}\s*$/, "").replace(/\D/g, ""));
  return m ? validDay(m[1]!, m[2]!, m[3]!) : null;
}

export interface SebraeTimes {
  start: EventTime;
  end: EventTime | null;
  /** Um curso de várias noites: um encontro por linha. `odd`: a data destoa das outras (ano digitado errado). */
  sessions: { day: string; from: string; to: string | null; odd: boolean }[];
}

/** Encontros mais distantes que isto do meio do curso não definem quando ele começa ou termina. */
const ODD_DAYS = 200;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Lê o horário como a loja o escreve: um encontro por linha ("03/02/2027: 18:30h - 22:30h"), um horário
 * sem ano ("28/01 às 09:00") ou só o período ("de 18/01 a 21/01"). O ano que falta vem de `startDay`.
 */
export function sebraeTimes(html: string | null, startDay: string | null): SebraeTimes | null {
  const lines = (html ?? "").split(/<br\s*\/?>/i).flatMap((l) => oneLine(l, 120) ?? []);
  const dated = lines
    .flatMap((line) => {
      const m = /^(\d{2})\/(\d{2})\/(\d{4}):?\s*(\d{1,2}):(\d{2})\s*h?(?:\s*(?:-|às|a)\s*(\d{1,2}):(\d{2})\s*h?)?$/.exec(line);
      const day = m && validDay(m[3]!, m[2]!, m[1]!);
      return day ? [{ day, from: `${pad(m[4]!)}:${m[5]}`, to: m[6] ? `${pad(m[6])}:${m[7]}` : null }] : [];
    })
    .sort((a, b) => `${a.day}${a.from}`.localeCompare(`${b.day}${b.from}`));
  if (dated.length) {
    const middle = dated[Math.floor(dated.length / 2)]!.day;
    const sessions = dated.map((s) => ({ ...s, odd: daysApart(s.day, middle) > ODD_DAYS }));
    const regular = sessions.filter((s) => !s.odd);
    const [first, last] = [regular[0]!, regular[regular.length - 1]!];
    return { start: { local: `${first.day}T${first.from}` }, end: last.to ? { local: `${last.day}T${last.to}` } : null, sessions };
  }
  const line = lines[0] ?? "";
  const year = startDay?.slice(0, 4);
  const once = /^(\d{2})\/(\d{2}) às (\d{1,2}):(\d{2})/.exec(line);
  const day = once && year ? validDay(year, once[2]!, once[1]!) : null;
  if (once && day) return { start: { local: `${day}T${pad(once[3]!)}:${once[4]}` }, end: null, sessions: [] };
  const period = /^de (\d{2})\/(\d{2}) a (\d{2})\/(\d{2})$/.exec(line);
  const first = period && year ? validDay(year, period[2]!, period[1]!) : null;
  if (period && first) {
    const nextYear = `${period[4]}${period[3]}` < `${period[2]}${period[1]}`;
    const last = validDay(nextYear ? String(Number(year) + 1) : year!, period[4]!, period[3]!);
    return { start: { date: first }, end: last ? { date: last } : null, sessions: [] };
  }
  return startDay ? { start: { date: startDay }, end: null, sessions: [] } : null;
}

const ONLINE = /^\W*(?:remoto|on-?\s?line|virtual|evento (?:on-?\s?line|remoto|virtual)|(?:palestra |oficina |curso )?a dist[âa]ncia|zoom|teams|youtube)(?!\p{L})/iu;
const STREET = /(?:^|[\s,(])(?:rua|r\.|av\.?|avenida|alameda|al\.|travessa|tv\.|rodovia|rod\.|estrada|est\.|pra[çc]a|p[çc]a\.?|largo|quadra|qd\.?|ladeira|viela)(?=[\s.,]|$)/iu;

/** "AVENIDA MORAIS COSTA - 566 -  - VILA INDUSTRIAL - SÃO PAULO" → "Avenida Morais Costa, 566 - Vila Industrial". */
export function sebraePlace(value: string | null, city: string | null): { online: boolean; venue: string | null; address: string | null } {
  const text = oneLine(value, 300) ?? "";
  if (ONLINE.test(text)) return { online: true, venue: null, address: null };
  const cityKey = normalizeText(city);
  const parts = text
    .split(/\s-(?=\s|$)|\s\|\s/)
    .map((p) => tidyName(p.replace(/^[\s-]+|[\s-]+$/g, "")))
    .filter(Boolean)
    .filter((p, i, all) => normalizeText(p) !== normalizeText(all[i - 1]));
  if (cityKey && normalizeText(parts[parts.length - 1]) === cityKey) parts.pop();
  const street = parts.findIndex((p) => STREET.test(p));
  const join = (list: string[]) => list.reduce((all, p) => (!all ? p : /^(?:\d|s\/?n\b|n[úu]mero|n[º°.])/iu.test(p) ? `${all}, ${p}` : `${all} - ${p}`), "") || null;
  return street < 0 ? { online: false, venue: join(parts), address: null } : { online: false, venue: join(parts.slice(0, street)), address: join(parts.slice(street)) };
}

/** Conteúdo da primeira `<div>` com esta classe, até a marca que vem depois dela na página. */
function block(html: string, className: string, until: RegExp): string {
  const at = html.indexOf(`<div class="${className}"`);
  if (at < 0) return "";
  const rest = html.slice(at, at + 200_000);
  const end = rest.search(until);
  // O editor da loja põe um parágrafo dentro de cada item de lista, o que separaria o marcador do texto.
  return htmlToText(end < 0 ? "" : rest.slice(0, end).replace(/(<li\b[^>]*>)\s*(?:<(?:p|div)\b[^>]*>\s*)+/gi, "$1"));
}

function attributesOf(html: string): Map<string, string> {
  const table = /id="product-attribute-specs-table"[\s\S]*?<\/table>/.exec(html)?.[0] ?? "";
  const out = new Map<string, string>();
  for (const [, th, td] of table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/g)) {
    const [label, value] = [oneLine(th), oneLine(td, 600)];
    if (label && value) out.set(normalizeText(label), value);
  }
  return out;
}

const span = (html: string, name: string) => new RegExp(`<span class="${name}">([\\s\\S]*?)</span>`).exec(html)?.[1] ?? null;

/** Temas da loja que o texto do evento nem sempre deixa claros. */
const BUSINESS_THEMES = new Set(["planejamento", "pessoas", "leis", "cooperacao", "mercado e vendas"]);
const br = (day: string) => day.split("-").reverse().join("/");

export interface SebraeEvent {
  event: RawEvent;
  /** Último dia do evento, "AAAA-MM-DD". */
  lastDay: string;
  /** Caravana do Sebrae para um evento de outra pessoa, em outro lugar. */
  mission: boolean;
}

/** Lê a página de um evento. `null` quando ela não descreve um (página trocada ou outro formato). */
export function parseSebraeEvent(html: string, page: Pick<SebraePage, "id" | "url">, state: string): SebraeEvent | null {
  const name = oneLine(/<span class="base"[^>]*itemprop="name"[^>]*>([\s\S]*?)<\/span>/.exec(html)?.[1], 240);
  const facts = attributesOf(html);
  const times = sebraeTimes(span(html, "datetime"), sebraeStartDay(facts.get("data inicio")));
  if (!name || !facts.size || !times) return null;

  const [type, theme] = (oneLine(/<span class="short-title">([\s\S]*?)<\/div>/.exec(html)?.[1]) ?? "").split(" / ").map((s) => s.trim());
  const mission = /miss[ãa]o|caravana/i.test(type ?? "");
  const city = oneLine(span(html, "city")) ?? facts.get("cidade") ?? null;
  const place = sebraePlace(span(html, "place"), city);
  const online = place.online || ONLINE.test(type ?? "") || /a dist[âa]ncia/i.test(type ?? "");
  const located = !online && Boolean(city || place.venue || place.address);

  const amount = parseAmount(/property="product:price:amount"\s+content="([^"]*)"/.exec(html)?.[1]);
  const objective = block(html, "objective", /<div class="subtitle"|<div class="product attribute description"/);
  const about = block(html, "product attribute description", /<script|<div class="(?:wrapper-public|moreadd)"/);
  const meetings =
    times.sessions.length > 1 ? `Encontros:\n${times.sessions.slice(0, 30).map((s) => `• ${br(s.day)}, ${s.to ? `das ${s.from} às ${s.to}` : `às ${s.from}`}${s.odd ? " (confira na página: esta data destoa das outras)" : ""}`).join("\n")}` : null;

  const last = times.end ?? times.start;
  const hints: EventCategory[] = ["ENTREPRENEURSHIP", ...(BUSINESS_THEMES.has(normalizeText(theme)) || mission ? (["BUSINESS"] as const) : [])];
  return {
    mission,
    lastDay: ("local" in last ? last.local : "date" in last ? last.date : "").slice(0, 10),
    event: {
      externalId: page.id,
      // Cada turma do mesmo curso tem a própria página: na lista, elas aparecem juntas.
      seriesId: [state, normalizeText(name), online ? "online" : normalizeText(city)].join(":"),
      // A página da caravana leva o nome da feira visitada, mas o que ela oferece é a viagem.
      title: mission ? `Caravana do Sebrae ${state}: ${name}` : name,
      description: [meetings, objective, normalizeText(about) === normalizeText(objective) ? null : about].filter(Boolean).join("\n\n") || null,
      url: page.url,
      sourceUrl: page.url,
      registrationUrl: page.url,
      start: times.start,
      end: times.end,
      timeZone: BR_STATE_TIME_ZONES[state] ?? null,
      format: online ? "ONLINE" : located ? "ONSITE" : null,
      venue: located ? place.venue : null,
      address: located ? place.address : null,
      city: located ? city : null,
      // Sem cidade nem endereço, a página não diz onde é: o estado da loja não responde por isso.
      region: located ? state : null,
      country: "BR",
      priceMin: amount,
      priceCurrency: amount === null ? null : "BRL",
      isFree: amount === null ? null : amount === 0,
      soldOut: /class="stock unavailable"/.test(html),
      organizer: `Sebrae ${state}`,
      audience: facts.get("perfil") ?? null,
      requirements: /^pessoa jur[íi]dica$/i.test(facts.get("publico do evento") ?? "") ? "Inscrição só para pessoa jurídica (com CNPJ)." : null,
      language: "pt",
      tags: [type, theme].filter((t): t is string => Boolean(t)),
      categories: hints,
    },
  };
}

// ───────────────────────────── Leitura de uma loja ─────────────────────────────

const PAGES_AT_ONCE = 2;
/** Folga entre as páginas de uma mesma loja. */
const PAUSE_MS = 150;
/** O que não couber neste tempo fica para a rodada seguinte. */
const BUDGET_MS = 45_000;
const MAX_FAILURES = 4;
/** Páginas ilegíveis, sem nenhuma legível, querem dizer que a loja mudou de formato. */
const UNREADABLE_MIN = 3;

async function robotsOf(store: string, label: string): Promise<string | null> {
  try {
    return (await fetchText(`${store}/robots.txt`, label, { headers: { accept: "text/plain" }, maxBytes: 256 * 1024, timeoutMs: 10_000 })).text;
  } catch (err) {
    if (err instanceof SourceError && err.kind === "not_found") return null;
    throw err;
  }
}

/** Lê a lista de uma loja estadual e as páginas que precisam ser abertas. */
export async function fetchSebraeState(state: string, known: SebraeKnown, opts: { now?: Date; budgetMs?: number } = {}): Promise<SebraeRead> {
  const now = opts.now ?? new Date();
  const stopAt = Date.now() + (opts.budgetMs ?? BUDGET_MS);
  const [label, store] = [`Sebrae ${state}`, sebraeStore(state)];
  const robots = await robotsOf(store, label);
  if (!robotsAllows(robots, "/evento-ev-1", "Farol")) throw new SourceError(`${label}: a loja pede que robôs não leiam as páginas de eventos.`, "blocked");
  const sitemap = await fetchText(`${store}/media/sitemap/sitemap_${state.toLowerCase()}.xml`, label, { headers: { accept: "application/xml, text/xml" }, timeoutMs: 30_000 });
  const listed = parseSebraeSitemap(sitemap.text, state);

  const queue = pagesToRead(listed, known, now);
  const today = toLocalInput(now, BR_STATE_TIME_ZONES[state] ?? "America/Sao_Paulo").slice(0, 10);
  const events: RawEvent[] = [];
  const gone: string[] = [];
  const failures: SourceError[] = [];
  const emptied: string[] = [];
  let unreadable = 0;
  let next = 0;
  let stopped = false;

  const readNext = async () => {
    while (next < queue.length && !stopped && Date.now() < stopAt) {
      const page = queue[next++]!;
      const isKnown = known.upcoming.has(page.id);
      try {
        const { text } = await fetchText(page.url, label, { headers: { accept: "text/html" }, maxBytes: 3 * 1024 * 1024, timeoutMs: 15_000 });
        const found = parseSebraeEvent(text, page, state);
        if (!found) unreadable++;
        // Caravana com as vagas fechadas anuncia uma feira de que ninguém mais pode participar por ali.
        if (found && (isKnown || (found.lastDay >= today && !(found.mission && found.event.soldOut)))) events.push(found.event);
        else if (!isKnown) emptied.push(page.id);
      } catch (err) {
        if (!(err instanceof SourceError)) throw err;
        if (err.kind === "not_found" || err.status === 410) (isKnown ? gone : emptied).push(page.id);
        else {
          failures.push(err);
          if (err.kind === "rate_limited" || failures.length >= MAX_FAILURES) stopped = true;
        }
      }
      await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
  };
  await Promise.all(Array.from({ length: PAGES_AT_ONCE }, readNext));

  const answered = next - failures.length;
  if (answered === 0 && failures.length) throw failures[0]!;
  if (unreadable >= UNREADABLE_MIN && unreadable === answered) throw new SourceError(`${label}: as páginas de eventos mudaram de formato.`, "invalid_response");

  // Só interessa lembrar das páginas que a loja ainda lista.
  const emptyPages: Record<string, string> = {};
  for (const { id } of listed) if (known.empty[id]) emptyPages[id] = known.empty[id];
  for (const id of emptied) emptyPages[id] = now.toISOString();
  return { events, complete: false, gone, emptyPages, pending: queue.length - answered };
}
