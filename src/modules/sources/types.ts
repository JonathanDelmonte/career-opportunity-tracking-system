import type { ContractType, SalaryPeriod, WorkMode } from "@/generated/prisma/enums";

/** Fontes de vagas do Farol. Cada uma tem um conector próprio em ./connectors. */
export const SOURCE_KEYS = ["remotive", "arbeitnow", "himalayas", "greenhouse", "lever", "ashby", "adzuna", "jooble", "email", "link"] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];

/** Fontes que uma operação pode selecionar diretamente (os quadros de empresas entram por `boards`). */
export const SEARCHABLE_SOURCES = ["remotive", "arbeitnow", "himalayas", "adzuna", "jooble"] as const;
export type SearchableSource = (typeof SEARCHABLE_SOURCES)[number];

export const BOARD_SOURCES = ["greenhouse", "lever", "ashby"] as const;
export type BoardSource = (typeof BOARD_SOURCES)[number];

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
  tags?: string[];
  postedAt?: Date | null;
  expiresAt?: Date | null;
  visaSponsorship?: boolean | null;
}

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
  language: string | null;
  requiredLanguages: string[];
  restrictions: string[];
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
  ) {
    super(message);
    this.name = "SourceError";
  }
}
