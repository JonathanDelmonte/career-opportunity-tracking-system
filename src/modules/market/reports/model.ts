import { toCsv } from "@/lib/csv";
import { dataset } from "../datasets";
import { TRUST_LABELS, type Trust, type TrustLevel } from "../reliability";
import type { SourceRef } from "../sources";
import type { ReadyRow, ReadyTable } from "../tables";

/**
 * Relatório de mercado: textos, números e fontes como estavam no dia. Não muda quando as fontes mudam, e a
 * mesma estrutura vira tela, PDF, planilha e o material que a IA pode citar.
 */

export const REPORT_VERSION = 1;

export interface ReportBlock {
  key: string;
  title: string;
  description?: string;
  table: Pick<ReadyTable, "columns" | "sections">;
  /** Fonte e confiança de todas as linhas, quando é a mesma. Nas linhas, fica vazio. */
  providers?: string[];
  trust?: Trust | null;
  /** Depende do perfil (nota, idioma, direito de trabalho). Nunca vai para a IA. */
  personal?: boolean;
}

export interface ReportSource extends SourceRef {
  label: string;
  attribution: string;
  license: string;
  licenseUrl: string;
  url: string;
}

export interface ReportChart {
  title: string;
  description: string;
  bars: { label: string; code?: string; value: number; text: string }[];
}

export interface ReportData {
  version: typeof REPORT_VERSION;
  /** Frases montadas pelo Farol a partir dos quadros. */
  highlights: { text: string; personal?: boolean }[];
  /** Uma medida comparada em barras, com os mesmos números dos quadros. */
  chart: ReportChart | null;
  blocks: ReportBlock[];
  sources: ReportSource[];
}

/** Null se o relatório foi salvo em um formato que esta versão não lê. */
export function readReport(value: unknown): ReportData | null {
  const data = value as ReportData | null;
  return data?.version === REPORT_VERSION ? data : null;
}

export const reportSource = (ref: SourceRef): ReportSource => {
  const { label, attribution, license, licenseUrl, url } = dataset(ref.dataset);
  return { ...ref, label, attribution, license, licenseUrl, url };
};

/** Num arquivo, o endereço da página de fontes do próprio Farol precisa do domínio. */
export function withFullLinks(data: ReportData, appUrl: string): ReportData {
  const full = (url: string) => (url.startsWith("/") ? new URL(url, appUrl).toString() : url);
  return { ...data, sources: data.sources.map((s) => ({ ...s, url: full(s.url), licenseUrl: full(s.licenseUrl) })) };
}

/** "Banco Mundial, OCDE · confiança média": de onde veio uma linha ou um quadro. */
export const sourceOf = (r: Partial<Pick<ReadyRow, "providers" | "trust">>): string =>
  [r.providers?.join(", "), r.trust ? TRUST_LABELS[r.trust.level].toLowerCase() : ""].filter(Boolean).join(" · ");

export const trustRange = (s: { trust: { level: TrustLevel }; best: TrustLevel }): string => {
  const [low, high] = [TRUST_LABELS[s.trust.level], TRUST_LABELS[s.best]];
  return low === high ? low : `${low} a ${high.replace(/^Confiança /, "")}`;
};

// ───────────────────────────── Planilha ─────────────────────────────

const rounded = (v: number) => Math.round(v * 100) / 100;

/** Uma linha por número, para filtrar e somar: o texto como na tela e, quando há um só número, ele puro. */
export function reportCsv(data: ReportData): string {
  const rows = data.blocks.flatMap((b) =>
    b.table.sections.flatMap((s) =>
      s.rows.flatMap((r) =>
        r.cells.flatMap((c, i) => {
          if (!c) return [];
          const { providers = [], trust } = r.providers.length ? r : b;
          return [[b.table.sections.length > 1 ? s.title : b.title, r.label, b.table.columns[i]!.name, c.text, c.value === undefined ? null : rounded(c.value), c.detail, providers.join(", "), trust ? TRUST_LABELS[trust.level] : "", c.link?.href]];
        }),
      ),
    ),
  );
  const sources = data.sources.map((s) => ["Fontes", s.provider, s.label, [s.period, s.sample].filter(Boolean).join(", "), null, `${s.attribution}. Licença: ${s.license}`, s.provider, trustRange(s), s.url]);
  return toCsv(["Quadro", "Item", "Coluna", "Valor", "Número", "Detalhe", "Fonte", "Confiança", "Endereço"], [...rows, ...sources]);
}

// ───────────────────────────── Material para a IA ─────────────────────────────

function blockText({ title, trust, table: { columns, sections } }: ReportBlock): string {
  const rows = sections.flatMap((s) => [
    ...(sections.length > 1 ? [`# ${s.title}`] : []),
    ...s.rows.map((r) => {
      const cells = r.cells.flatMap((c, i) => (c ? [`${columns.length > 1 ? `${columns[i]!.name}: ` : ""}${c.text}${c.detail ? ` (${c.detail})` : ""}`] : []));
      return `${r.label}${r.trust ? ` [${TRUST_LABELS[r.trust.level].toLowerCase()}]` : ""} | ${cells.join(" | ")}`;
    }),
  ]);
  return [`## ${title}${trust ? ` [${TRUST_LABELS[trust.level].toLowerCase()}]` : ""}`, ...rows].join("\n");
}

/** Só os quadros que não falam do perfil, em texto corrido, com a confiança de cada linha. O que passar de `max` fica de fora inteiro. */
export function reportText(title: string, data: ReportData, max = Infinity): string {
  let text = `RELATÓRIO: ${title}`;
  for (const block of data.blocks.filter((b) => !b.personal).map(blockText)) if (text.length + block.length + 2 <= max) text += `\n\n${block}`;
  return text;
}
