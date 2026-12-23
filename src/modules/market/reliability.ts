import { MARKET_DATASETS, isDataset } from "./datasets";
import { periodEnd } from "./periods";
import { FLAG_LABELS, isFlag, type Fact } from "./types";

/**
 * Quanto dá para confiar em um número, e por quê. A nota parte do tipo de fonte e só desce: pela idade,
 * pelo tamanho da amostra e pelas ressalvas que a própria fonte publica.
 */

export type TrustLevel = "high" | "medium" | "low";

export interface Trust {
  level: TrustLevel;
  /** Motivos, do tipo de fonte às ressalvas. */
  reasons: string[];
}

export const TRUST_LABELS: Record<TrustLevel, string> = { high: "Confiança alta", medium: "Confiança média", low: "Confiança baixa" };

const LEVELS: readonly TrustLevel[] = ["low", "medium", "high"];
export const trustRank = (level: TrustLevel): number => LEVELS.indexOf(level);
const YEAR_MS = 365.25 * 86_400_000;
/** Número mais velho que isso já pode não retratar o mercado de hoje. */
export const OLD_YEARS = 3;
export const TINY_SAMPLE = 50;
export const SMALL_SAMPLE = 100;
/** Nas vagas lidas pelo Farol, a partir daqui o recorte deixa de ser anedota. */
export const FAIR_OWN_SAMPLE = 300;

/** Fontes oficiais cujo número é experimental, projeção ou de um grupo diferente do usado nos outros países. */
const TENTATIVE: Partial<Record<string, string>> = {
  eurostat_ads: "estatística experimental do Eurostat",
  bls: "projeção, não medição",
  statcan_employment: "grupo de profissões um pouco mais amplo que o dos outros países",
};

export function trustOf(fact: Pick<Fact, "dataset" | "indicator" | "period" | "sample" | "flag">, now: Date): Trust {
  const kind = isDataset(fact.dataset) ? MARKET_DATASETS[fact.dataset].kind : "own";
  const reasons: string[] = [];
  let level = 2;
  const lower = (reason: string, to = level - 1) => {
    level = Math.max(0, Math.min(level, to));
    reasons.push(reason);
  };

  if (kind === "official") reasons.push("estatística oficial");
  else if (kind === "survey") lower("pesquisa voluntária, não representa todo o mercado");
  else if (kind === "platform") lower("dados de uma plataforma, não de todo o mercado");
  else lower(`amostra das vagas que o Farol leu`, (fact.sample ?? 0) >= FAIR_OWN_SAMPLE ? 1 : 0);

  // As projeções do BLS são as de emprego; o salário da mesma fonte é medido.
  const tentative = fact.dataset === "bls" && !fact.indicator.startsWith("jobs.") ? undefined : TENTATIVE[fact.dataset];
  if (tentative) lower(tentative);

  const age = (now.getTime() - periodEnd(fact.period).getTime()) / YEAR_MS;
  if (age > OLD_YEARS) lower(`dado de ${fact.period.slice(0, 4)}`);

  if (kind !== "own" && fact.sample !== null) {
    if (fact.sample < TINY_SAMPLE) lower(`só ${fact.sample} respostas`, 0);
    else if (fact.sample < SMALL_SAMPLE) lower(`${fact.sample} respostas`);
  }

  if (isFlag(fact.flag)) {
    if (fact.flag === "unreliable") lower(FLAG_LABELS.unreliable, 0);
    else if (fact.flag === "estimated") lower(FLAG_LABELS.estimated);
    else reasons.push(FLAG_LABELS[fact.flag]);
  }
  return { level: LEVELS[level]!, reasons };
}

/** Confiança de um resultado feito de vários números: vale a do mais fraco. */
export function weakest(trusts: readonly Trust[]): Trust | null {
  return trusts.reduce<Trust | null>((worst, t) => (!worst || trustRank(t.level) < trustRank(worst.level) ? t : worst), null);
}
