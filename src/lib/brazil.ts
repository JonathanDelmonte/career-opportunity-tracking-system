/** Estados brasileiros, para escolher em vez de digitar. */
import { normalizeText } from "./utils";

export const BRAZIL_STATES = [
  { code: "AC", name: "Acre" },
  { code: "AL", name: "Alagoas" },
  { code: "AP", name: "Amapá" },
  { code: "AM", name: "Amazonas" },
  { code: "BA", name: "Bahia" },
  { code: "CE", name: "Ceará" },
  { code: "DF", name: "Distrito Federal" },
  { code: "ES", name: "Espírito Santo" },
  { code: "GO", name: "Goiás" },
  { code: "MA", name: "Maranhão" },
  { code: "MT", name: "Mato Grosso" },
  { code: "MS", name: "Mato Grosso do Sul" },
  { code: "MG", name: "Minas Gerais" },
  { code: "PA", name: "Pará" },
  { code: "PB", name: "Paraíba" },
  { code: "PR", name: "Paraná" },
  { code: "PE", name: "Pernambuco" },
  { code: "PI", name: "Piauí" },
  { code: "RJ", name: "Rio de Janeiro" },
  { code: "RN", name: "Rio Grande do Norte" },
  { code: "RS", name: "Rio Grande do Sul" },
  { code: "RO", name: "Rondônia" },
  { code: "RR", name: "Roraima" },
  { code: "SC", name: "Santa Catarina" },
  { code: "SP", name: "São Paulo" },
  { code: "SE", name: "Sergipe" },
  { code: "TO", name: "Tocantins" },
] as const;

/** Reconhece o estado pela sigla ou pelo nome, com ou sem acentos ("mg", "minas gerais"). */
export function findBrazilState(value: string | null | undefined) {
  const v = normalizeText(value ?? "");
  if (!v) return undefined;
  return BRAZIL_STATES.find((s) => s.code.toLowerCase() === v || normalizeText(s.name) === v);
}

/**
 * O campo guarda texto livre (perfis antigos e outros países). Um estado brasileiro reconhecido vira
 * o nome completo; qualquer outro texto volta como está, para não perder o que já foi salvo.
 */
export function canonicalState(value: string | null | undefined): string {
  return findBrazilState(value)?.name ?? (value ?? "").trim();
}
