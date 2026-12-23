import { EU } from "./types";

/** Os cinco mercados que o Farol analisa em separado. */
export const MAIN_MARKETS = ["BR", EU, "US", "CA", "GB"] as const;
/** Colunas que ainda dá para ler lado a lado. */
export const MAX_COMPARED = 6;
