import { expandScope } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";
import { marketCountry } from "./countries";
import { occupationFromTitle } from "./occupations";
import { technologiesIn } from "./technologies";
import { WORLD, type Observation } from "./types";

/**
 * Indicadores a partir das vagas de tecnologia abertas que o Farol leu. É uma amostra, não o mercado:
 * todo percentual guarda sobre quantas vagas foi calculado.
 */

export interface VacancyForStats {
  title: string;
  company: string | null;
  countryCodes: readonly string[];
  remoteScope: readonly string[];
  workMode: string | null;
  seniority: string | null;
  language: string | null;
  requiredLanguages: readonly string[];
  visaSponsorship: boolean | null;
  tags: readonly string[];
  description: string | null;
}

/** Com menos vagas que isso, um percentual diz mais sobre a sorte do que sobre o mercado. */
export const MIN_SAMPLE = 30;
const TOP_TECHNOLOGIES = 40;
const TOP_BY_OCCUPATION = 20;
const TOP_COMPANIES = 30;
/** País de residência usado para contar as vagas remotas que aceitam quem mora no Brasil. */
const HOME = "BR";

const DEGREE =
  /\b(bachelor|bachelors|bsc|b sc|master s degree|masters degree|msc|phd|(university|college|undergraduate|technical|relevant|advanced|engineering) degree|degree (in|or|required|preferred|from)|studium|hochschulstudium|hochschulabschluss|universitatsabschluss|bac \+? ?[345]|diplome d ingenieur|ecole d ingenieur|laurea|ensino superior|superior completo|superior em|graduacao|graduado|bacharelado|titulacion universitaria|grado en|licenciatura)\b/;
const EQUIVALENT =
  /\b(or|and or) (an? )?(equivalent|comparable|related|relevant|similar)\b.{0,40}\bexperience|\bor equivalent\b|\bequivalent (practical|professional|work|combination|experience)|\boder (eine |ein )?(vergleichbare?|gleichwertige?)|\bou (experiencia )?equivalente|\bo (experiencia )?equivalente|\b(degree|diploma) (is )?not required|\bno degree\b/;

/** O que o anúncio diz sobre diploma. */
export function educationOf(text: string): "degree" | "equivalent" | "none" {
  const normalized = normalizeText(text);
  if (!DEGREE.test(normalized)) return "none";
  return EQUIVALENT.test(normalized) ? "equivalent" : "degree";
}

/** Vagas de um grupo e quantas têm cada característica. */
class Tally {
  size = 0;
  private readonly counts = new Map<string, number>();
  add(traits: Iterable<string>): void {
    this.size++;
    for (const t of traits) this.counts.set(t, (this.counts.get(t) ?? 0) + 1);
  }
  *[Symbol.iterator](): Generator<[string, number]> {
    yield* this.counts;
  }
}

function traitsOf(v: VacancyForStats): string[] {
  const text = `${v.title}\n${v.tags.join(", ")}\n${v.description ?? ""}`;
  const required = new Set(v.requiredLanguages.map((l) => l.split(":")[0]!));
  return [
    ...technologiesIn(text).map((name) => `tech:${name}`),
    `seniority:${v.seniority ?? "UNKNOWN"}`,
    `mode:${v.workMode ?? "UNKNOWN"}`,
    // Sem descrição não dá para saber o que o anúncio pede.
    ...(v.description ? [`education:${educationOf(text)}`] : []),
    ...(v.language ? [`ad:${v.language}`] : []),
    ...[...required].map((code) => `language:${code}`),
    ...(v.visaSponsorship ? ["visa:yes"] : []),
    ...(v.workMode === "REMOTE" && (v.remoteScope.includes("WORLDWIDE") || expandScope(v.remoteScope).has(HOME)) ? [`remote:${HOME}`] : []),
  ];
}

export async function vacancyObservations(vacancies: Iterable<VacancyForStats> | AsyncIterable<VacancyForStats>, period: string): Promise<Observation[]> {
  const all = new Tally();
  const byOccupation = new Map<string, Tally>();
  const byCountry = new Map<string, Tally>();
  const pairs = new Map<string, number>();
  const companies = new Map<string, number>();
  const tally = (map: Map<string, Tally>, key: string) => map.get(key) ?? map.set(key, new Tally()).get(key)!;
  for await (const v of vacancies) {
    const occupation = occupationFromTitle(v.title)?.slug;
    if (!occupation) continue;
    const traits = traitsOf(v);
    all.add(traits);
    tally(byOccupation, occupation).add(traits);
    for (const code of new Set(v.countryCodes)) {
      if (!marketCountry(code)) continue;
      tally(byCountry, code).add(traits);
      pairs.set(`${code}|${occupation}`, (pairs.get(`${code}|${occupation}`) ?? 0) + 1);
    }
    if (v.company) companies.set(v.company.trim(), (companies.get(v.company.trim()) ?? 0) + 1);
  }

  const out: Observation[] = [];
  const count = (country: string, occupation: string | undefined, value: number) => out.push({ indicator: "farol.open", country, occupation, period, value });
  const shares = (country: string, occupation: string | undefined, group: Tally, topTechnologies: number) => {
    if (group.size < MIN_SAMPLE) return;
    const ranked = [...group].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    let technologies = 0;
    for (const [segment, n] of ranked) {
      if (segment.startsWith("tech:") && ++technologies > topTechnologies) continue;
      out.push({ indicator: "farol.share", country, occupation, segment, period, value: Math.round((n / group.size) * 1000) / 10, sample: group.size });
    }
  };
  count(WORLD, undefined, all.size);
  shares(WORLD, undefined, all, TOP_TECHNOLOGIES);
  for (const [slug, group] of byOccupation) {
    count(WORLD, slug, group.size);
    shares(WORLD, slug, group, TOP_BY_OCCUPATION);
  }
  for (const [code, group] of byCountry) {
    count(code, undefined, group.size);
    shares(code, undefined, group, TOP_BY_OCCUPATION);
  }
  for (const [key, n] of pairs) count(key.split("|")[0]!, key.split("|")[1], n);
  for (const [name, n] of [...companies].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP_COMPANIES))
    out.push({ indicator: "farol.company", country: WORLD, segment: name.slice(0, 120), period, value: n, sample: all.size });
  return out;
}
