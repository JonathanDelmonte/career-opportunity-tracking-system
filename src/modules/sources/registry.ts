import { BOARD_SOURCES, type SourceKey } from "./types";

/**
 * Catálogo das fontes: tipo, frequência, limites e o que os termos de uso exigem.
 * É a mesma informação exibida em Configurações › Integrações, para que a pessoa saiba
 * exatamente de onde vem cada vaga e com que frequência cada fonte é consultada.
 */

export type SourceKind = "feed" | "board" | "query" | "private";

export interface SourceInfo {
  key: SourceKey;
  label: string;
  kind: SourceKind;
  site: string;
  /** Página com a documentação ou os termos da API. */
  docsUrl: string | null;
  /** Feeds: intervalo entre leituras. Consultas: intervalo mínimo por operação. */
  intervalMinutes: number | null;
  /** Chave de API: obrigatória, opcional ou dispensada. */
  apiKey: "required" | "optional" | "none";
  /** Teto diário padrão de consultas (por conta, quando há chave; para a instalação, quando não há). */
  dailyLimit: number | null;
  /** O único país com vagas nesta fonte. */
  onlyIn?: string;
  coverage: string;
  terms: string;
  /** Texto curto de atribuição mostrado junto de cada vaga. */
  attribution: string;
}

export const SOURCE_INFO: Record<SourceKey, SourceInfo> = {
  remotive: {
    key: "remotive",
    label: "Remotive",
    kind: "feed",
    site: "https://remotive.com",
    docsUrl: "https://remotive.com/api-documentation",
    intervalMinutes: 360,
    apiKey: "none",
    dailyLimit: 4,
    coverage: "Vagas remotas do mundo todo. A API pública mostra uma amostra das vagas, com 24 horas de atraso.",
    terms: "No máximo 4 leituras por dia; cada vaga cita a Remotive e leva à página dela na Remotive; vagas não são repassadas a outros sites.",
    attribution: "Vaga publicada na Remotive",
  },
  arbeitnow: {
    key: "arbeitnow",
    label: "Arbeitnow",
    kind: "feed",
    site: "https://www.arbeitnow.com",
    docsUrl: "https://www.arbeitnow.com/blog/job-board-api",
    intervalMinutes: 60,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Vagas na Europa (Alemanha, França, Holanda, Suíça, Reino Unido...), presenciais e remotas.",
    terms: "API pública e gratuita, para uso moderado; cada vaga leva de volta à Arbeitnow. Uso comercial exige acordo com o site.",
    attribution: "Vaga publicada na Arbeitnow",
  },
  himalayas: {
    key: "himalayas",
    label: "Himalayas",
    kind: "query",
    site: "https://himalayas.app",
    docsUrl: "https://himalayas.app/api",
    intervalMinutes: 60,
    apiKey: "optional",
    dailyLimit: 200,
    coverage: "Vagas 100% remotas, com restrições de país e fuso declaradas pela empresa.",
    terms: "O botão de candidatura usa o link da Himalayas sem alterações; cada vaga mostra o link para a página dela na Himalayas; vagas expiradas são retiradas.",
    attribution: "Vaga publicada na Himalayas",
  },
  remoteok: {
    key: "remoteok",
    label: "Remote OK",
    kind: "feed",
    site: "https://remoteok.com",
    docsUrl: "https://remoteok.com/legal",
    intervalMinutes: 180,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Vagas remotas do mundo todo, com foco em tecnologia. A API mostra só as cerca de 100 mais recentes, uns 4 dias de publicações.",
    terms: "Cada vaga cita o Remote OK como fonte e leva à página dela no Remote OK.",
    attribution: "Vaga publicada no Remote OK",
  },
  jobicy: {
    key: "jobicy",
    label: "Jobicy",
    kind: "query",
    site: "https://jobicy.com",
    docsUrl: "https://jobicy.com/jobs-rss-feed",
    intervalMinutes: 180,
    apiKey: "none",
    dailyLimit: 100,
    coverage: "Vagas remotas publicadas nos últimos 7 dias, com os países aceitos em cada uma.",
    terms: "Cada vaga dá crédito ao Jobicy, com link direto, e a candidatura começa pela página de lá. As consultas são espaçadas, como a documentação pede.",
    attribution: "Vaga publicada no Jobicy",
  },
  github: {
    key: "github",
    label: "Comunidades no GitHub",
    kind: "feed",
    site: "https://github.com",
    docsUrl: "https://docs.github.com/en/rest/issues/issues#list-repository-issues",
    intervalMinutes: 180,
    apiKey: "none",
    dailyLimit: null,
    onlyIn: "BR",
    coverage: "Vagas no Brasil publicadas em 9 comunidades de tecnologia (back-end, front-end, dados, React, Python, .NET, PHP, Android e testes). De cada uma, as 100 publicações abertas mais recentes.",
    terms: "Lidas pela API oficial do GitHub. O anúncio leva à publicação original, onde está como se candidatar, e o Farol não guarda quem publicou.",
    attribution: "Vaga publicada numa comunidade do GitHub",
  },
  iel: {
    key: "iel",
    label: "IEL Carreiras",
    kind: "feed",
    site: "https://carreiras.iel.org.br",
    docsUrl: "https://carreiras.iel.org.br/robots.txt",
    intervalMinutes: 360,
    apiKey: "none",
    dailyLimit: null,
    onlyIn: "BR",
    coverage: "Estágios de nível médio, técnico e superior, vagas de aprendiz, bolsas e alguns empregos no Brasil, publicados pelos IELs dos estados. Perto de metade dos estados, São Paulo entre eles com poucas, usa este portal.",
    terms: "Sem API: o Farol lê a página pública de cada estado, que o robots.txt do site libera, 4 vezes por dia. Cada vaga leva à página dela no IEL, onde a pessoa entra com a própria conta. O portal não publica termos de uso: num produto pago, combine antes com o IEL.",
    attribution: "Vaga publicada no IEL Carreiras",
  },
  un: {
    key: "un",
    label: "Nações Unidas (ONU)",
    kind: "feed",
    site: "https://careers.un.org",
    docsUrl: "https://careers.un.org/jobfeed?isPage=true",
    intervalMinutes: 360,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Cargos, consultorias e estágios do Secretariado da ONU e de órgãos como PNUMA, ONU-Habitat e CEPAL, no mundo todo. Os estágios não são pagos. UNICEF, PNUD, OMS e outras agências têm sites próprios e não entram.",
    terms: "Lista oficial em RSS, lida 4 vezes por dia, só com os dados principais. Cada vaga leva à página dela na ONU, que tem o texto completo. Os termos da ONU permitem o uso pessoal e não comercial: num produto pago, peça autorização antes.",
    attribution: "Vaga publicada no UN Careers, da ONU",
  },
  jobtech: {
    key: "jobtech",
    label: "Serviço público de empregos da Suécia",
    kind: "query",
    site: "https://arbetsformedlingen.se/platsbanken",
    docsUrl: "https://jobsearch.api.jobtechdev.se",
    intervalMinutes: 180,
    apiKey: "none",
    dailyLimit: 150,
    onlyIn: "SE",
    coverage: "Vagas na Suécia publicadas no Platsbanken, do Arbetsförmedlingen. Entra só nas operações que incluem a Suécia nos países. A maioria dos anúncios está em sueco.",
    terms: "Dados abertos, com licença CC0. O Farol pede só os campos da vaga, sem os contatos do anúncio.",
    attribution: "Vaga do Platsbanken, do Arbetsförmedlingen",
  },
  greenhouse: {
    key: "greenhouse",
    label: "Greenhouse",
    kind: "board",
    site: "https://www.greenhouse.com",
    docsUrl: "https://developers.greenhouse.io/job-board.html",
    intervalMinutes: 60,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Quadro oficial de vagas de cada empresa que usa o Greenhouse (ex.: Stripe, GitLab, Airbnb).",
    terms: "API pública feita para divulgar as vagas da própria empresa; a candidatura acontece no site da empresa.",
    attribution: "Quadro oficial da empresa (Greenhouse)",
  },
  lever: {
    key: "lever",
    label: "Lever",
    kind: "board",
    site: "https://www.lever.co",
    docsUrl: "https://github.com/lever/postings-api",
    intervalMinutes: 60,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Quadro oficial de vagas de cada empresa que usa o Lever.",
    terms: "API pública de publicação de vagas; a candidatura acontece na página oficial da vaga.",
    attribution: "Quadro oficial da empresa (Lever)",
  },
  ashby: {
    key: "ashby",
    label: "Ashby",
    kind: "board",
    site: "https://www.ashbyhq.com",
    docsUrl: "https://developers.ashbyhq.com/docs/public-job-posting-api",
    intervalMinutes: 60,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Quadro oficial de vagas de cada empresa que usa o Ashby.",
    terms: "API pública de publicação de vagas; a candidatura acontece na página oficial da vaga.",
    attribution: "Quadro oficial da empresa (Ashby)",
  },
  smartrecruiters: {
    key: "smartrecruiters",
    label: "SmartRecruiters",
    kind: "board",
    site: "https://www.smartrecruiters.com",
    docsUrl: "https://developers.smartrecruiters.com/docs/posting-api",
    intervalMinutes: 180,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Quadro oficial de vagas de cada empresa que usa o SmartRecruiters (ex.: Bosch). Em quadros com mais de 1.000 vagas, o Farol acompanha as 1.000 mais recentes.",
    terms: "API pública de publicação de vagas; a candidatura acontece na página oficial da vaga.",
    attribution: "Quadro oficial da empresa (SmartRecruiters)",
  },
  workable: {
    key: "workable",
    label: "Workable",
    kind: "board",
    site: "https://www.workable.com",
    docsUrl: "https://workable.readme.io/reference/jobs-1",
    intervalMinutes: 120,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Quadro oficial de vagas de cada empresa que usa o Workable.",
    terms: "Lista pública feita para mostrar as vagas nos sites das empresas; a candidatura acontece na página oficial da vaga.",
    attribution: "Quadro oficial da empresa (Workable)",
  },
  recruitee: {
    key: "recruitee",
    label: "Recruitee",
    kind: "board",
    site: "https://recruitee.com",
    docsUrl: "https://docs.recruitee.com/reference/offers",
    intervalMinutes: 120,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Site de carreiras de cada empresa que usa o Recruitee, comum na Europa (ex.: Channable).",
    terms: "API pública do site de carreiras; a candidatura acontece na página oficial da vaga, muitas vezes no endereço da própria empresa.",
    attribution: "Site de carreiras da empresa (Recruitee)",
  },
  personio: {
    key: "personio",
    label: "Personio",
    kind: "board",
    site: "https://www.personio.com",
    docsUrl: "https://developer.personio.de/docs/retrieving-open-job-positions",
    intervalMinutes: 120,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Quadro oficial de vagas de cada empresa que usa o Personio, comum na Alemanha e na Europa.",
    terms: "XML público das vagas abertas da empresa; a candidatura acontece na página oficial da vaga.",
    attribution: "Quadro oficial da empresa (Personio)",
  },
  adzuna: {
    key: "adzuna",
    label: "Adzuna",
    kind: "query",
    site: "https://www.adzuna.com.br",
    docsUrl: "https://developer.adzuna.com",
    intervalMinutes: 120,
    apiKey: "required",
    dailyLimit: 80,
    coverage: "Agregador com vagas de 19 países, entre eles Brasil, Itália, Alemanha, Espanha, França, Reino Unido e EUA (Portugal não é atendido).",
    terms: "Cada vaga exibida identifica a Adzuna com link e leva pelo endereço de redirecionamento da Adzuna. Uso comercial exige licença.",
    attribution: "Vaga encontrada pela Adzuna",
  },
  jooble: {
    key: "jooble",
    label: "Jooble",
    kind: "query",
    site: "https://br.jooble.org",
    docsUrl: "https://jooble.org/api/about",
    intervalMinutes: 180,
    apiKey: "required",
    dailyLimit: 90,
    coverage: "Agregador com vagas de muitos sites do país do domínio da chave (br.jooble.org = Brasil).",
    terms: "Plano gratuito: 100 consultas por dia por chave. Cada vaga leva pelo link do Jooble.",
    attribution: "Vaga encontrada pelo Jooble",
  },
  email: {
    key: "email",
    label: "Alertas por e-mail",
    kind: "private",
    site: "",
    docsUrl: null,
    intervalMinutes: null,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Vagas dos alertas que você já recebe por e-mail (LinkedIn, Gupy, Indeed, Catho, InfoJobs...).",
    terms: "Um script na sua própria conta do Google envia ao Farol só os alertas de vagas; o Farol extrai os links e não guarda o e-mail.",
    attribution: "Vaga recebida em alerta por e-mail",
  },
  link: {
    key: "link",
    label: "Links registrados",
    kind: "private",
    site: "",
    docsUrl: null,
    intervalMinutes: null,
    apiKey: "none",
    dailyLimit: null,
    coverage: "Vagas que você registrou pelo endereço.",
    terms: "O Farol lê só a página pública da vaga, uma vez, quando você registra o link.",
    attribution: "Vaga registrada por link",
  },
};

/** Fontes de canais privados nunca entram nas operações de outros perfis. */
export const PRIVATE_SOURCES = new Set<SourceKey>(["email", "link"]);

export function sourceLabel(key: string): string {
  return (SOURCE_INFO as Record<string, SourceInfo>)[key]?.label ?? key;
}

/** "Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee ou Personio" */
export const BOARD_SYSTEMS_TEXT = new Intl.ListFormat("pt-BR", { type: "disjunction" }).format(BOARD_SOURCES.map((s) => SOURCE_INFO[s].label));
