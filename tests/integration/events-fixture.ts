import { readFileSync } from "node:fs";
import path from "node:path";
import { vi } from "vitest";
import { BRAZIL_STATES } from "@/lib/brazil";
import { prisma } from "@/lib/db";
import { normalizeEvent } from "@/modules/events/normalize";
import { lumaCity } from "@/modules/events/places";
import { upsertEvents } from "@/modules/events/store";
import type { EventSource, NormalizedEvent, RawEvent } from "@/modules/events/types";
import { SEBRAE_ROBOTS, sebraePage, sebraeSitemap } from "../fixtures/events/sebrae";

/** Fontes de eventos de mentira (tests/fixtures/events) e atalhos para gravar eventos nos testes. */

/** Terça-feira, 12h em Brasília: os exemplos das fontes são de 2027. */
export const NOW = new Date("2026-12-22T15:00:00Z");
export const at = (iso: string) => new Date(iso);
export const later = (minutes: number, from = NOW) => new Date(from.getTime() + minutes * 60_000);

/** Só o relógio é trocado; temporizadores e o banco continuam de verdade. */
export const setClock = (now = NOW) => vi.useFakeTimers({ toFake: ["Date"], now });

export const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, "../fixtures/events", name), "utf8");
/** Os .ics de exemplo, com as quebras de linha do formato. */
export const icsFixture = (name: string) => fixture(name).replace(/\r?\n/g, "\r\n");

export interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}
type Answer = string | number | ((call: Call) => string | number);

const EMPTY_CALENDAR = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Exemplo//PT\r\nEND:VCALENDAR";
const CONFS = JSON.parse(fixture("confstech.json")) as { year: number; topic: string; entries: unknown[] }[];

/** Lojas do Sebrae: só a de São Paulo tem um evento; as dos outros estados estão vazias. */
function sebraeAnswer({ url }: Call): string | number {
  const state = url.hostname.slice(0, 2);
  if (url.pathname === "/robots.txt") return SEBRAE_ROBOTS;
  if (url.pathname === `/media/sitemap/sitemap_${state}.xml`) return sebraeSitemap(state, state === "sp" ? [{ path: "primeiros-passos-para-abrir-um-negocio-ev-1105001" }] : []);
  return state === "sp" && url.pathname.endsWith("-ev-1105001") ? sebraePage() : 404;
}

const DEFAULTS: Record<string, Answer> = {
  ...Object.fromEntries(BRAZIL_STATES.map((s) => [`https://${s.code.toLowerCase()}.loja.sebrae.com.br/`, sebraeAnswer])),
  "https://raw.githubusercontent.com/tech-conferences/": ({ url }) => {
    const m = /\/(\d{4})\/([\w-]+)\.json$/.exec(url.pathname)!;
    const file = CONFS.find((f) => f.year === Number(m[1]) && f.topic === m[2]);
    return file ? JSON.stringify(file.entries) : 404;
  },
  "https://raw.githubusercontent.com/agenda-tech-brasil/": fixture("agenda-tech.json"),
  "https://developers.events/": fixture("developers-events.json"),
  "https://public.opendatasoft.com/": fixture("openagenda.json"),
  // A agenda de São Paulo tem eventos; as das outras cidades estão vazias.
  "https://api2.luma.com/ics/": ({ url }) => (url.searchParams.get("id") === `discplace-${lumaCity("saopaulo")!.id}` ? icsFixture("luma-cidade.ics") : EMPTY_CALENDAR),
  "https://www.meetup.com/grupo-exemplo/": icsFixture("meetup-grupo.ics"),
  "https://api.tavily.com/search": fixture("tavily.json"),
};

/** Troca o fetch global pelas respostas gravadas e anota cada chamada. Um número é o código de erro. */
export function stubSources(over: Record<string, Answer> = {}): Call[] {
  const calls: Call[] = [];
  const routes = Object.entries({ ...DEFAULTS, ...over }).sort((a, b) => b[0].length - a[0].length);
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const call: Call = { url, method: init?.method ?? "GET", headers, body: typeof init?.body === "string" ? init.body : null };
    calls.push(call);
    const route = routes.find(([prefix]) => url.toString().startsWith(prefix))?.[1] ?? 404;
    const answer = typeof route === "function" ? route(call) : route;
    return typeof answer === "number" ? new Response("erro", { status: answer }) : new Response(answer, { status: 200 });
  });
  return calls;
}

let counter = 0;

/** Evento normalizado como o conector da fonte entregaria. */
export function makeEvent(source: EventSource, over: Partial<RawEvent> = {}, opts: { feedKey?: string | null; needsCheck?: boolean; now?: Date } = {}): NormalizedEvent {
  const n = ++counter;
  const event = normalizeEvent(
    source,
    { externalId: `evento-${n}`, title: `Encontro de tecnologia ${n}`, url: `https://exemplo.org/eventos/${n}`, start: { at: at("2027-01-20T22:00:00Z") }, timeZone: "America/Sao_Paulo", format: "ONSITE", venue: "Auditório", city: "São Paulo", country: "BR", ...over },
    { feedKey: opts.feedKey ?? null, needsCheck: opts.needsCheck, now: opts.now ?? NOW },
  );
  if (!event) throw new Error("evento de teste inválido");
  return event;
}

/** Grava um evento e devolve o id dele. */
export async function saveEvent(source: EventSource, over: Partial<RawEvent> = {}, opts: { feedKey?: string | null; owner?: string; now?: Date } = {}): Promise<string> {
  const [ref] = await upsertEvents([makeEvent(source, over, opts)], { ownerProfileId: opts.owner, now: opts.now ?? NOW });
  return ref!.id;
}

/** Avisos de eventos de uma conta, do mais novo para o mais antigo. */
export const eventNotices = (userId: string) =>
  prisma.notification.findMany({ where: { userId, type: "event" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { title: true, body: true, link: true, profileId: true } });
