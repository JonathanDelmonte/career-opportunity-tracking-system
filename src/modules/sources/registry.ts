import type { SourceKey } from "./types";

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
    coverage: "Vagas que você colou no Farol.",
    terms: "O Farol lê só a página pública da vaga, uma vez, quando você registra o link.",
    attribution: "Vaga registrada por link",
  },
};

/** Fontes de canais privados nunca entram nas operações de outros perfis. */
export const PRIVATE_SOURCES = new Set<SourceKey>(["email", "link"]);

export function sourceLabel(key: string): string {
  return (SOURCE_INFO as Record<string, SourceInfo>)[key]?.label ?? key;
}
