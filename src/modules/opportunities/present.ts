import { countryName } from "@/lib/countries";
import { formatRelative } from "@/lib/dates";
import { languageName } from "@/lib/languages";
import { CONTRACT_TYPE_LABELS, WORK_MODE_LABELS } from "@/modules/profiles/labels";
import { SENIORITY_LABELS, type Seniority } from "@/modules/sources/classify";
import { isRegion, REGION_LABELS } from "@/modules/sources/location";
import { schoolingLabel } from "@/modules/sources/schooling";
import { SOURCE_INFO } from "@/modules/sources/registry";
import type { SourceKey } from "@/modules/sources/types";

/** Textos de exibição das vagas e das execuções (telas de Oportunidades e Operações). */

export * from "./labels";

export const RESTRICTION_LABELS: Record<string, string> = {
  ADULT_ONLY: "Exige 18 anos ou mais",
  NIGHT: "Trabalho noturno",
  HAZARD: "Atividade insalubre ou perigosa",
  DRIVING: "Exige carteira de motorista",
};

const CURRENCY_SYMBOL: Record<string, string> = { BRL: "R$", EUR: "€", USD: "US$", GBP: "£", CHF: "CHF", CAD: "CA$", AUD: "A$" };
const PERIOD_SHORT = { HOUR: "/hora", MONTH: "/mês", YEAR: "/ano" } as const;

function money(value: number, currency: string | null): string {
  const n = value.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  if (!currency) return n;
  return `${CURRENCY_SYMBOL[currency] ?? currency} ${n}`;
}

export function formatSalary(p: { salaryMin: number | null; salaryMax: number | null; salaryCurrency: string | null; salaryPeriod: keyof typeof PERIOD_SHORT | null; salaryText?: string | null }): string | null {
  const { salaryMin: min, salaryMax: max, salaryCurrency: cur, salaryPeriod: period } = p;
  // Os centavos só pesam no valor por hora, e o número guardado é inteiro: aí vale o texto da vaga.
  if ((min === null && max === null) || (period === "HOUR" && /\d[.,]\d{1,2}(?!\d)/.test(p.salaryText ?? ""))) return p.salaryText ?? null;
  const range = min !== null && max !== null && min !== max ? `${money(min, cur)} – ${money(max, null)}` : money((min ?? max)!, cur);
  return `${range}${period ? PERIOD_SHORT[period] : ""}`;
}

/** "Brasil, Portugal" ou "União Europeia" para o escopo de uma vaga remota. */
export function scopeLabel(scope: readonly string[]): string {
  if (!scope.length) return "não informado";
  return scope.map((c) => (isRegion(c) ? REGION_LABELS[c] : countryName(c))).join(", ");
}

export function workModeLabel(mode: string | null): string | null {
  return mode ? (WORK_MODE_LABELS[mode as keyof typeof WORK_MODE_LABELS] ?? null) : null;
}

export function contractLabel(type: string | null): string | null {
  return type ? (CONTRACT_TYPE_LABELS[type as keyof typeof CONTRACT_TYPE_LABELS] ?? null) : null;
}

export function seniorityLabel(level: string | null): string | null {
  return level ? (SENIORITY_LABELS[level as Seniority] ?? null) : null;
}
/** Estágio, aprendiz e trainee são contrato e nível ao mesmo tempo: o nível não se repete. */
export function contractAndLevel(o: { contractType: string | null; employmentText: string | null; category: string | null; seniority: string | null }): { contract: string | null; level: string | null; repeated: boolean } {
  // "(exterior)" explica a opção nos formulários; na vaga, o lugar já está escrito.
  const contract = contractLabel(o.contractType)?.replace(" (exterior)", "") ?? (o.category === "SCHOLARSHIP" ? o.employmentText : null);
  const level = seniorityLabel(o.seniority);
  const repeated = Boolean(level && contract?.includes(level));
  return { contract, level: repeated ? null : level, repeated };
}

/** "en:FLUENT" → "Inglês fluente". */
export function requiredLanguageLabel(code: string): string {
  const [lang, demand] = code.split(":");
  const name = languageName(lang ?? "");
  return demand === "NATIVE" ? `${name} nativo` : `${name} fluente`;
}

/** "Ensino superior em andamento". */
export const schoolingText = (codes: readonly string[]): string => schoolingLabel(codes).replace(/^./, (c) => c.toUpperCase());

/** "há 3 dias". Onde o dia já virou, o anúncio pode trazer uma data à frente do relógio daqui: vale como agora. */
export const publishedAgo = (postedAt: Date, now: Date): string => formatRelative(postedAt < now ? postedAt : now, now);

/** Onde fica a vaga, em poucas palavras. */
export function placeLabel(p: { locationText: string | null; countryCodes: string[]; workMode: string | null; remoteScope: string[] }): string {
  if (p.workMode === "REMOTE") {
    if (p.remoteScope.includes("WORLDWIDE")) return "Remoto · qualquer país";
    // Sem países no anúncio: não dá para dizer que vale para qualquer lugar.
    if (!p.remoteScope.length) return "Remoto · países não informados";
    return `Remoto · ${scopeLabel(p.remoteScope)}`;
  }
  if (p.locationText) return p.locationText;
  if (p.countryCodes.length) return p.countryCodes.map((c) => countryName(c)).join(", ");
  return "Local não informado";
}

export function sourceName(key: string): string {
  return (SOURCE_INFO as Record<string, { label: string }>)[key]?.label ?? key;
}

/** Atribuição exigida pelos termos de cada fonte (texto e destino do link). */
export function attributionFor(p: { source: string; url: string; sourceUrl: string | null }): { text: string; href: string | null; site: string | null } {
  const info = (SOURCE_INFO as Record<string, (typeof SOURCE_INFO)[SourceKey]>)[p.source];
  if (!info) return { text: p.source, href: p.url, site: null };
  if (info.kind === "private") {
    // Canais privados (alertas por e-mail, links registrados): o site de origem vem do endereço da vaga.
    let host: string | null = null;
    try {
      host = new URL(p.url).hostname.replace(/^www\./, "");
    } catch {
      host = null;
    }
    return { text: host ? `${info.attribution} · ${host}` : info.attribution, href: null, site: null };
  }
  // Remotive, Himalayas, Remote OK e Jobicy pedem o link para a página da vaga no próprio site.
  return { text: info.attribution, href: p.sourceUrl ?? p.url, site: info.site || null };
}
