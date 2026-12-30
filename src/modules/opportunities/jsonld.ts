import type { SalaryPeriod, WorkMode } from "@/generated/prisma/enums";
import { isObj, jsonLdBlocks, list, metaContent, pageTitle, text, typesOf, walk, type Json, type Obj } from "@/lib/jsonld";
import { htmlToText, oneLine, parseDate } from "@/modules/sources/text";

/**
 * Dados estruturados de vaga (schema.org/JobPosting em JSON-LD), que os sites de vagas publicam
 * para o Google for Jobs. É a forma mais confiável de ler uma página de vaga sem "raspar" o layout.
 * Sem JSON-LD, sobra só o título da página (og:title ou <title>).
 */

export interface PagePosting {
  from: "jsonld" | "meta";
  title: string;
  company: string | null;
  locationText: string | null;
  countryCodes: string[];
  remoteRestriction: string | null;
  workMode: WorkMode | null;
  employmentFields: string[];
  salary: { min: number | null; max: number | null; currency: string | null; period: SalaryPeriod | null; text: string | null } | null;
  description: string | null;
  postedAt: Date | null;
  expiresAt: Date | null;
  canonicalUrl: string | null;
}

const COUNTRY_CODE = /^[A-Z]{2}$/;

function addressOf(place: Json): { locality: string | null; region: string | null; country: string | null } | null {
  if (!isObj(place)) return null;
  const address = isObj(place.address) ? place.address : place;
  const country = text(address.addressCountry);
  return { locality: text(address.addressLocality), region: text(address.addressRegion), country };
}

const PERIODS: Record<string, SalaryPeriod> = { HOUR: "HOUR", MONTH: "MONTH", YEAR: "YEAR", ANNUAL: "YEAR", MONTHLY: "MONTH", HOURLY: "HOUR" };

function salaryOf(value: Json | undefined): PagePosting["salary"] {
  const amount = list(value).find(isObj);
  if (!amount) return null;
  const currency = text(amount.currency)?.toUpperCase().slice(0, 3) ?? null;
  const q = isObj(amount.value) ? amount.value : null;
  const num = (v: Json | undefined) => {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const single = q ? num(q.value) : num(amount.value);
  const min = (q ? num(q.minValue) : null) ?? single;
  const max = (q ? num(q.maxValue) : null) ?? single;
  const unit = (q ? text(q.unitText) : null)?.toUpperCase() ?? null;
  const period = unit ? (PERIODS[unit] ?? null) : null;
  if (min === null && max === null) return null;
  return { min, max, currency, period, text: null };
}

function fromJsonLd(o: Obj): PagePosting | null {
  const title = oneLine(text(o.title) ?? text(o.name), 240);
  if (!title) return null;
  const places = list(o.jobLocation).map(addressOf).filter((a): a is NonNullable<typeof a> => a !== null);
  const countryCodes = [...new Set(places.map((p) => p.country?.toUpperCase() ?? "").filter((c) => COUNTRY_CODE.test(c)))];
  const locationText =
    [
      ...new Set(
        places.map((p) => [p.locality, p.region, p.country && !COUNTRY_CODE.test(p.country.toUpperCase()) ? p.country : p.country?.toUpperCase()].filter(Boolean).join(", ")),
      ),
    ]
      .filter(Boolean)
      .join(" · ") || null;
  const remote = list(o.jobLocationType).some((t) => typeof t === "string" && /telecommute|remote/i.test(t));
  const restriction = list(o.applicantLocationRequirements)
    .map((r) => text(r))
    .filter((r): r is string => Boolean(r))
    .join(", ");
  // A descrição do JobPosting costuma vir em HTML (às vezes escapado): vira texto puro.
  const description = typeof o.description === "string" ? htmlToText(o.description) || null : null;
  return {
    from: "jsonld",
    title,
    company: oneLine(text(o.hiringOrganization), 160),
    locationText,
    countryCodes,
    remoteRestriction: remote ? restriction || null : null,
    workMode: remote ? "REMOTE" : null,
    employmentFields: list(o.employmentType)
      .map((t) => text(t))
      .filter((t): t is string => Boolean(t)),
    salary: salaryOf(o.baseSalary ?? o.estimatedSalary),
    description,
    postedAt: parseDate(text(o.datePosted)),
    expiresAt: parseDate(text(o.validThrough), { lastDay: true }),
    canonicalUrl: text(o.url),
  };
}

/** Lê a vaga da página: JSON-LD JobPosting ou, sem ele, só o título. */
export function extractJobPosting(html: string): PagePosting | null {
  for (const block of jsonLdBlocks(html))
    for (const o of walk(block))
      if (typesOf(o).includes("JobPosting")) {
        const posting = fromJsonLd(o);
        if (posting) return posting;
      }
  const title = oneLine(pageTitle(html), 240);
  if (!title) return null;
  return {
    from: "meta",
    title,
    company: oneLine(metaContent(html, "og:site_name"), 160),
    locationText: null,
    countryCodes: [],
    remoteRestriction: null,
    workMode: null,
    employmentFields: [],
    salary: null,
    description: metaContent(html, "og:description") ?? metaContent(html, "description"),
    postedAt: null,
    expiresAt: null,
    canonicalUrl: null,
  };
}
