/** Tipos da inteligência de mercado, sem dependência do servidor. */

/** Conjunto da União Europeia, usado no lugar de um país. */
export const EU = "EU";
/** Números que valem para o mundo todo. */
export const WORLD = "WW";

/** Um número de uma fonte. Campos vazios não são gravados: o padrão do banco é "". */
export interface Observation {
  indicator: string;
  /** ISO 3166-1 alfa-2, "EU" ou "WW". */
  country: string;
  occupation?: string;
  segment?: string;
  /** 2025, 2026-Q3, 2026-11 ou 2026-W51. */
  period: string;
  value: number;
  currency?: string;
  sample?: number;
  flag?: ObservationFlag;
}

/** Ressalvas que as próprias fontes publicam junto do número. */
export type ObservationFlag = "provisional" | "break" | "estimated" | "unreliable";

export const FLAG_LABELS: Record<ObservationFlag, string> = {
  provisional: "dado provisório",
  break: "quebra na série",
  estimated: "estimativa",
  unreliable: "pouca precisão",
};

export const isFlag = (v: string | null | undefined): v is ObservationFlag => Boolean(v && v in FLAG_LABELS);

/** O que uma leitura devolve. */
export interface DatasetReading {
  observations: Observation[];
  /** Data de publicação informada pela fonte (AAAA-MM-DD). */
  releasedAt: string | null;
}

/** Um número como está no banco: sempre com a fonte e, quando ela informa, a amostra e a ressalva. */
export type Fact = Required<Pick<Observation, "indicator" | "country" | "occupation" | "segment" | "period" | "value">> & {
  dataset: string;
  currency: string | null;
  sample: number | null;
  flag: string | null;
};
