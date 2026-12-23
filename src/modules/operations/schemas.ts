import { z } from "zod";
import { bool, lines, optInt, optStr, str, strList } from "@/lib/forms";
import { isCountryCode } from "@/lib/countries";
import { SENIORITIES } from "@/modules/sources/classify";
import { SEARCHABLE_SOURCES } from "@/modules/sources/types";
import {
  AD_LANGUAGE_CODES,
  BOARDS_MAX,
  CITIES_MAX,
  CURRENCY_CODES,
  EXCLUDED_MAX,
  KEYWORDS_MAX,
  OPERATION_NAME_MAX,
} from "./options";

const WORK_MODES = ["ONSITE", "HYBRID", "REMOTE"] as const;
const CONTRACT_TYPES = ["CLT", "PJ", "INTERNSHIP", "APPRENTICESHIP", "TEMPORARY", "FREELANCE", "VOLUNTEER", "TRAINEE", "FIXED_TERM", "PERMANENT"] as const;

/** Lista sem repetições (ignorando maiúsculas), mantendo a primeira grafia. */
function uniqueText(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const key = item.toLocaleLowerCase("pt-BR");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const terms = (max: number, label: string) =>
  z
    .array(z.string().trim().min(1).max(80, `Cada ${label} pode ter até 80 caracteres`))
    .transform(uniqueText)
    .pipe(z.array(z.string()).max(max, `No máximo ${max} ${label}s`));

export const enumList = <T extends readonly [string, ...string[]]>(values: T) => z.array(z.enum(values)).transform((v) => [...new Set(v)]);

export const operationName = z.string().trim().min(1, "Dê um nome à operação").max(OPERATION_NAME_MAX, `Máximo de ${OPERATION_NAME_MAX} caracteres`);

export const operationSchema = z
  .object({
    name: operationName,
    keywords: terms(KEYWORDS_MAX, "palavra-chave"),
    excludedKeywords: terms(EXCLUDED_MAX, "palavra excluída"),
    searchDescription: z.boolean(),
    countries: z
      .array(z.string())
      .transform((v) => [...new Set(v.map((c) => c.toUpperCase()))])
      .refine((v) => v.every(isCountryCode), "País inválido")
      .pipe(z.array(z.string()).max(60, "No máximo 60 países")),
    cities: terms(CITIES_MAX, "cidade"),
    workModes: enumList(WORK_MODES),
    contractTypes: enumList(CONTRACT_TYPES),
    seniorities: enumList(SENIORITIES),
    languages: enumList(AD_LANGUAGE_CODES),
    salaryMin: z.number({ error: "Informe um número" }).int().min(1, "Informe um valor maior que zero").max(10_000_000, "Valor alto demais").nullable(),
    salaryCurrency: z.enum(CURRENCY_CODES).nullable(),
    salaryPeriod: z.enum(["HOUR", "MONTH", "YEAR"]).nullable(),
    maxAgeDays: z.number().int().min(1).max(365).nullable(),
    sources: enumList(SEARCHABLE_SOURCES),
    boards: z.array(z.string().trim().min(1).max(300)).transform(uniqueText).pipe(z.array(z.string()).max(BOARDS_MAX, `No máximo ${BOARDS_MAX} quadros de empresas`)),
    autoRun: z.boolean(),
    notify: z.boolean(),
    notifyOutside: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (!v.sources.length && !v.boards.length)
      ctx.addIssue({ code: "custom", path: ["sources"], message: "Escolha pelo menos uma fonte ou acompanhe o quadro de uma empresa." });
    // Sem palavra-chave, só faz sentido acompanhar quadros de empresas (todas as vagas delas).
    if (v.sources.length && !v.keywords.length)
      ctx.addIssue({ code: "custom", path: ["keywords"], message: "Informe pelo menos uma palavra-chave. Sem palavras-chave, acompanhe só quadros de empresas." });
    if (v.salaryMin && !v.salaryCurrency) ctx.addIssue({ code: "custom", path: ["salaryCurrency"], message: "Escolha a moeda do salário mínimo" });
    if (v.salaryMin && !v.salaryPeriod) ctx.addIssue({ code: "custom", path: ["salaryPeriod"], message: "Escolha o período do salário mínimo" });
  });

export type OperationInput = z.output<typeof operationSchema>;

/** Lê o formulário de operação. As etiquetas (TagInput) chegam uma por linha. */
export function readOperationForm(fd: FormData) {
  const age = str(fd, "maxAgeDays");
  return {
    name: str(fd, "name"),
    keywords: lines(fd, "keywords"),
    excludedKeywords: lines(fd, "excludedKeywords"),
    searchDescription: bool(fd, "searchDescription"),
    countries: strList(fd, "countries"),
    cities: lines(fd, "cities"),
    workModes: strList(fd, "workModes"),
    contractTypes: strList(fd, "contractTypes"),
    seniorities: strList(fd, "seniorities"),
    languages: strList(fd, "languages"),
    salaryMin: optInt(fd, "salaryMin"),
    salaryCurrency: optStr(fd, "salaryCurrency"),
    salaryPeriod: optStr(fd, "salaryPeriod"),
    maxAgeDays: age === "any" ? null : age ? Number(age) : 30,
    sources: strList(fd, "sources"),
    boards: lines(fd, "boards"),
    autoRun: bool(fd, "autoRun"),
    notify: bool(fd, "notify"),
    notifyOutside: bool(fd, "notifyOutside"),
  };
}
