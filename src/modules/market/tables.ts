import { dataset } from "./datasets";
import { weakest, type Trust } from "./reliability";
import { citations, sourceRefs, type SourceRef } from "./sources";
import type { Fact } from "./types";

/**
 * Quadros de números. Enquanto é calculado, cada célula anda com os dados de origem; pronto, o quadro
 * guarda só textos e fontes, e serve igual para a tela, o PDF, a planilha e o relatório salvo.
 */

export interface Link {
  label: string;
  href: string;
}

export interface ReadyCell {
  text: string;
  /** O número do texto, para a planilha. Falta em faixas e textos. */
  value?: number;
  /** Data, amostra ou recorte. */
  detail?: string;
  /** Página oficial de onde a informação veio, quando não é uma série de números. */
  link?: Link;
}
export interface Cell extends ReadyCell {
  facts: Fact[];
}

export interface TableColumn {
  /** País da coluna, para a bandeira. */
  code?: string;
  name: string;
}

interface RowHead {
  key: string;
  label: string;
  /** País da linha, para a bandeira. */
  code?: string;
  about?: string;
}
export interface TableRow extends RowHead {
  cells: (Cell | null)[];
}

export interface TableSection {
  key: string;
  title: string;
  rows: TableRow[];
}

export interface FactTable {
  columns: TableColumn[];
  sections: TableSection[];
}

export interface ReadyRow extends RowHead {
  cells: (ReadyCell | null)[];
  /** Quem publicou os números da linha. */
  providers: string[];
  trust: Trust | null;
}
export interface ReadyTable {
  columns: TableColumn[];
  sections: { key: string; title: string; rows: ReadyRow[] }[];
  /** Todas as fontes do quadro, com período, amostra e confiança. */
  sources: SourceRef[];
}

export const factsOf = (rows: readonly TableRow[]): Fact[] => rows.flatMap((r) => r.cells.flatMap((c) => c?.facts ?? []));

export function readyTable({ columns, sections }: FactTable, now: Date): ReadyTable {
  return {
    columns,
    sections: sections.map((s) => ({
      key: s.key,
      title: s.title,
      rows: s.rows.map((r) => {
        const refs = sourceRefs(factsOf([r]), now);
        return {
          key: r.key,
          label: r.label,
          code: r.code,
          about: r.about,
          cells: r.cells.map((c) => c && { text: c.text, value: c.value, detail: c.detail, link: c.link }),
          providers: [...new Set(refs.map((f) => dataset(f.dataset).provider))],
          trust: weakest(refs.map((f) => f.trust)),
        };
      }),
    })),
    sources: citations(sourceRefs(factsOf(sections.flatMap((s) => s.rows)), now)),
  };
}
