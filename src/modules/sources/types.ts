import type { ContractType, SalaryPeriod, WorkMode } from "@/generated/prisma/enums";

/** Listas públicas que o agendador lê inteiras e que servem a todas as operações. */
export const FEED_SOURCES = ["remotive", "arbeitnow", "remoteok", "github", "iel", "un"] as const;
export type FeedSource = (typeof FEED_SOURCES)[number];

/** Fontes consultadas pelas palavras-chave de cada operação. */
export const QUERY_SOURCES = ["himalayas", "jobicy", "jobtech", "adzuna", "jooble"] as const;
export type QuerySource = (typeof QUERY_SOURCES)[number];

/** Fontes que uma operação pode selecionar diretamente, na ordem do formulário (os quadros de empresas entram por `boards`). */
export const SEARCHABLE_SOURCES = ["remotive", "arbeitnow", "himalayas", "remoteok", "jobicy", "github", "iel", "un", "jobtech", "adzuna", "jooble"] as const satisfies readonly (FeedSource | QuerySource)[];
export type SearchableSource = (typeof SEARCHABLE_SOURCES)[number];

/** Sistemas de recrutamento com um quadro público por empresa. */
export const BOARD_SOURCES = ["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "recruitee", "personio"] as const;
export type BoardSource = (typeof BOARD_SOURCES)[number];

/** Fontes de vagas do Farol. Cada uma tem um conector próprio em ./connectors. */
export const SOURCE_KEYS = [...SEARCHABLE_SOURCES, ...BOARD_SOURCES, "email", "link"] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];

export const isFeedSource = (key: string): key is FeedSource => (FEED_SOURCES as readonly string[]).includes(key);
export const isQuerySource = (key: string): key is QuerySource => (QUERY_SOURCES as readonly string[]).includes(key);
export const isBoardSource = (key: string): key is BoardSource => (BOARD_SOURCES as readonly string[]).includes(key);

/** Serviços com chave de API cadastrada pela pessoa: fontes de vagas e a busca de eventos na web (Tavily). */
export const KEYED_SOURCES = ["adzuna", "jooble", "himalayas", "tavily"] as const;
export type KeyedSource = (typeof KEYED_SOURCES)[number];

/** Vaga como o conector a entrega, antes da classificação. Só dados públicos do anúncio. */
export interface RawPosting {
  externalId: string;
  url: string;
  sourceUrl?: string | null;
  title: string;
  company?: string | null;
  locationText?: string | null;
  /** Países já informados de forma estruturada pela fonte (ISO alfa-2). */
  countryCodes?: string[];
  /** Restrição de localização declarada pela fonte (nomes de países/regiões, para vagas remotas). */
  remoteRestriction?: string | null;
  workMode?: WorkMode | null;
  /** Campos de tipo de vínculo da fonte ("full_time", "Contract", "CDI"...). */
  employmentFields?: (string | null | undefined)[];
  /** Pistas de senioridade da fonte ("Mid-level", "Entry level"). */
  seniorityHints?: string[];
  salary?: {
    min?: number | null;
    max?: number | null;
    currency?: string | null;
    period?: SalaryPeriod | null;
    text?: string | null;
  } | null;
  description?: string | null;
  /** Idioma do anúncio, quando o conector sabe mais do que o texto mostra; nulo, não se sabe. Sem o campo, sai do texto. */
  language?: string | null;
  tags?: string[];
  /** Escolaridade mínima e, se houver, a máxima, como a fonte as escreve em campos próprios. */
  schooling?: (string | null | undefined)[];
  postedAt?: Date | null;
  expiresAt?: Date | null;
  visaSponsorship?: boolean | null;
}

/** Uma parte da lista que veio inteira nesta leitura: o que era dela e não apareceu saiu do ar. */
export interface Coverage {
  /** Começo dos ids externos dessa parte ("backend-br/vagas#"). Sem ele, é a lista toda. */
  prefix?: string;
  /** A parte só veio inteira a partir desta data de publicação (a lista foi cortada nas mais recentes). */
  since?: Date | null;
}

/** O que uma leitura de lista ou de quadro trouxe. */
export interface FeedReading {
  postings: RawPosting[];
  /** Vazio quando a fonte só mostra as novidades: sumir da lista não quer dizer que a vaga fechou. */
  covered: Coverage[];
  /** Vagas já guardadas que continuam na lista e não precisaram ser lidas de novo. */
  seen?: string[];
  /** O que esta fonte não mostra por inteiro, sempre ("as 1.000 mais recentes de 4.906"). */
  note?: string;
  /** Parte que falhou agora: a leitura vale, mas ficou incompleta. */
  failed?: string;
}

/** Vaga já guardada de uma lista, para o conector não abrir de novo o que não mudou. */
export interface KnownPosting {
  title: string;
  postedAt: Date | null;
  described: boolean;
}

/** Vagas abertas já guardadas desta lista, por id externo. */
export type FeedMemory = () => Promise<Map<string, KnownPosting>>;

/** Vaga normalizada e classificada, pronta para gravar em Opportunity. */
export interface NormalizedPosting {
  source: SourceKey;
  externalId: string;
  feedKey: string | null;
  url: string;
  sourceUrl: string | null;
  title: string;
  company: string | null;
  locationText: string | null;
  countryCodes: string[];
  remoteScope: string[];
  workMode: WorkMode | null;
  contractType: ContractType | null;
  employmentText: string | null;
  seniority: string | null;
  category: string;
  /** Área profissional (areas.ts). */
  area: string;
  language: string | null;
  requiredLanguages: string[];
  restrictions: string[];
  /** Escolaridade pedida (schooling.ts). */
  schooling: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  salaryText: string | null;
  description: string | null;
  tags: string[];
  visaSponsorship: boolean | null;
  postedAt: Date | null;
  expiresAt: Date | null;
  dedupKey: string;
  contentHash: string;
}

/** Erros com significado para o histórico da execução. */
export class SourceError extends Error {
  constructor(
    message: string,
    readonly kind: "rate_limited" | "auth" | "not_found" | "unavailable" | "invalid_response" | "timeout" | "blocked",
    readonly status?: number,
    /** Quando a própria fonte diz a partir de que hora dá para tentar de novo. */
    readonly retryAt?: Date,
  ) {
    super(message);
    this.name = "SourceError";
  }
}
