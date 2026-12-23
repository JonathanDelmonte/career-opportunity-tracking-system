import { dataset, isDataset, type DatasetKey } from "./datasets";
import { formatNumber } from "./format";
import { periodLabel, periodYear } from "./periods";
import { trustOf, trustRank, weakest, type Trust, type TrustLevel } from "./reliability";
import type { Fact } from "./types";

/** De onde vêm os números de um quadro: uma linha por fonte, com o período, a amostra e a confiança. */

export interface SourceRef {
  dataset: DatasetKey;
  provider: string;
  /** "2025", "2018 a 2025", "3º tri. de 2026". */
  period: string;
  /** "453 respostas", "de 30 a 4.114 respostas", "389 vagas lidas". Null quando a fonte não informa. */
  sample: string | null;
  /** A do número mais fraco. */
  trust: Trust;
  /** A do mais forte: num quadro de muitos países, a amostra de cada um muda a confiança. */
  best: TrustLevel;
}

function periodRange(facts: readonly Fact[]): string {
  const periods = [...new Set(facts.map((f) => f.period))].sort();
  const [first, last] = [periods[0]!, periods.at(-1)!];
  if (first === last) return periodLabel(first);
  const [from, to] = [periodYear(first), periodYear(last)];
  return from === to ? `até ${periodLabel(last)}` : `${from} a ${to}`;
}

function sampleRange(facts: readonly Fact[], own: boolean): string | null {
  const samples = facts.flatMap((f) => (f.sample === null ? [] : [f.sample]));
  if (!samples.length) return null;
  const [min, max] = [Math.min(...samples), Math.max(...samples)];
  return `${min === max ? "" : `de ${formatNumber(min)} a `}${formatNumber(max)} ${own ? "vagas lidas" : "respostas"}`;
}

export function sourceRefs(facts: readonly Fact[], now: Date): SourceRef[] {
  const groups = new Map<DatasetKey, Fact[]>();
  for (const f of facts) if (isDataset(f.dataset)) groups.set(f.dataset, [...(groups.get(f.dataset) ?? []), f]);
  return [...groups].map(([key, group]) => {
    // Numa série, a idade que conta é a do número mais novo de cada lugar.
    const trusts = newest(group).map((f) => trustOf(f, now));
    return {
      dataset: key,
      provider: dataset(key).provider,
      period: periodRange(group),
      sample: sampleRange(group, dataset(key).kind === "own"),
      trust: weakest(trusts)!,
      best: trusts.reduce<TrustLevel>((best, t) => (trustRank(t.level) > trustRank(best) ? t.level : best), "low"),
    };
  });
}

export interface TrustGroup {
  worst: TrustLevel;
  best: TrustLevel;
  providers: string[];
  reasons: string[];
}

/** Quanto confiar em cada fonte de um quadro, da mais firme à mais fraca. Uma fonte com países fortes e fracos mostra os dois extremos. */
export function trustGroups(refs: readonly SourceRef[]): TrustGroup[] {
  const byProvider = new Map<string, Omit<TrustGroup, "providers">>();
  for (const r of refs) {
    const seen = byProvider.get(r.provider);
    const weaker = !seen || trustRank(r.trust.level) < trustRank(seen.worst);
    byProvider.set(r.provider, {
      worst: weaker ? r.trust.level : seen.worst,
      best: !seen || trustRank(r.best) > trustRank(seen.best) ? r.best : seen.best,
      reasons: weaker ? r.trust.reasons : seen.reasons,
    });
  }
  const groups = new Map<string, TrustGroup>();
  for (const [provider, { worst, best, reasons }] of byProvider) {
    const group = groups.get(`${worst}|${best}`) ?? { worst, best, providers: [], reasons: [] };
    group.providers.push(provider);
    group.reasons = [...new Set([...group.reasons, ...reasons])];
    groups.set(`${worst}|${best}`, group);
  }
  return [...groups.values()].sort((a, b) => trustRank(b.worst) - trustRank(a.worst) || trustRank(b.best) - trustRank(a.best));
}

const newest = (facts: readonly Fact[]): Fact[] => {
  const latest = new Map<string, Fact>();
  for (const f of facts) {
    const key = `${f.indicator}|${f.country}|${f.occupation}|${f.segment}`;
    if (!latest.has(key) || latest.get(key)!.period < f.period) latest.set(key, f);
  }
  return [...latest.values()];
};

/** "OIT (ILOSTAT), 2025". */
export const sourceText = (s: SourceRef): string => [s.provider, s.period, s.sample].filter(Boolean).join(", ");

/** Duas séries da mesma casa e do mesmo período viram uma citação só. */
export const citations = (refs: readonly SourceRef[]): SourceRef[] => refs.filter((r, i) => refs.findIndex((o) => sourceText(o) === sourceText(r)) === i);
