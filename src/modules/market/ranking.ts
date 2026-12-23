import { z } from "zod";
import type { LanguageLevel } from "@/generated/prisma/client";
import { countryName } from "@/lib/countries";
import { languageName } from "@/lib/languages";
import { workRightIn, type WorkRightsSummary } from "@/modules/eligibility/work-rights";
import { MARKET_COUNTRIES, type MarketCountry } from "./countries";
import { countOf, formatChange, formatFact, formatMoney, formatNumber, formatPercent } from "./format";
import { buyingPower, priceLevel, sameBuyingPower, type BuyingPower, type Prices } from "./money";
import { trustOf, weakest, type Trust } from "./reliability";
import { BRAZIL_TAX, brazilTaxRate, type TaxPoint } from "./tax";
import type { Fact } from "./types";

/**
 * Ranking de países para um perfil. Cada parte da nota vai de 0 a 100 e mostra de onde veio. Nas partes
 * econômicas a nota é a posição entre os países com dado; em idioma e direito de trabalho, é a situação da
 * pessoa. O que falta nunca vira zero: sai da conta, e o país só recebe nota se sobrar dado suficiente.
 */

export const COMPONENTS = {
  pay: { label: "Salário que sobra", question: "Quanto o salário compra, depois do imposto", weight: 3 },
  demand: { label: "Demanda", question: "Tamanho e crescimento do emprego em tecnologia", weight: 2 },
  competition: { label: "Concorrência", question: "Quanta gente procura trabalho no país", weight: 1 },
  language: { label: "Idioma", question: "O seu nível no idioma de trabalho", weight: 3 },
  rights: { label: "Direito de trabalho", question: "Se você pode trabalhar lá sem depender de visto", weight: 3 },
} as const;

export type ComponentKey = keyof typeof COMPONENTS;
export const COMPONENT_KEYS = Object.keys(COMPONENTS) as ComponentKey[];

export type Weights = Record<ComponentKey, number>;
export const MAX_WEIGHT = 5;
export const DEFAULT_WEIGHTS = Object.fromEntries(COMPONENT_KEYS.map((k) => [k, COMPONENTS[k].weight])) as Weights;

const weight = z.coerce.number().int().min(0).max(MAX_WEIGHT);
export const weightsSchema = z
  .object({ pay: weight, demand: weight, competition: weight, language: weight, rights: weight })
  .refine((w) => COMPONENT_KEYS.some((k) => w[k] > 0), "Pelo menos um item precisa ter peso.");

/** Pesos gravados; os padrões quando não há ou quando o formato mudou. */
export const readWeights = (raw: unknown): Weights => weightsSchema.safeParse(raw).data ?? DEFAULT_WEIGHTS;

export interface CountryFacts {
  country: MarketCountry;
  /** Mediana da remuneração anual declarada, em dólar. */
  pay: Fact | null;
  ppp: Fact | null;
  fx: Fact | null;
  taxRates: Fact[];
  taxWages: Fact[];
  techEmployed: Fact | null;
  employed: Fact | null;
  /** Começo e fim do período em que o crescimento é medido. */
  growth: { from: Fact; to: Fact } | null;
  /** Geral ou de 15 a 24 anos, conforme a idade da pessoa. */
  unemployment: Fact | null;
  /** Parte das vagas de tecnologia do país escritas em inglês, na amostra do Farol. */
  englishAds: Fact | null;
}

export interface RankingProfile {
  languages: readonly { language: string; level: LanguageLevel }[];
  /** Null quando o perfil não tem nacionalidade registrada. */
  rights: WorkRightsSummary | null;
  residence: string | null;
}

export interface Component {
  key: ComponentKey;
  /** 0 a 100; null quando falta dado. */
  score: number | null;
  /** O principal, em poucas palavras. */
  headline: string;
  /** O mesmo, para caber embaixo da barra. */
  short: string;
  /** Como a nota foi feita, uma frase por linha. */
  details: string[];
  facts: Fact[];
  trust: Trust | null;
}

export interface RankedCountry {
  code: string;
  name: string;
  /** 1 é o primeiro; null para os países sem dado suficiente. */
  position: number | null;
  score: number | null;
  components: Component[];
  /** O que ficou de fora por falta de dado. */
  missing: string[];
  /** Confiança nos números de salário e demanda: vale a do mais fraco. */
  trust: Trust | null;
  home: boolean;
}

/** Parte do peso que precisa ter dado para o país receber nota. */
export const MIN_COVERAGE = 0.6;
/** Sem estes, a comparação econômica não existe. */
const ESSENTIAL: readonly ComponentKey[] = ["pay", "demand"];

export const LANGUAGE_POINTS: Record<LanguageLevel, number> = { NATIVE: 100, C2: 100, C1: 100, B2: 80, B1: 45, A2: 15, A1: 5 };
const LEVEL_NAMES: Record<LanguageLevel, string> = { NATIVE: "nativo", C2: "C2", C1: "C1", B2: "B2", B1: "B1", A2: "A2", A1: "A1" };
/** Sem direito de trabalho, a vaga depende de uma empresa que patrocine o visto, o que poucas oferecem. */
export const RIGHT_POINTS = { FULL: 100, CONDITIONAL: 70, NONE: 10 } as const;

/** Posição de um valor entre os outros, de 0 (o menor) a 100 (o maior). Empates dividem o lugar. */
export function percentile(value: number, all: readonly number[]): number {
  if (all.length < 2) return 50;
  const below = all.filter((v) => v < value).length;
  const same = all.filter((v) => v === value).length - 1;
  return ((below + same / 2) / (all.length - 1)) * 100;
}

const position = (score: number, total: number, better = "maior") => {
  const share = Math.round(score);
  if (share >= 100) return `O ${better} entre ${total} países.`;
  if (share <= 0) return `O ${better === "maior" ? "menor" : "pior"} entre ${total} países.`;
  return `Melhor que ${share}% dos ${total} países comparados.`;
};

export const taxPoints = (rates: readonly Fact[], wages: readonly Fact[]): TaxPoint[] =>
  rates.flatMap((rate) => {
    const wage = wages.find((w) => w.segment === rate.segment);
    return wage ? [{ gross: wage.value, rate: rate.value }] : [];
  });

export const pricesOf = (c: Pick<CountryFacts, "ppp" | "fx">): Prices | null => (c.ppp && c.fx ? { ppp: c.ppp, fx: c.fx } : null);

/** Quanto sobra e o que compra o salário declarado na pesquisa. */
export function payOf(c: CountryFacts, salary = c.pay): BuyingPower | null {
  const prices = pricesOf(c);
  if (!salary || !prices) return null;
  if (c.country.code === "BR") return buyingPower(salary.value, prices, { rateAt: brazilTaxRate });
  return buyingPower(salary.value, prices, { points: taxPoints(c.taxRates, c.taxWages) });
}

function payMissing(c: CountryFacts): string {
  if (!c.pay) return "Poucas respostas do país na pesquisa de salários.";
  if (!pricesOf(c)) return "Sem dado de preços do país.";
  return "Sem dado oficial de imposto sobre o salário.";
}

const growthOf = (g: { from: Fact; to: Fact }) => (g.to.value / g.from.value - 1) * 100;
const techShare = (c: CountryFacts) => (c.techEmployed && c.employed ? (c.techEmployed.value / c.employed.value) * 100 : null);

interface Peers {
  pay: number[];
  share: number[];
  growth: number[];
  unemployment: number[];
  /** Parte das vagas em inglês nos países que não falam inglês, para onde a amostra é pequena. */
  englishElsewhere: { share: number; sample: number } | null;
}

function payComponent(c: CountryFacts, peers: Peers, brazil: Prices | null, trust: (f: Fact) => Trust): Omit<Component, "key"> {
  const pay = payOf(c);
  if (!pay || !c.pay) return { score: null, headline: "Sem dado", short: "Sem dado", details: [payMissing(c)], facts: [], trust: null };
  const prices = pricesOf(c)!;
  const facts = [c.pay, prices.ppp, prices.fx, ...c.taxRates];
  const level = priceLevel(prices);
  const inBrazil = brazil && c.country.code !== "BR" ? sameBuyingPower(pay.net / 12, prices, brazil) : null;
  const score = percentile(pay.netReal, peers.pay);
  return {
    score,
    headline: inBrazil ? `Compra como ${formatMoney(inBrazil, "BRL")} por mês no Brasil` : `${formatMoney(pay.net / 12, c.country.currency)} líquidos por mês`,
    short: inBrazil ? formatMoney(inBrazil, "BRL") : formatMoney(pay.net / 12, c.country.currency),
    details: [
      position(score, peers.pay.length),
      `Mediana declarada de ${formatFact(c.pay)}, em ${formatNumber(c.pay.sample ?? 0)} respostas de tecnologia.`,
      c.country.code === "BR"
        ? `Imposto de ${formatPercent(pay.taxRate)}, pelas tabelas do INSS e do Imposto de Renda de ${BRAZIL_TAX.year}, para quem tem carteira assinada.`
        : `Imposto e contribuição de ${formatPercent(pay.taxRate)}, para uma pessoa solteira.${pay.taxOutside ? " O salário passa da faixa que a fonte calcula, então a alíquota é uma projeção." : ""}`,
      Math.abs(level - 100) < 1 ? "Preços no nível dos Estados Unidos." : `Preços ${formatNumber(Math.abs(level - 100))}% ${level > 100 ? "mais altos" : "mais baixos"} que os dos Estados Unidos.`,
      ...(inBrazil ? [`Sobram ${formatMoney(pay.net / 12, c.country.currency)} por mês.`] : []),
    ],
    facts,
    trust: weakest([c.pay, prices.ppp].map(trust)),
  };
}

function demandComponent(c: CountryFacts, peers: Peers, trust: (f: Fact) => Trust): Omit<Component, "key"> {
  const share = techShare(c);
  if (share === null) return { score: null, headline: "Sem dado", short: "Sem dado", details: ["O país não informa o emprego em tecnologia no formato internacional."], facts: [], trust: null };
  const growth = c.growth ? growthOf(c.growth) : null;
  const size = percentile(share, peers.share);
  const pace = growth === null ? null : percentile(growth, peers.growth);
  const facts = [c.techEmployed!, c.employed!, ...(c.growth ? [c.growth.from, c.growth.to] : [])];
  return {
    score: pace === null ? size : (size + pace) / 2,
    headline: `${formatPercent(share)} dos empregos${growth === null ? "" : `, ${formatChange(growth, 0)} em 3 anos`}`,
    short: `${formatPercent(share)}${growth === null ? "" : `, ${formatChange(growth, 0)}`}`,
    details: [
      `${countOf(c.techEmployed!.value, "profissionais")} de tecnologia em ${c.techEmployed!.period}: ${formatPercent(share)} das pessoas que trabalham. ${position(size, peers.share.length)}`,
      growth === null
        ? "Sem uma série comparável para medir o crescimento. Vale só o tamanho."
        : `De ${c.growth!.from.period} a ${c.growth!.to.period}, o número mudou ${formatChange(growth)}. ${position(pace!, peers.growth.length)}`,
    ],
    facts,
    // O começo da série é antigo de propósito: não conta contra o número de hoje.
    trust: weakest([c.techEmployed!, c.employed!, ...(c.growth ? [c.growth.to] : [])].map(trust)),
  };
}

function competitionComponent(c: CountryFacts, peers: Peers, trust: (f: Fact) => Trust): Omit<Component, "key"> {
  if (!c.unemployment) return { score: null, headline: "Sem dado", short: "Sem dado", details: ["Sem taxa de desemprego recente."], facts: [], trust: null };
  const score = 100 - percentile(c.unemployment.value, peers.unemployment);
  return {
    score,
    headline: `Desemprego de ${formatPercent(c.unemployment.value)}${c.unemployment.indicator === "labour.unemployment_youth" ? " entre jovens" : ""}`,
    short: `Desemprego ${formatPercent(c.unemployment.value, c.unemployment.value < 10 ? 1 : 0)}`,
    details: [
      position(score, peers.unemployment.length, "melhor"),
      ...(c.unemployment.indicator === "labour.unemployment_youth" ? ["Conta quem tem de 15 a 24 anos, a sua faixa de idade."] : []),
      "Vale para todas as profissões: nenhuma fonte separa quem procura vaga em tecnologia em todos os países.",
    ],
    facts: [c.unemployment],
    trust: trust(c.unemployment),
  };
}

function languageComponent(c: CountryFacts, profile: RankingProfile, peers: Peers, trust: (f: Fact) => Trust): Omit<Component, "key"> {
  if (!profile.languages.length) return { score: null, headline: "Falta no perfil", short: "Falta no perfil", details: ["Registre os idiomas no perfil para esta parte entrar na nota."], facts: [], trust: null };
  const levels = new Map(profile.languages.map((l) => [l.language, l.level]));
  const known = c.country.languages.flatMap((code) => (levels.has(code) ? [{ code, level: levels.get(code)! }] : [])).sort((a, b) => LANGUAGE_POINTS[b.level] - LANGUAGE_POINTS[a.level])[0];
  const local = known ? LANGUAGE_POINTS[known.level] : 0;
  const names = c.country.languages.map((l) => languageName(l).toLowerCase());
  const listed = (last: string) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} ${last} ${names.at(-1)}` : names[0]);
  const spoken = `Idioma de trabalho: ${listed("e")}.`;
  const details = [
    spoken,
    known ? `No seu perfil, ${languageName(known.code).toLowerCase()} ${LEVEL_NAMES[known.level]}.` : names.length > 1 ? "Nenhum deles está no seu perfil." : "Ele não está no seu perfil.",
  ];
  const headline = known ? `${languageName(known.code)} ${LEVEL_NAMES[known.level]}` : `Sem ${listed("ou")}`;
  const plain = { score: local, headline, short: known || names.length === 1 ? headline : `Sem os ${names.length} idiomas`, details, facts: [], trust: null };

  const english = levels.get("en");
  if (!english || c.country.languages.includes("en")) return plain;
  const ads = c.englishAds ? { share: c.englishAds.value, sample: c.englishAds.sample ?? 0 } : peers.englishElsewhere;
  if (!ads) {
    if (!known) details.push("O Farol ainda não leu vagas suficientes para saber quantas aceitam inglês. Só o idioma local conta.");
    return plain;
  }
  const throughEnglish = (LANGUAGE_POINTS[english] * ads.share) / 100;
  if (throughEnglish <= local) return plain;
  return {
    score: throughEnglish,
    headline: "Só pelo inglês",
    short: "Só pelo inglês",
    details: [
      ...details,
      c.englishAds
        ? `Das ${formatNumber(ads.sample)} vagas de tecnologia do país que o Farol leu, ${formatPercent(ads.share, 0)} são em inglês.`
        : `O Farol leu poucas vagas de lá. Nos outros países que não falam inglês, ${formatPercent(ads.share, 0)} das ${formatNumber(ads.sample)} vagas eram em inglês.`,
      `É essa parte das vagas que o seu inglês ${LEVEL_NAMES[english]} alcança.`,
    ],
    facts: c.englishAds ? [c.englishAds] : [],
    trust: c.englishAds ? trust(c.englishAds) : { level: "low", reasons: ["média de outros países, na amostra do Farol"] },
  };
}

function rightsComponent(c: CountryFacts, profile: RankingProfile): Omit<Component, "key"> {
  if (!profile.rights) return { score: null, headline: "Falta no perfil", short: "Falta no perfil", details: ["Registre a nacionalidade no perfil para esta parte entrar na nota."], facts: [], trust: null };
  const right = workRightIn(profile.rights, c.country.code);
  if (right && right.status !== "EXPIRED") {
    const [headline, short] =
      right.status === "FULL" ? ["Pode trabalhar", "Pode trabalhar"] : right.basis === "MERCOSUR_RESIDENCE" ? ["Pode pedir residência", "Pelo Mercosul"] : ["Autorização com restrições", "Com restrições"];
    return { score: RIGHT_POINTS[right.status], headline, short, details: [right.explanation], facts: [], trust: null };
  }
  const note = profile.rights.notCovered.find((n) => n.countryCode === c.country.code)?.note;
  return { score: RIGHT_POINTS.NONE, headline: "Precisa de visto", short: "Precisa de visto", details: [note ?? "Você depende de visto de trabalho, em geral com uma empresa que faça o pedido."], facts: [], trust: null };
}

export function rankCountries(all: readonly CountryFacts[], profile: RankingProfile, weights: Weights, now: Date): RankedCountry[] {
  const trust = (f: Fact) => trustOf(f, now);
  const some = <T>(values: (T | null)[]) => values.filter((v): v is T => v !== null);
  const elsewhere = all.filter((c) => c.englishAds && !c.country.languages.includes("en")).map((c) => ({ share: c.englishAds!.value, sample: c.englishAds!.sample ?? 0 }));
  const sample = elsewhere.reduce((n, e) => n + e.sample, 0);
  const peers: Peers = {
    pay: some(all.map((c) => payOf(c)?.netReal ?? null)),
    share: some(all.map(techShare)),
    growth: some(all.map((c) => (c.growth && techShare(c) !== null ? growthOf(c.growth) : null))),
    unemployment: some(all.map((c) => c.unemployment?.value ?? null)),
    englishElsewhere: sample ? { share: elsewhere.reduce((n, e) => n + e.share * e.sample, 0) / sample, sample } : null,
  };
  const brazil = all.find((c) => c.country.code === "BR");
  const home = brazil ? pricesOf(brazil) : null;
  const total = COMPONENT_KEYS.reduce((n, k) => n + weights[k], 0);

  const rows = all.map((c): Omit<RankedCountry, "position"> => {
    const parts: Record<ComponentKey, Omit<Component, "key">> = {
      pay: payComponent(c, peers, home, trust),
      demand: demandComponent(c, peers, trust),
      competition: competitionComponent(c, peers, trust),
      language: languageComponent(c, profile, peers, trust),
      rights: rightsComponent(c, profile),
    };
    const components = COMPONENT_KEYS.map((key) => ({ key, ...parts[key] }));
    const counted = components.filter((p) => p.score !== null && weights[p.key] > 0);
    const covered = counted.reduce((n, p) => n + weights[p.key], 0);
    const lacksEssential = ESSENTIAL.some((k) => weights[k] > 0 && parts[k].score === null);
    const enough = total > 0 && covered / total >= MIN_COVERAGE && !lacksEssential;
    return {
      code: c.country.code,
      name: countryName(c.country.code),
      score: enough ? Math.round(counted.reduce((n, p) => n + p.score! * weights[p.key], 0) / covered) : null,
      components,
      missing: components.filter((p) => p.score === null && weights[p.key] > 0).map((p) => `${COMPONENTS[p.key].label}: ${p.details[0]!.replace(/^./, (l) => l.toLowerCase()).replace(/\.$/, "")}`),
      trust: enough ? weakest(some(ESSENTIAL.map((k) => parts[k].trust))) : null,
      home: profile.residence === c.country.code,
    };
  });
  const scored = rows.filter((r) => r.score !== null).sort((a, b) => b.score! - a.score! || a.name.localeCompare(b.name, "pt-BR"));
  const unscored = rows.filter((r) => r.score === null).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  // Empate de nota, mesma posição.
  let last = 0;
  return [...scored.map((r, i) => ({ ...r, position: i && scored[i - 1]!.score === r.score ? last : (last = i + 1) })), ...unscored.map((r) => ({ ...r, position: null }))];
}

/** Países do ranking, na ordem do catálogo. */
export const RANKED_CODES = MARKET_COUNTRIES.map((c) => c.code);
