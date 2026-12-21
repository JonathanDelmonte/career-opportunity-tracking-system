import type { ResumeBlock, ResumeEntry, ResumeModel } from "./model";

/**
 * Diferenças entre duas versões de currículo montadas com os mesmos dados do perfil (a original
 * e a personalizada): o que mudou de texto, de ordem, o que foi ocultado. Serve à tela de
 * comparação; nada aqui altera currículo nenhum.
 */

export type EntryChange = "changed" | "hidden" | "added";

export interface ResumeDiff {
  headlineChanged: boolean;
  summaryChanged: boolean;
  /** Seções cuja ordem dos itens mudou. */
  reordered: string[];
  /** Por id de item: o que aconteceu com ele na versão personalizada. */
  entries: Record<string, EntryChange>;
  /** Seção de competências: ordem ou nomes dos grupos mudaram. */
  skillsChanged: boolean;
  /** Seções que aparecem numa versão e não na outra (pela chave). */
  sectionsOnlyInBase: string[];
  sectionsOnlyInTailored: string[];
  total: number;
}

const entryText = (e: ResumeEntry) => JSON.stringify([e.title, e.subtitle ?? "", e.text ?? "", e.bullets]);

function entryBlocks(m: ResumeModel) {
  return new Map(m.blocks.filter((b): b is Extract<ResumeBlock, { kind: "entries" }> => b.kind === "entries").map((b) => [b.key, b.entries] as const));
}

function skillsOf(m: ResumeModel) {
  const b = m.blocks.find((x): x is Extract<ResumeBlock, { kind: "skills" }> => x.kind === "skills");
  return b ? JSON.stringify(b.groups) : "";
}

export function diffResumeModels(base: ResumeModel, tailored: ResumeModel): ResumeDiff {
  const entries: Record<string, EntryChange> = {};
  const reordered: string[] = [];
  const a = entryBlocks(base);
  const b = entryBlocks(tailored);
  for (const [key, list] of a) {
    const other = b.get(key) ?? [];
    const byId = new Map(other.map((e) => [e.id, e]));
    for (const e of list) {
      const t = byId.get(e.id);
      if (!t) entries[e.id] = "hidden";
      else if (entryText(e) !== entryText(t)) entries[e.id] = "changed";
    }
    const common = list.map((e) => e.id).filter((id) => byId.has(id));
    const commonOther = other.map((e) => e.id).filter((id) => list.some((e) => e.id === id));
    if (common.join("|") !== commonOther.join("|")) reordered.push(key);
  }
  for (const [key, list] of b) {
    const ids = new Set((a.get(key) ?? []).map((e) => e.id));
    for (const e of list) if (!ids.has(e.id)) entries[e.id] = "added";
  }
  const keysA = new Set(base.blocks.map((x) => x.key));
  const keysB = new Set(tailored.blocks.map((x) => x.key));
  // Resumo, competências e itens já entram na conta pelos próprios campos; só as outras seções
  // presentes numa versão e não na outra contam como diferença à parte.
  const ownCount = (x: ResumeBlock) => x.kind === "text" || x.kind === "skills" || x.kind === "entries";
  const diff: ResumeDiff = {
    headlineChanged: (base.headline ?? "") !== (tailored.headline ?? ""),
    summaryChanged:
      (base.blocks.find((x) => x.kind === "text") as { text?: string } | undefined)?.text !==
      (tailored.blocks.find((x) => x.kind === "text") as { text?: string } | undefined)?.text,
    reordered,
    entries,
    skillsChanged: skillsOf(base) !== skillsOf(tailored),
    sectionsOnlyInBase: [...keysA].filter((k) => !keysB.has(k)),
    sectionsOnlyInTailored: [...keysB].filter((k) => !keysA.has(k)),
    total: 0,
  };
  diff.total =
    Number(diff.headlineChanged) +
    Number(diff.summaryChanged) +
    Number(diff.skillsChanged) +
    diff.reordered.length +
    Object.keys(diff.entries).length +
    base.blocks.filter((x) => !keysB.has(x.key) && !ownCount(x)).length +
    tailored.blocks.filter((x) => !keysA.has(x.key) && !ownCount(x)).length;
  return diff;
}
