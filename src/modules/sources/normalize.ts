import { createHash } from "node:crypto";
import { isCountryCode } from "@/lib/countries";
import { detectCategory, detectContract, detectLanguage, detectRequiredLanguages, detectRestrictions, detectSeniority, detectVisaSponsorship } from "./classify";
import { detectArea } from "./detect-area";
import { parseLocation, scopeOf } from "./location";
import { parseSalaryText } from "./salary";
import { internshipSchooling, statedSchooling } from "./schooling";
import { htmlToText, normalizeText, oneLine, safeUrl, tidyText, truncate } from "./text";
import type { NormalizedPosting, RawPosting, SourceKey } from "./types";

export const DESCRIPTION_MAX = 6000;

const COMPANY_SUFFIXES =
  /\b(inc|incorporated|ltd|limited|llc|llp|gmbh|ag|se|sa|s a|sas|sarl|srl|s r l|spa|s p a|bv|b v|nv|plc|co|corp|corporation|company|group|holding|holdings|ltda|eireli|me|mei|oy|ab|as|aps|kg|ug|pty|pte|kk)\b/g;

/** Nome de empresa comparável ("Stripe, Inc." → "stripe"). */
export function companyKey(name: string | null | undefined): string {
  return normalizeText(name).replace(COMPANY_SUFFIXES, " ").replace(/\s+/g, " ").trim();
}

/** Título comparável: sem marcações de gênero e sem texto entre parênteses de local/regime. */
export function titleKey(title: string): string {
  return normalizeText(
    title
      .replace(/\((m|w|d|f|h|x|all genders|m\/w\/d|w\/m\/d|m\/f\/d|f\/m\/d|h\/f|f\/h|m\/f)[^)]*\)/gi, " ")
      .replace(/\b(m\/w\/d|w\/m\/d|m\/f\/d|f\/m\/d|h\/f|f\/h|m\/f|w\/m)\b/gi, " ")
      .replace(/\s[-–|]\s(remote|remoto|hybrid|hibrido).*$/i, " "),
  );
}

/**
 * Chave de duplicidade entre fontes: empresa + título + local principal.
 * Sem empresa, não há como afirmar que duas vagas são a mesma — a chave fica exclusiva.
 */
export function dedupKeyFor(p: { source: string; externalId: string; company: string | null; title: string; countryCodes: string[]; workMode: string | null }): string {
  const company = companyKey(p.company);
  const where = p.workMode === "REMOTE" ? "remote" : (p.countryCodes[0] ?? "?");
  const basis = company ? `${company}|${titleKey(p.title)}|${where}` : `${p.source}|${p.externalId}`;
  return createHash("sha256").update(basis).digest("hex").slice(0, 32);
}

/** Impressão do anúncio. A área fica de fora: ela sai do título e das etiquetas, que já estão aqui. */
function hashContent(p: Omit<NormalizedPosting, "contentHash">): string {
  const relevant = [
    p.url, p.sourceUrl, p.title, p.company, p.locationText, p.countryCodes.join(","), p.remoteScope.join(","), p.workMode,
    p.contractType, p.employmentText, p.seniority, p.language, p.requiredLanguages.join(","), p.restrictions.join(","),
    p.salaryMin, p.salaryMax, p.salaryCurrency, p.salaryPeriod, p.salaryText, p.description, p.tags.join(","),
    p.visaSponsorship, p.postedAt?.toISOString(), p.expiresAt?.toISOString(), p.category,
    // Só entra quando existe: assim, as vagas que não a informam continuam com a impressão que já tinham.
    ...(p.schooling.length ? [p.schooling.join(",")] : []),
  ];
  return createHash("sha256").update(JSON.stringify(relevant)).digest("hex").slice(0, 32);
}

/** Classifica uma vaga bruta: local, modalidade, contrato, senioridade, idioma, restrições e chaves. */
export function normalizePosting(source: SourceKey, raw: RawPosting, opts: { feedKey?: string | null } = {}): NormalizedPosting | null {
  const url = safeUrl(raw.url);
  const title = oneLine(raw.title, 240);
  if (!url || !title || !raw.externalId) return null;

  // Os conectores já entregam texto; HTML que escape (marcas ou marcas escapadas) vira texto aqui.
  const rawDescription = raw.description && /<\/?[a-z][a-z0-9]*[\s>/]|&lt;\/?[a-z]/i.test(raw.description) ? htmlToText(raw.description) : raw.description;
  const description = truncate(rawDescription ? tidyText(rawDescription) : null, DESCRIPTION_MAX);
  const locationText = oneLine(raw.locationText, 240);
  const loc = parseLocation(locationText, raw.countryCodes?.length === 1 ? raw.countryCodes[0] : null);
  const restriction = raw.remoteRestriction ? parseLocation(raw.remoteRestriction) : null;

  let workMode = raw.workMode ?? loc.workMode ?? null;
  // Título "(Remote)" / "– Remoto" também indica a modalidade.
  if (!workMode) workMode = parseLocation(title).workMode === "REMOTE" ? "REMOTE" : null;

  const countryCodes = [...new Set([...(raw.countryCodes ?? []), ...loc.countryCodes])].filter((c) => /^[A-Z]{2}$/.test(c) && isCountryCode(c)).sort();
  let remoteScope: string[] = [];
  if (workMode === "REMOTE") {
    remoteScope = restriction ? scopeOf(restriction) : scopeOf({ ...loc, countryCodes });
  }

  const company = oneLine(raw.company, 160);
  const titleLevel = detectSeniority(title, raw.seniorityHints ?? []);
  const contract = detectContract(raw.employmentFields ?? [], title, titleLevel);
  // No Brasil, um emprego efetivo é regido pela CLT. Num trabalho remoto, a empresa pode ser de fora, e o vínculo, outro.
  if (contract.contractType === "PERMANENT" && workMode !== "REMOTE" && countryCodes.join() === "BR") contract.contractType = "CLT";
  const { contractType, employmentText } = contract;
  // "Gabinete do Desembargador Fulano Júnior": o contrato que a fonte informa vale mais do que uma palavra do título.
  const seniority = contractType === "INTERNSHIP" ? "INTERN" : contractType === "APPRENTICESHIP" ? "APPRENTICE" : titleLevel;
  const category = detectCategory(contract, seniority);
  const fullText = `${title}\n${description ?? ""}`;
  const language = raw.language === undefined ? detectLanguage(description ? fullText : null) : raw.language;
  const requiredLanguages = detectRequiredLanguages(fullText).map((r) => `${r.lang}:${r.demand}`);
  const restrictions = detectRestrictions(fullText);
  const stated = statedSchooling(raw.schooling ?? []);
  const schooling = !stated.length && category === "INTERNSHIP" && countryCodes.includes("BR") ? internshipSchooling(title) : stated;
  const visaSponsorship = detectVisaSponsorship(description, raw.visaSponsorship);

  const parsedSalary = raw.salary?.text && raw.salary.min == null ? parseSalaryText(raw.salary.text, raw.salary.currency) : null;
  const salaryMin = raw.salary?.min ?? parsedSalary?.min ?? null;
  const salaryMax = raw.salary?.max ?? parsedSalary?.max ?? null;

  const tags = [...new Set((raw.tags ?? []).map((t) => oneLine(t, 60)).filter((t): t is string => Boolean(t)))].slice(0, 20);

  const base: Omit<NormalizedPosting, "contentHash"> = {
    source,
    externalId: raw.externalId.slice(0, 200),
    feedKey: opts.feedKey ?? null,
    url,
    sourceUrl: safeUrl(raw.sourceUrl) ?? null,
    title,
    company,
    locationText,
    countryCodes,
    remoteScope,
    workMode,
    contractType,
    employmentText,
    seniority,
    category,
    area: detectArea(title, tags),
    language,
    requiredLanguages,
    restrictions,
    schooling,
    salaryMin: salaryMin && salaryMin > 0 ? Math.round(salaryMin) : null,
    salaryMax: salaryMax && salaryMax > 0 ? Math.round(salaryMax) : null,
    salaryCurrency: raw.salary?.currency ?? parsedSalary?.currency ?? null,
    salaryPeriod: raw.salary?.period ?? parsedSalary?.period ?? null,
    salaryText: oneLine(raw.salary?.text, 120),
    description,
    tags,
    visaSponsorship,
    postedAt: raw.postedAt ?? null,
    expiresAt: raw.expiresAt ?? null,
    dedupKey: "",
  };
  base.dedupKey = dedupKeyFor(base);
  return { ...base, contentHash: hashContent(base) };
}
