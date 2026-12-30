import { BRAZIL_STATES } from "@/lib/brazil";
import { encryptField } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { agendaContext } from "@/modules/events/crypto-context";
import { ensureEventFeeds, refreshEventFeed } from "@/modules/events/feeds";
import { normalizeEvent } from "@/modules/events/normalize";
import { LUMA_CITIES } from "@/modules/events/places";
import { setEventNotes, setSavedStatus } from "@/modules/events/saved";
import { upsertEvents } from "@/modules/events/store";
import type { RawEvent } from "@/modules/events/types";
import { createEventOperation } from "@/modules/operations/event-service";
import { recordFeedSuccess } from "@/modules/search/feed-state";
import { runOperation } from "@/modules/search/runner";
import { eventOperation, META } from "../../integration/helpers";
import { at, day } from "../dates";
import type { Account } from "./accounts";

/** Eventos inventados, sempre em relação a hoje, e as fontes gravadas já lidas uma vez. */

type Entry = Omit<Partial<RawEvent>, "start"> & Pick<RawEvent, "title" | "start"> & { feed?: string };

const starts = (n: number, time: string) => ({ at: at(n, time) });
/** Hora local de outro país. */
const local = (n: number, time: string) => ({ local: `${day(n)}T${time}` });
const ZONE = "America/Sao_Paulo";
const SAO_PAULO = { timeZone: ZONE, city: "São Paulo", region: "SP", country: "BR", language: "pt" };
const RIO = { timeZone: ZONE, city: "Rio de Janeiro", region: "RJ", country: "BR", language: "pt", feed: "luma:rio" };

const EVENTS: Record<string, Entry> = {
  cafe: { title: "Café com Startups: pitch aberto e networking", start: starts(21, "19:00"), end: starts(21, "21:30"), ...SAO_PAULO, venue: "Espaço Exemplo Paulista", address: "Avenida Exemplo, 1000 - Bela Vista", format: "ONSITE", isFree: true, organizer: "Comunidade Exemplo de Startups", description: "Pessoas empreendedoras apresentam a ideia em três minutos e recebem comentários.\n\nDepois, conversa livre com café.\n\nPara participar, é preciso confirmar presença na página do evento.", audience: "Pessoas empreendedoras em fase inicial", requirements: "Confirmar presença até a véspera", registrationUrl: "https://exemplo.org/cafe-com-startups/inscricao" },
  women: { title: "Encontro de Empreendedorismo Feminino", start: starts(28, "09:00"), end: starts(28, "12:00"), ...SAO_PAULO, venue: "Centro de Eventos Exemplo", format: "ONSITE", priceMin: 40, priceMax: 80, priceCurrency: "BRL", registrationDeadline: { at: at(24, "23:59") }, organizer: "Instituto Exemplo", description: "Manhã de conversas sobre abrir e manter um negócio." },
  workshop: { title: "Workshop gratuito: IA generativa para pequenos negócios", start: starts(32, "14:00"), end: starts(32, "18:00"), ...SAO_PAULO, venue: "Laboratório Exemplo", format: "HYBRID", isFree: true, requirements: "Levar notebook", registrationDeadline: { at: at(30, "20:00") }, description: "Oficina prática para usar inteligência artificial em tarefas do dia a dia de um pequeno negócio." },
  fair: { title: "Feira de Profissões e Estágios", start: starts(46, "10:00"), end: starts(46, "18:00"), ...SAO_PAULO, venue: "Pavilhão Exemplo", format: "ONSITE", isFree: true, minAge: 14, description: "Empresas e universidades apresentam cursos, estágios e vagas de entrada." },
  night: { title: "Noite de Negócios: vendas para quem está começando", start: starts(50, "19:00"), ...SAO_PAULO, venue: "Auditório Exemplo", format: "ONSITE", priceMin: 35, priceMax: 35, priceCurrency: "BRL", minAge: 18, description: "Palestra e exercícios. Proibida a entrada de menores de 18 anos." },
  meetup: { title: "Meetup de Design de Produto", start: starts(23, "19:00"), end: starts(23, "21:00"), ...SAO_PAULO, venue: "Café Exemplo", format: "ONSITE", isFree: true, status: "CANCELLED" },
  hackathon: { title: "Hackathon Cidades Inteligentes", start: { date: day(60) }, end: { date: day(61) }, ...SAO_PAULO, format: "ONSITE", soldOut: true, description: "Dois dias de projetos em equipe sobre inovação urbana." },
  marketing: { title: "Marketing Digital para Organizações Sociais e Coletivos Culturais de Bairro: como divulgar com pouco dinheiro", start: starts(12, "18:30"), end: starts(12, "20:00"), ...SAO_PAULO, venue: "Biblioteca Exemplo", format: "ONSITE", isFree: true },
  finance: { title: "Roda de conversa sobre finanças pessoais", start: starts(1, "20:00"), end: starts(1, "21:30"), city: null, format: "ONLINE", timeZone: ZONE, isFree: true, organizer: "Projeto Exemplo", language: "pt" },
  video: { title: "Oficina de audiovisual com celular", start: starts(16, "09:00"), end: starts(17, "17:00"), ...RIO, venue: "Casa Exemplo", format: "ONSITE", priceMin: 120, priceMax: 120, priceCurrency: "BRL" },
  data: { title: "Encontro de Ciência de Dados", start: starts(40, "19:00"), end: starts(40, "22:00"), ...RIO, format: "ONSITE", isFree: true },
  lisbon: { title: "Lisbon Startup Night", start: local(35, "18:30"), end: local(35, "21:00"), timeZone: "Europe/Lisbon", city: "Lisbon", country: "PT", venue: "Example Hub", format: "ONSITE", isFree: true, language: "en", feed: "luma:lisbon" },
  berlin: { title: "AI Builders Workshop Berlin", start: local(44, "10:00"), end: local(44, "17:00"), timeZone: "Europe/Berlin", city: "Berlin", country: "DE", venue: "Example Campus", format: "ONSITE", isFree: true, requirements: "Bring your own laptop", language: "en", feed: "luma:berlin" },
  milan: { title: "Milano Design Talks", start: local(52, "18:00"), timeZone: "Europe/Rome", city: "Milano", country: "IT", format: "ONSITE", priceMin: 15, priceMax: 25, priceCurrency: "EUR", language: "it", feed: "luma:milan" },
  uncategorized: { title: "Encontro sem categoria definida", start: { date: day(18) }, city: "São Paulo", region: "SP", country: "BR", language: "pt" },
  past: { title: "Aula aberta de JavaScript", start: starts(-6, "19:00"), end: starts(-6, "21:00"), ...SAO_PAULO, format: "ONSITE", isFree: true },
};

const LISTS = ["confstech", "developers_events", "agendatech"];
const MEETUP = "meetup:grupo-exemplo";
/** As cidades do Luma e as lojas do Sebrae contam como lidas há pouco: os roteiros não dependem delas. */
const CITIES = [...LUMA_CITIES.map((c) => `luma:${c.slug}`), ...BRAZIL_STATES.map((s) => `sebrae:${s.code.toLowerCase()}`)];

async function seedPublicEvents(now: Date): Promise<Record<string, string>> {
  await ensureEventFeeds([...LISTS, ...CITIES, MEETUP], { [MEETUP]: "Grupo de Exemplo SP" });
  for (const key of [...LISTS, MEETUP]) await refreshEventFeed(key, now);
  const ids: Record<string, string> = {};
  const counts: Record<string, number> = {};
  for (const [key, { feed = "luma:saopaulo", ...raw }] of Object.entries(EVENTS)) {
    const url = `https://luma.com/exemplo-${key}`;
    const event = normalizeEvent("luma", { externalId: `exemplo-${key}`, url, sourceUrl: url, ...raw }, { feedKey: feed, now });
    const [stored] = await upsertEvents([event!], { now });
    ids[key] = stored!.id;
    counts[feed] = (counts[feed] ?? 0) + 1;
  }
  for (const key of CITIES) await recordFeedSuccess(key, { now, intervalMinutes: 3 * 24 * 60, itemCount: counts[key] ?? 0 });
  const conference = await prisma.event.findFirstOrThrow({ where: { title: { startsWith: "GITEX" } }, select: { id: true } });
  return { ...ids, conference: conference.id };
}

/** Agendas que a pessoa acompanha: uma privada, por arquivo .ics, uma cidade do Luma e um grupo do Meetup. */
async function seedAgendas(profileId: string, now: Date): Promise<void> {
  const label = "Agenda da comunidade";
  const agenda = await prisma.eventAgenda.create({ data: { profileId, kind: "ics", feedKey: "novo", label, urlHint: "calendar.example.org" } });
  const feedKey = `ics:${agenda.id}`;
  await prisma.eventAgenda.update({ where: { id: agenda.id }, data: { feedKey, urlEnc: encryptField("https://calendar.example.org/agenda.ics", agendaContext(agenda.id)) } });
  await ensureEventFeeds([feedKey], { [feedKey]: label });
  await refreshEventFeed(feedKey, now);
  await prisma.eventAgenda.createMany({
    data: [
      { profileId, kind: "luma", feedKey: "luma:saopaulo", label: "São Paulo" },
      { profileId, kind: "meetup", feedKey: MEETUP, label: "Grupo de Exemplo SP" },
    ],
  });
}

export async function seedEvents({ userId, profileId }: Account): Promise<{ events: Record<string, string>; operations: Record<"active" | "paused" | "empty", string> }> {
  const now = new Date();
  const events = await seedPublicEvents(now);
  await seedAgendas(profileId, now);

  // Um evento só da pessoa, e o calendário com um evento em cada situação.
  const own = normalizeEvent("manual", { externalId: "privado", title: "Reunião do grupo de estudos", start: starts(0, "20:30"), end: starts(0, "21:30"), timeZone: ZONE, format: "ONLINE", isFree: true }, { now, asGiven: true });
  events.private = (await upsertEvents([own!], { ownerProfileId: profileId, now }))[0]!.id;
  const saved = { cafe: "REGISTERED", women: "INTERESTED", workshop: "SAVED", finance: "REGISTERED", meetup: "INTERESTED", video: "SAVED", lisbon: "SAVED", conference: "SAVED", past: "REGISTERED", private: "SAVED" } as const;
  for (const [key, status] of Object.entries(saved)) await setSavedStatus(userId, profileId, events[key]!, status, META, now);
  await setEventNotes(userId, profileId, events.cafe!, "Levar cartões e chegar 15 minutos antes.", META);

  // Três buscas: uma ligada, uma em pausa e uma sem resultado.
  const operation = async (input: Record<string, unknown>) => {
    const { id } = await createEventOperation(userId, profileId, eventOperation({ sources: ["confstech", "developers_events", "agendatech", "luma"], horizonDays: 90, ...input }), { consent: true, meta: META });
    await runOperation(id, "SCHEDULE", { deadline: Date.now() + 60_000 });
    return id;
  };
  const operations = {
    active: await operation({ name: "Eventos de empreendedorismo em São Paulo", categories: ["ENTREPRENEURSHIP", "STARTUPS", "BUSINESS"], cities: ["São Paulo, SP"], horizonDays: 60 }),
    paused: await operation({ name: "Workshops internacionais de inteligência artificial", categories: ["AI", "WORKSHOP"], places: ["DE", "PT", "GB"], freeOnly: true, horizonDays: 180 }),
    empty: await operation({ name: "Feiras de finanças", categories: ["FINANCE", "TRADE_FAIR"], places: ["BR"], autoRun: false }),
  };
  await prisma.searchOperation.update({ where: { id: operations.paused }, data: { status: "PAUSED" } });

  // Páginas que a busca na web encontrou: uma por conferir e uma sem evento.
  const page = { profileId, operationId: operations.active, query: "Empreendedorismo · São Paulo", queryKey: "exemplo" };
  await prisma.eventWebPage.createMany({
    data: [
      { ...page, url: "https://exemplo.org/agenda-empreendedora", title: "Agenda empreendedora do mês", snippet: "Veja os encontros do mês para quem está abrindo um negócio em São Paulo.", status: "FOUND" },
      { ...page, url: "https://noticias.example.com/feira-do-empreendedor", title: "Feira do empreendedor confirma próxima edição", snippet: "O evento acontece no segundo semestre, em data a confirmar.", content: "O evento acontece no segundo semestre, em data a confirmar.", status: "NO_EVENT" },
    ],
  });

  const notice = (event: string, title: string, body: string) => ({ userId, profileId, type: "event", title, body, link: `/eventos/${events[event]}` });
  await prisma.notification.createMany({
    data: [
      notice("finance", "Amanhã: Roda de conversa sobre finanças pessoais", "Amanhã, às 20:00. Online."),
      notice("meetup", "Cancelado: Meetup de Design de Produto", "A fonte informa que o evento foi cancelado."),
    ],
  });
  return { events, operations };
}
