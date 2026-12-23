/** Imposto de renda e contribuição do empregado sobre o salário bruto, para uma pessoa solteira e sem filhos. */

export interface TaxPoint {
  /** Salário bruto anual, em moeda local. */
  gross: number;
  /** Alíquota média sobre esse salário, em %. */
  rate: number;
}

/**
 * Alíquota média para um salário, entre os pontos que a OCDE e o Eurostat publicam (67%, 100% e 167% do
 * salário médio). Acima do último ponto, o que passa dele paga a mesma alíquota do trecho final.
 */
export function taxRateAt(points: readonly TaxPoint[], gross: number): { rate: number; outside: boolean } | null {
  const sorted = [...points].sort((a, b) => a.gross - b.gross);
  const [first, last] = [sorted[0], sorted.at(-1)];
  if (!first || !last || gross <= 0) return null;
  if (gross <= first.gross) return { rate: first.rate, outside: gross < first.gross * 0.9 };
  if (gross > last.gross) {
    const before = sorted.at(-2) ?? last;
    const tax = (p: TaxPoint) => (p.gross * p.rate) / 100;
    const marginal = last === before ? last.rate / 100 : Math.max(0, Math.min(0.75, (tax(last) - tax(before)) / (last.gross - before.gross)));
    return { rate: ((tax(last) + (gross - last.gross) * marginal) / gross) * 100, outside: gross > last.gross * 1.1 };
  }
  const i = sorted.findIndex((p) => p.gross >= gross);
  const [a, b] = [sorted[i - 1]!, sorted[i]!];
  return { rate: a.rate + ((gross - a.gross) / (b.gross - a.gross)) * (b.rate - a.rate), outside: false };
}

// ───────────────────────────── Brasil ─────────────────────────────
// A OCDE não calcula o Brasil: a conta é feita com as tabelas oficiais, de quem tem carteira assinada.

export const BRAZIL_TAX = {
  year: "2026",
  label: "Tabelas do INSS e do Imposto de Renda de 2026",
  provider: "Receita Federal e Previdência Social",
  urls: {
    inss: "https://www.gov.br/inss/pt-br/direitos-e-deveres/inscricao-e-contribuicao/tabela-de-contribuicao-mensal",
    irpf: "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026",
  },
} as const;

/** Faixas do INSS (Portaria Interministerial MPS/MF nº 13, de 9/1/2026): cada alíquota vale só para a sua faixa. */
const INSS: readonly [limit: number, rate: number][] = [
  [1621.0, 0.075],
  [2902.84, 0.09],
  [4354.27, 0.12],
  [8475.55, 0.14],
];
/** Tabela mensal do Imposto de Renda: alíquota e parcela a deduzir. */
const IRPF: readonly [limit: number, rate: number, deduct: number][] = [
  [2428.8, 0, 0],
  [2826.65, 0.075, 182.16],
  [3751.05, 0.15, 394.16],
  [4664.68, 0.225, 675.49],
  [Infinity, 0.275, 908.73],
];
const SIMPLIFIED_DISCOUNT = 607.2;

const cents = (v: number) => Math.round(v * 100) / 100;

export function brazilInss(monthly: number): number {
  let [total, from] = [0, 0];
  for (const [limit, rate] of INSS) {
    if (monthly <= from) break;
    total += (Math.min(monthly, limit) - from) * rate;
    from = limit;
  }
  return cents(total);
}

export function brazilIncomeTax(monthly: number): number {
  const base = monthly - Math.max(brazilInss(monthly), SIMPLIFIED_DISCOUNT);
  const [, rate, deduct] = IRPF.find(([limit]) => base <= limit)!;
  // Lei 15.270/2025: isenção até R$ 5.000 e redução decrescente até R$ 7.350.
  const reduction = monthly <= 5000 ? Infinity : monthly <= 7350 ? 978.62 - 0.133145 * monthly : 0;
  return cents(Math.max(0, base * rate - deduct - reduction));
}

/** Salários por ano, com o 13º: divide a renda anual para achar o salário do mês. */
const SALARIES_PER_YEAR = 13;

export function brazilTaxRate(annualGross: number): number {
  const monthly = annualGross / SALARIES_PER_YEAR;
  return monthly > 0 ? ((brazilInss(monthly) + brazilIncomeTax(monthly)) / monthly) * 100 : 0;
}
