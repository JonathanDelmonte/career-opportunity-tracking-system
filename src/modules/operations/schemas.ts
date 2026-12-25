import { z } from "zod";
import { bool, lines, optInt, optStr, str, strList } from "@/lib/forms";
import { isCountryCode } from "@/lib/countries";
import { AREAS } from "@/modules/sources/areas";
import { SENIORITIES } from "@/modules/sources/classify";
import { FEED_SOURCES, isFeedSource, SEARCHABLE_SOURCES } from "@/modules/sources/types";
import {
  AD_LANGUAGE_CODES,
  BOARDS_MAX,
  CITIES_MAX,
  COUNTRIES_MAX,
  CURRENCY_CODES,
  EXCLUDED_MAX,
  JOB_INTERVAL_DEFAULT,
  JOB_INTERVALS,
  KEYWORDS_MAX,
  OBJECTIVE_MAX,
  OPERATION_NAME_MAX,
  SOURCE_OPTIONS,
} from "./options";

const LIST_SOURCES = new Intl.ListFormat("pt-BR", { type: "disjunction" }).format(FEED_SOURCES.map((key) => SOURCE_OPTIONS.find((o) => o.value === key)!.label));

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

/** Uma opção de uma lista de números; vazio quer dizer "sem escolha". */
export const oneOf = (options: readonly number[], message: string) => z.number({ error: message }).refine((n) => options.includes(n), message);

const countryList = z
  .array(z.string())
  .transform((v) => [...new Set(v.map((c) => c.toUpperCase()))])
  .refine((v) => v.every(isCountryCode), "País inválido")
  .pipe(z.array(z.string()).max(COUNTRIES_MAX, `No máximo ${COUNTRIES_MAX} países`));

/** O que a pessoa quer com a busca, nas palavras dela. */
export const operationObjective = z.string().trim().max(OBJECTIVE_MAX, `Máximo de ${OBJECTIVE_MAX} caracteres`).transform((v) => v || null);

export const operationName = z.string().trim().min(1, "Dê um nome à operação").max(OPERATION_NAME_MAX, `Máximo de ${OPERATION_NAME_MAX} caracteres`);

export const operationSchema = z
  .object({
    name: operationName,
    objective: operationObjective,
    keywords: terms(KEYWORDS_MAX, "palavra-chave"),
    excludedKeywords: terms(EXCLUDED_MAX, "palavra excluída"),
    searchDescription: z.boolean(),
    areas: enumList(AREAS),
    countries: countryList,
    excludedCountries: countryList,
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
    intervalMinutes: oneOf(JOB_INTERVALS, "Escolha uma frequência da lista"),
    autoRun: z.boolean(),
    notify: z.boolean(),
    notifyOutside: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (!v.sources.length && !v.boards.length)
      ctx.addIssue({ code: "custom", path: ["sources"], message: "Escolha pelo menos uma fonte ou acompanhe o quadro de uma empresa." });
    // Sem palavras-chave, as fontes gerais trariam tudo: a área, o contrato ou o nível precisa dizer o que serve.
    if (v.sources.length && !v.keywords.length) {
      if (!v.areas.length && !v.contractTypes.length && !v.seniorities.length)
        ctx.addIssue({ code: "custom", path: ["keywords"], message: "Informe uma palavra-chave ou marque uma área, um contrato ou um nível." });
      if (!v.boards.length && !v.sources.some(isFeedSource))
        ctx.addIssue({ code: "custom", path: ["sources"], message: `Estas fontes só pesquisam por palavra-chave. Sem nenhuma, marque também ${LIST_SOURCES}.` });
    }
    if (v.countries.length && v.countries.every((c) => v.excludedCountries.includes(c)))
      ctx.addIssue({ code: "custom", path: ["excludedCountries"], message: "Todos os países da busca estão aqui. Tire pelo menos um." });
    if (v.salaryMin && !v.salaryCurrency) ctx.addIssue({ code: "custom", path: ["salaryCurrency"], message: "Escolha a moeda do salário mínimo" });
    if (v.salaryMin && !v.salaryPeriod) ctx.addIssue({ code: "custom", path: ["salaryPeriod"], message: "Escolha o período do salário mínimo" });
  });

export type OperationInput = z.output<typeof operationSchema>;

/** Lê o formulário de operação. As etiquetas (TagInput) chegam uma por linha. */
export function readOperationForm(fd: FormData) {
  const age = str(fd, "maxAgeDays");
  return {
    name: str(fd, "name"),
    objective: str(fd, "objective"),
    keywords: lines(fd, "keywords"),
    excludedKeywords: lines(fd, "excludedKeywords"),
    searchDescription: bool(fd, "searchDescription"),
    areas: strList(fd, "areas"),
    countries: strList(fd, "countries"),
    excludedCountries: strList(fd, "excludedCountries"),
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
    intervalMinutes: Number(str(fd, "intervalMinutes")) || JOB_INTERVAL_DEFAULT,
    autoRun: bool(fd, "autoRun"),
    notify: bool(fd, "notify"),
    notifyOutside: bool(fd, "notifyOutside"),
  };
}
