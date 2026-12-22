import type { EventSource } from "./types";

/**
 * Catálogo das fontes de eventos: como são lidas, com que frequência, o que cobrem e o que os termos de
 * cada uma exigem. É a mesma informação mostrada em Configurações › Integrações.
 */

export interface EventSourceInfo {
  key: EventSource;
  label: string;
  /** feed: lista inteira; query: consulta por tema e lugar; agenda: por estado, cidade, grupo ou endereço; private: só do perfil. */
  kind: "feed" | "query" | "agenda" | "private";
  site: string | null;
  docsUrl: string | null;
  /** Intervalo mínimo entre leituras do mesmo feed ou da mesma consulta. */
  intervalMinutes: number | null;
  apiKey: "required" | "none";
  /** Teto diário padrão de consultas, por conta, quando há chave. */
  dailyLimit: number | null;
  coverage: string;
  terms: string;
  /** Crédito mostrado em cada evento. */
  attribution: string;
  license: { label: string; url: string } | null;
}

const DAY = 24 * 60;

export const EVENT_SOURCE_INFO: Record<EventSource, EventSourceInfo> = {
  confstech: {
    key: "confstech",
    label: "confs.tech",
    kind: "feed",
    site: "https://confs.tech/",
    docsUrl: "https://github.com/tech-conferences/conference-data",
    intervalMinutes: DAY,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Conferências de tecnologia, desenvolvimento e design no mundo todo. Informa data, cidade e chamada de palestras; não informa horário nem preço.",
    terms: "Lista mantida pela comunidade em um repositório público, com licença aberta (MIT).",
    attribution: "Dados do confs.tech",
    license: { label: "MIT", url: "https://github.com/tech-conferences/conference-data" },
  },
  developers_events: {
    key: "developers_events",
    label: "developers.events",
    kind: "feed",
    site: "https://developers.events/",
    docsUrl: "https://github.com/scraly/developers-conferences-agenda",
    intervalMinutes: DAY,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Conferências e encontros de desenvolvimento no mundo todo, com mais força na Europa. Informa data, cidade e chamada de palestras; não informa horário nem preço.",
    terms: "Lista mantida pela comunidade, com licença CC BY-NC 4.0: exige o crédito e não permite uso comercial. Para transformar o Farol num produto pago, é preciso pedir autorização ou desligar a fonte.",
    attribution: "Dados do developers.events",
    license: { label: "CC BY-NC 4.0", url: "https://creativecommons.org/licenses/by-nc/4.0/deed.pt-br" },
  },
  agendatech: {
    key: "agendatech",
    label: "Agenda Tech Brasil",
    kind: "feed",
    site: "https://github.com/agenda-tech-brasil/agenda-tech-brasil",
    docsUrl: "https://github.com/agenda-tech-brasil/agenda-tech-brasil",
    intervalMinutes: DAY,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Eventos de tecnologia no Brasil, por estado. Informa data, cidade e link; não informa horário nem preço.",
    terms: "Lista pública mantida pela comunidade, sem licença declarada. O Farol guarda só os fatos (nome, data, lugar e link), com o crédito. Uso comercial precisa de autorização.",
    attribution: "Dados da Agenda Tech Brasil",
    license: null,
  },
  sebrae: {
    key: "sebrae",
    label: "Sebrae",
    kind: "agenda",
    site: "https://loja.sebrae.com.br/",
    docsUrl: "https://sp.loja.sebrae.com.br/termo-de-uso-loja-sebrae",
    intervalMinutes: DAY,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Palestras, oficinas e cursos das lojas estaduais do Sebrae, quase todos gratuitos, para quem tem ou quer abrir um negócio. Informa horário, endereço, público e preço. Nem todo estado publica eventos na loja (15 dos 27 em dezembro de 2026), e um evento novo pode levar alguns dias para entrar na lista dela.",
    terms: "O Farol lê a lista de páginas que cada loja declara no robots.txt e abre só as de eventos. Os termos permitem o uso pessoal com o crédito e proíbem a distribuição comercial sem autorização do Sebrae: para transformar o Farol num produto pago, é preciso pedir autorização ou desligar a fonte.",
    attribution: "Evento da loja do Sebrae",
    license: null,
  },
  openagenda: {
    key: "openagenda",
    label: "OpenAgenda",
    kind: "query",
    site: "https://openagenda.com/",
    docsUrl: "https://public.opendatasoft.com/explore/assets/evenements-publics-openagenda/",
    intervalMinutes: DAY / 2,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Eventos de prefeituras, universidades, serviços de emprego e associações. Quase todos na França, com alguns na Suíça, no Reino Unido e em outros países vizinhos. Informa horário, endereço e condições.",
    terms: "Dados abertos sob a Licence Ouverte 1.0, que permite o reúso com o crédito. O Farol não pede nem guarda os contatos de quem cadastrou o evento.",
    attribution: "Dados do OpenAgenda, pela base pública do OpenDataSoft",
    license: { label: "Licence Ouverte 1.0", url: "https://public.opendatasoft.com/explore/assets/evenements-publics-openagenda/" },
  },
  luma: {
    key: "luma",
    label: "Luma",
    kind: "agenda",
    site: "https://luma.com/discover",
    docsUrl: null,
    intervalMinutes: DAY / 2,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Agenda pública de 87 cidades, entre elas São Paulo, Rio de Janeiro, Lisboa, Londres e Berlim. É uma seleção curta feita pelo Luma, com encontros de tecnologia, startups e também sociais.",
    terms: "Lida pela assinatura de calendário (.ics) que o próprio Luma oferece em cada cidade. Os nomes de quem organiza não são guardados.",
    attribution: "Evento da agenda pública do Luma",
    license: null,
  },
  meetup: {
    key: "meetup",
    label: "Meetup",
    kind: "agenda",
    site: "https://www.meetup.com/",
    docsUrl: null,
    intervalMinutes: DAY / 2,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Próximos encontros dos grupos que você escolher acompanhar. O Farol não procura grupos no Meetup.",
    terms: "Lido pelo calendário público (.ics) de cada grupo, que o robots.txt do site libera. A página de termos do Meetup recusa leitura automática, então confira se o uso combina com o seu caso.",
    attribution: "Evento do calendário público do grupo no Meetup",
    license: null,
  },
  ics: {
    key: "ics",
    label: "Agenda por endereço",
    kind: "agenda",
    site: null,
    docsUrl: null,
    intervalMinutes: DAY / 4,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Qualquer calendário com endereço .ics: comunidades, universidades, o seu Google Agenda. Os eventos aparecem só no seu perfil.",
    terms: "O endereço é guardado criptografado, porque costuma ter um código de acesso.",
    attribution: "Evento de uma agenda que você acompanha",
    license: null,
  },
  web: {
    key: "web",
    label: "Busca na web (Tavily)",
    kind: "query",
    site: "https://www.tavily.com/",
    docsUrl: "https://docs.tavily.com/documentation/api-reference/endpoint/search",
    intervalMinutes: DAY,
    apiKey: "required",
    dailyLimit: 30,
    coverage: "Páginas de eventos em toda a web, inclusive as brasileiras que não oferecem busca por API. O resultado são páginas para você conferir; com um provedor de IA configurado, o Farol tenta ler os eventos nelas.",
    terms: "Usa a sua chave gratuita (1.000 créditos por mês; cada busca gasta 1). A Tavily recebe o texto da busca (tema, lugar e período) e pode usá-lo para melhorar os serviços dela.",
    attribution: "Evento encontrado por busca na web",
    license: null,
  },
  link: {
    key: "link",
    label: "Eventos registrados por link",
    kind: "private",
    site: null,
    docsUrl: null,
    intervalMinutes: DAY,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Eventos cujo link você colou no Farol. Aparecem só no seu perfil.",
    terms: "O Farol abre a página quando você registra o link e, nos sites que permitem leitura automática, confere uma vez por dia se algo mudou.",
    attribution: "Evento registrado por link",
    license: null,
  },
  manual: {
    key: "manual",
    label: "Eventos cadastrados por você",
    kind: "private",
    site: null,
    docsUrl: null,
    intervalMinutes: null,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Eventos que você cadastrou à mão. Aparecem só no seu perfil.",
    terms: "Os dados são os que você informou.",
    attribution: "Evento cadastrado por você",
    license: null,
  },
};

export function eventSourceLabel(key: string): string {
  return (EVENT_SOURCE_INFO as Record<string, EventSourceInfo>)[key]?.label ?? key;
}

/** Fontes em que cada evento tem uma página, que o Farol relê: ela pode sair do ar, mas não há uma lista de onde sair. */
export const isPageSource = (key: string): boolean => key === "link" || key === "sebrae";

const FEMININE: Record<string, string> = { agendatech: "Agenda Tech Brasil", ics: "agenda que você acompanha", web: "busca na web" };

/** A fonte dentro de uma frase: "o Luma", "da Agenda Tech Brasil", "no confs.tech". */
export function sourceInText(key: string, preposition: "" | "d" | "n" = ""): string {
  return FEMININE[key] ? `${preposition}a ${FEMININE[key]}` : `${preposition}o ${eventSourceLabel(key)}`;
}

/** Listas inteiras, lidas uma vez por dia para toda a instalação. */
export const EVENT_GLOBAL_FEEDS = ["confstech", "developers_events", "agendatech"] as const;
export type EventGlobalFeed = (typeof EVENT_GLOBAL_FEEDS)[number];
export const isEventGlobalFeed = (key: string): key is EventGlobalFeed => (EVENT_GLOBAL_FEEDS as readonly string[]).includes(key);
