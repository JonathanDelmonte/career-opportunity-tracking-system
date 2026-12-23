import { parseCsv, parseCsvLine } from "@/lib/csv";
import { fetchLines } from "@/modules/market/connectors/http";
import { EU_MEMBERS } from "@/lib/countries";
import { MARKET_COUNTRIES } from "@/modules/market/countries";
import { SURVEY_MIN_ANSWERS } from "@/modules/market/datasets";
import { OCCUPATIONS, type Occupation } from "@/modules/market/occupations";
import { technologyFromSource } from "@/modules/market/technologies";
import { EU, type DatasetReading, type Observation } from "@/modules/market/types";
import { USER_AGENT, fetchText } from "@/modules/sources/http";
import { readSheet, unzip } from "./xlsx";

/** Fontes grandes demais para o Farol ler a cada poucos dias. Cada função baixa os originais e devolve só os números usados. */

export interface Snapshot extends DatasetReading {
  sources: string[];
}

const PERCENTILES = ["p10", "p25", "p50", "p75", "p90"] as const;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const plain = (html: string): string => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const money = (text: string | undefined): number => Number((text ?? "").replace(/[$,£\s]/g, ""));
const withCode = <K extends "us" | "gb" | "ca">(country: K) => OCCUPATIONS.filter((o): o is Occupation & Record<K, string> => Boolean(o[country]));

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${url} respondeu HTTP ${res.status}.`);
  return Buffer.from(await res.arrayBuffer());
}

/** Registros de um CSV que pode ter quebras de linha dentro das aspas. */
async function* csvRecords(lines: AsyncIterable<string>): AsyncGenerator<Record<string, string>> {
  let header: string[] | null = null;
  let pending = "";
  for await (const line of lines) {
    pending = pending ? `${pending}\n${line}` : line;
    if ((pending.match(/"/g)?.length ?? 0) % 2) continue;
    const fields = parseCsvLine(header ? pending : pending.replace(/^\uFEFF/, ""));
    pending = "";
    if (!header) header = fields;
    else yield Object.fromEntries(header.map((name, i) => [name, fields[i] ?? ""]));
  }
}

// ───────────────────────────── Estados Unidos: BLS, em O*NET OnLine ─────────────────────────────

const ONLINE = "https://www.onetonline.org/link";

/** "10% Much faster than average" → posição em relação à média das profissões. */
const PACE: [RegExp, string][] = [
  [/much faster/i, "much_faster"],
  [/faster/i, "faster"],
  [/slower/i, "slower"],
  [/little or no change/i, "stable"],
  [/decline/i, "decline"],
  [/average/i, "average"],
];

export async function bls(): Promise<Snapshot> {
  const observations: Observation[] = [];
  for (const { slug, us } of withCode("us")) {
    const page = plain((await fetchText(`${ONLINE}/localwages/${us}`, "O*NET OnLine", { headers: { accept: "text/html" } })).text);
    const wageYear = /Bureau of Labor Statistics (\d{4}) wage data/.exec(page)?.[1];
    if (!wageYear) throw new Error(`Ano dos salários não encontrado (${us}).`);
    await sleep(400);
    const [wages] = parseCsv((await fetchText(`${ONLINE}/localwagestable/${us}/LocalWages_${us}_US.csv?fmt=csv`, "O*NET OnLine", { headers: { accept: "text/csv" } })).text);
    const columns = ["Annual Low (10%)", "Annual QL (25%)", "Annual Median (50%)", "Annual QU (75%)", "Annual High (90%)"];
    columns.forEach((column, i) => {
      const value = money(wages?.[column]);
      // Acima do teto da pesquisa a fonte publica "$239,200 or more".
      if (value > 0) observations.push({ indicator: "salary.year", country: "US", occupation: slug, segment: PERCENTILES[i], period: wageYear, value, currency: "USD" });
    });
    await sleep(400);
    const trends = plain((await fetchText(`${ONLINE}/localtrends/${us}`, "O*NET OnLine", { headers: { accept: "text/html" } })).text);
    const now = /Employment \((\d{4})\) ([\d,]+) employees/.exec(trends);
    const future = /Projected employment \((\d{4})\) ([\d,]+) employees/.exec(trends);
    const growth = /Projected growth \(\d{4}-\d{4}\) (-?\d+)% ([A-Za-z ]+?)(?: Projected|$)/.exec(trends);
    const openings = /Projected annual job openings \(\d{4}-\d{4}\) ([\d,]+)/.exec(trends);
    if (!now || !future || !growth || !openings) throw new Error(`Projeção não encontrada (${us}).`);
    const base = { country: "US", occupation: slug } as const;
    observations.push(
      { indicator: "jobs.employed", ...base, period: now[1]!, value: money(now[2]) },
      { indicator: "jobs.projected", ...base, period: future[1]!, value: money(future[2]) },
      { indicator: "jobs.growth", ...base, segment: PACE.find(([re]) => re.test(growth[2]!))?.[1] ?? "average", period: future[1]!, value: Number(growth[1]) },
      { indicator: "jobs.openings", ...base, period: future[1]!, value: money(openings[1]) },
    );
    await sleep(400);
  }
  return { observations, releasedAt: null, sources: [`${ONLINE}/localwages/15-1252.00`, `${ONLINE}/localtrends/15-1252.00`] };
}

// ───────────────────────────── Estados Unidos: O*NET ─────────────────────────────

const ONET = "https://www.onetcenter.org/dl_files/database/db_31_1_csv";

/** Categorias da escala RL reunidas em quatro níveis. */
const EDUCATION = (category: number) => (category <= 4 ? "none" : category === 5 ? "short" : category <= 7 ? "bachelor" : "graduate");

export async function onet(): Promise<Snapshot> {
  const get = async (file: string) => parseCsv((await fetchText(`${ONET}/${file}.csv`, "O*NET", { headers: { accept: "text/csv" }, timeoutMs: 90_000 })).text);
  const [software, education, zones] = [await get("software_skills"), await get("education"), await get("job_zones")];
  const bySoc = new Map(withCode("us").map((o) => [o.us, o.slug]));
  const year = (date: string | undefined) => (date ?? "").slice(-4);
  const observations: Observation[] = [];
  for (const row of software) {
    const occupation = bySoc.get(row["O*NET-SOC Code"]!);
    const name = occupation && row["In Demand"] === "Y" ? technologyFromSource(row["Workplace Example"]!) : null;
    if (name && !observations.some((o) => o.occupation === occupation && o.segment === name))
      observations.push({ indicator: "req.technology", country: "US", occupation, segment: name, period: "2026", value: row["Hot Technology"] === "Y" ? 2 : 1 });
  }
  const levels = new Map<string, Observation>();
  for (const row of education) {
    const occupation = bySoc.get(row["O*NET-SOC Code"]!);
    const share = Number(row["Data Value"]);
    if (!occupation || row["Scale ID"] !== "RL" || !(share > 0)) continue;
    const segment = EDUCATION(Number(row.Category));
    const level = levels.get(`${occupation}|${segment}`) ?? { indicator: "req.education", country: "US", occupation, segment, period: year(row.Date), value: 0, sample: Number(row.N) };
    level.value = Math.round((level.value + share) * 100) / 100;
    if (row["Recommend Suppress"] === "Y") level.flag = "unreliable";
    levels.set(`${occupation}|${segment}`, level);
  }
  observations.push(...levels.values());
  for (const row of zones) {
    const occupation = bySoc.get(row["O*NET-SOC Code"]!);
    if (occupation) observations.push({ indicator: "req.job_zone", country: "US", occupation, period: year(row.Date), value: Number(row["Job Zone"]) });
  }
  return { observations, releasedAt: null, sources: [`${ONET}/software_skills.csv`, `${ONET}/education.csv`, `${ONET}/job_zones.csv`] };
}

// ───────────────────────────── Reino Unido: ASHE ─────────────────────────────

const ASHE = {
  year: "2026",
  provisional: true,
  releasedAt: "2026-10-15",
  url: "https://www.ons.gov.uk/file?uri=/employmentandlabourmarket/peopleinwork/earningsandworkinghours/datasets/occupation4digitsoc2010ashetable14/2026provisional/ashetable142026provisional.zip",
};
/** Colunas da tabela 14.7: empregos (milhares), mediana, média e percentis. */
const ASHE_COLUMNS: Record<string, string> = { H: "p10", J: "p25", D: "p50", O: "p75", Q: "p90", F: "mean" };
/** Coeficiente de variação a partir do qual o ONS pede cautela. */
const IMPRECISE = 10;

export async function ashe(): Promise<Snapshot> {
  const files = unzip(await download(ASHE.url));
  const sheet = (table: string) => {
    const name = [...files.keys()].find((n) => n.includes(`Table ${table} `));
    if (!name) throw new Error(`Tabela ${table} não encontrada.`);
    return new Map(readSheet(files.get(name)!(), "Full-Time").map((row) => [(row.B ?? "").replace(/\D/g, ""), row]));
  };
  const [pay, precision] = [sheet("14.7a"), sheet("14.7b")];
  const observations = withCode("gb").flatMap(({ slug, gb }): Observation[] => {
    const row = pay.get(gb);
    if (!row) throw new Error(`Profissão ${gb} não encontrada.`);
    const base = { country: "GB", occupation: slug, period: ASHE.year } as const;
    const flag = (column: string) => (Number(precision.get(gb)?.[column]) > IMPRECISE ? "unreliable" : ASHE.provisional ? "provisional" : undefined);
    return [
      ...(Number(row.C) > 0 ? [{ indicator: "jobs.employed", ...base, value: Number(row.C) * 1000, flag: flag("C") }] : []),
      // "x" e "..": a fonte não publica por falta de precisão ou sigilo.
      ...Object.entries(ASHE_COLUMNS).flatMap(([column, segment]) =>
        Number(row[column]) > 0 ? [{ indicator: "salary.year", ...base, segment, value: Math.round(Number(row[column])), currency: "GBP", flag: flag(column) }] : [],
      ),
    ] as Observation[];
  });
  return { observations, releasedAt: ASHE.releasedAt, sources: [ASHE.url] };
}

// ───────────────────────────── Canadá: Job Bank ─────────────────────────────

const JOBBANK = "https://open.canada.ca/data/dataset/adad580f-76b0-4502-bd05-20c125de9116/resource/d40ef986-af07-4682-8f7f-43f019a6e588/download/2a71-das-wage2026opendata-esdc-all-18nov2026-vf.csv";
const JOBBANK_COLUMNS: Record<string, string> = {
  Low_Wage_Salaire_Minium: "p10",
  Quartile1_Wage_Salaire_Quartile1: "p25",
  Median_Wage_Salaire_Median: "p50",
  Quartile3_Wage_Salaire_Quartile3: "p75",
  High_Wage_Salaire_Maximal: "p90",
  Average_Wage_Salaire_Moyen: "mean",
};

export async function jobbank(): Promise<Snapshot> {
  const byNoc = new Map(withCode("ca").map((o) => [`NOC_${o.ca}`, o.slug]));
  const observations: Observation[] = [];
  let releasedAt: string | null = null;
  for await (const row of csvRecords(fetchLines(JOBBANK, "Job Bank", { timeoutMs: 120_000 }))) {
    const occupation = byNoc.get(row.NOC_CNP!);
    if (!occupation || row.prov !== "NAT" || row.Annual_Wage_Flag_Salaire_annuel !== "0") continue;
    releasedAt = row.Revision_Date_Date_revision ?? null;
    for (const [column, segment] of Object.entries(JOBBANK_COLUMNS))
      if (Number(row[column]) > 0)
        observations.push({ indicator: "salary.hour", country: "CA", occupation, segment, period: row.Reference_Period!.slice(-4), value: Number(row[column]), currency: "CAD" });
  }
  return { observations, releasedAt, sources: [JOBBANK] };
}

// ───────────────────────────── Stack Overflow: remuneração (microdados de 2025) ─────────────────────────────

const SURVEY = "https://media.githubusercontent.com/media/StackExchange/Survey/main/packages/archive/2025/results.csv";

/** Funções parecidas que não têm linha própria no catálogo. */
const EXTRA_ROLES: Record<string, string> = { "Developer, game or graphics": "desenvolvimento-de-software", "Developer, AI apps or physical AI": "ciencia-de-dados" };
/** Tempo de experiência profissional, em anos. */
const band = (years: number) => (years <= 2 ? "0-2" : years <= 5 ? "3-5" : years <= 10 ? "6-10" : years <= 20 ? "11-20" : "21+");
/** Fora desta faixa, quase sempre é erro de moeda ou de período. */
const PAY_RANGE = [1_000, 1_000_000] as const;

function countryNames(): Map<string, string> {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  return new Map([
    ...MARKET_COUNTRIES.map((c) => [names.of(c.code)!, c.code] as const),
    ["United States of America", "US"],
    ["United Kingdom of Great Britain and Northern Ireland", "GB"],
    ["Czech Republic", "CZ"],
    ["Republic of Korea", "KR"],
    ["Turkey", "TR"],
  ]);
}

const quantile = (sorted: number[], q: number): number => {
  const at = (sorted.length - 1) * q;
  const low = sorted[Math.floor(at)]!;
  return Math.round(low + (sorted[Math.ceil(at)]! - low) * (at - Math.floor(at)));
};

export async function surveySalaries(): Promise<Snapshot> {
  const roles = new Map([...OCCUPATIONS.flatMap((o) => o.survey.map((role) => [role, o.slug] as const)), ...Object.entries(EXTRA_ROLES)]);
  const countries = countryNames();
  const groups = new Map<string, number[]>();
  for await (const row of csvRecords(fetchLines(SURVEY, "Stack Overflow", { timeoutMs: 180_000, maxBytes: 250 * 1024 * 1024 }))) {
    const country = countries.get(row.Country!);
    const occupation = roles.get(row.DevType!);
    const pay = Number(row.ConvertedCompYearly);
    if (!country || !occupation || row.Employment !== "Employed" || !(pay >= PAY_RANGE[0] && pay <= PAY_RANGE[1])) continue;
    const years = row.WorkExp && row.WorkExp !== "NA" ? band(Number(row.WorkExp)) : null;
    for (const place of EU_MEMBERS.includes(country) ? [country, EU] : [country])
      for (const role of ["", occupation])
        for (const experience of years ? ["", years] : [""]) {
          const key = `${place}|${role}|${experience}`;
          const group = groups.get(key);
          if (group) group.push(pay);
          else groups.set(key, [pay]);
        }
  }
  const observations: Observation[] = [];
  for (const [key, values] of groups) {
    const [country, occupation, experience] = key.split("|") as [string, string, string];
    const sorted = values.sort((a, b) => a - b);
    const sample = sorted.length;
    const add = (segment: string, q: number) => observations.push({ indicator: "salary.survey_usd", country, occupation, segment, period: "2025", value: quantile(sorted, q), currency: "USD", sample });
    if (sample < SURVEY_MIN_ANSWERS) continue;
    add(experience ? `p50:${experience}` : "p50", 0.5);
    if (!experience && sample >= SURVEY_MIN_ANSWERS * 2) {
      add("p25", 0.25);
      add("p75", 0.75);
    }
  }
  return { observations, releasedAt: "2025-07-29", sources: [SURVEY] };
}
