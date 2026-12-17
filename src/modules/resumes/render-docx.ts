import "server-only";
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  LevelFormat,
  Packer,
  Paragraph,
  TabStopType,
  TextRun,
} from "docx";
import type { ResumeTemplateKey } from "./config";
import type { ResumeModel } from "./model";
import { PRO_THEME, professionalLayout, type ProLine, type Run } from "./professional";

// DOCX compatível com ATS: um fluxo, sem tabelas nem caixas de texto.

const bulletNumbering = (left: number, hanging: number) => ({
  config: [
    {
      reference: "bullets",
      levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left, hanging } } } }],
    },
  ],
});

// ───────────────────────── Modelos Clássico e Moderno ─────────────────────────

const FONT = "Arial";
const INK = "111418";
const BODY = "2B3138";
const MUTED = "5B6470";
const ACCENT = "0E6F7D";
const RIGHT_TAB = 9638; // largura útil A4 com margens de 2 cm (em twips)

async function renderClassic(model: ResumeModel, modern: boolean): Promise<Buffer> {
  const children: Paragraph[] = [];
  const align = modern ? AlignmentType.LEFT : AlignmentType.CENTER;

  children.push(new Paragraph({ alignment: align, children: [new TextRun({ text: model.name, bold: true, size: 38, color: INK, font: FONT })] }));
  if (model.headline)
    children.push(
      new Paragraph({
        alignment: align,
        spacing: { after: 60 },
        children: [new TextRun({ text: model.headline, size: 21, color: modern ? ACCENT : "3A414A", font: FONT })],
      }),
    );
  if (model.contacts.length) {
    const runs: (TextRun | ExternalHyperlink)[] = [];
    model.contacts.forEach((c, i) => {
      if (i > 0) runs.push(new TextRun({ text: "  ·  ", size: 17, color: MUTED, font: FONT }));
      const run = new TextRun({ text: c.text, size: 17, color: "4A525C", font: FONT });
      runs.push(c.href ? new ExternalHyperlink({ link: c.href, children: [run] }) : run);
    });
    children.push(new Paragraph({ alignment: align, spacing: { after: 160 }, children: runs }));
  }

  for (const b of model.blocks) {
    children.push(
      new Paragraph({
        spacing: { before: 220, after: 100 },
        keepNext: true,
        border: modern ? undefined : { bottom: { style: BorderStyle.SINGLE, size: 4, color: "D9DDE2", space: 2 } },
        children: [new TextRun({ text: b.title.toUpperCase(), bold: true, size: 17, color: modern ? ACCENT : INK, font: FONT })],
      }),
    );
    if (b.kind === "text") children.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: b.text, size: 19, color: BODY, font: FONT })] }));
    if (b.kind === "entries") {
      for (const e of b.entries) {
        children.push(
          new Paragraph({
            keepNext: true,
            spacing: { before: 80 },
            tabStops: [{ type: TabStopType.RIGHT, position: RIGHT_TAB }],
            children: [
              new TextRun({ text: e.subtitle ? `${e.title} — ${e.subtitle}` : e.title, bold: true, size: 20, color: INK, font: FONT }),
              ...(e.note ? [new TextRun({ text: ` (${e.note})`, size: 19, color: MUTED, font: FONT })] : []),
              ...(e.period ? [new TextRun({ text: `\t${e.period}`, size: 17, color: MUTED, font: FONT })] : []),
            ],
          }),
        );
        const orgLine = [e.org, e.client, e.location].filter(Boolean).join(" · ");
        if (orgLine)
          children.push(
            new Paragraph({
              keepNext: Boolean(e.text || e.bullets.length || e.tech?.length),
              children: [new TextRun({ text: orgLine, size: 19, color: modern ? ACCENT : "3A414A", font: FONT })],
            }),
          );
        if (e.tech?.length) children.push(new Paragraph({ keepNext: true, children: [new TextRun({ text: e.tech.join(", "), size: 17, italics: true, color: MUTED, font: FONT })] }));
        if (e.text) children.push(new Paragraph({ spacing: { before: 30 }, children: [new TextRun({ text: e.text, size: 19, color: BODY, font: FONT })] }));
        for (const bl of e.bullets)
          children.push(new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun({ text: bl, size: 19, color: BODY, font: FONT })] }));
        if (e.extra) children.push(new Paragraph({ children: [new TextRun({ text: e.extra, size: 17, color: MUTED, font: FONT })] }));
      }
      if (b.languages)
        children.push(
          new Paragraph({
            spacing: { before: 80 },
            children: [
              new TextRun({ text: `${b.languages.label}: `, bold: true, size: 19, color: INK, font: FONT }),
              new TextRun({ text: b.languages.items.map((l) => `${l.name} (${l.level})`).join("  ·  "), size: 19, color: BODY, font: FONT }),
            ],
          }),
        );
    }
    if (b.kind === "skills")
      for (const g of b.groups)
        children.push(
          new Paragraph({
            spacing: { after: 30 },
            children: [
              ...(g.label ? [new TextRun({ text: `${g.label}: `, bold: true, size: 19, color: INK, font: FONT })] : []),
              new TextRun({ text: g.items.join(", "), size: 19, color: BODY, font: FONT }),
            ],
          }),
        );
    if (b.kind === "languages")
      children.push(
        new Paragraph({
          children: b.items.flatMap((l, i) => [
            new TextRun({ text: l.name, bold: true, size: 19, color: INK, font: FONT }),
            new TextRun({ text: ` (${l.level})${i < b.items.length - 1 ? "  ·  " : ""}`, size: 19, color: BODY, font: FONT }),
          ]),
        }),
      );
  }

  const doc = new Document({
    creator: "Farol",
    title: `${model.name} — CV`,
    styles: { default: { document: { run: { font: FONT, size: 19, color: BODY } } } },
    numbering: bulletNumbering(360, 220),
    sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1134, right: 1134 } } }, children }],
  });
  return Packer.toBuffer(doc);
}

// ───────────────────────── Modelo Profissional ─────────────────────────

// Calibri no Word; o LibreOffice usa a Carlito, de métricas idênticas.
const PRO_FONT = "Calibri";
const hex = (c: string) => c.replace("#", "").toUpperCase();
const P = { ink: hex(PRO_THEME.ink), body: hex(PRO_THEME.body), muted: hex(PRO_THEME.muted), link: hex(PRO_THEME.link), rule: hex(PRO_THEME.rule) };
const PAGE_W = 11906; // A4 em twips
const MARGIN_X = 737; // 13 mm (36,85 pt), as mesmas margens do PDF
const PRO_TAB = PAGE_W - 2 * MARGIN_X;
const SIZE = { body: 19, small: 18, entry: 20, heading: 19, name: 44 }; // meio-pontos

function runs(list: Run[], base: { size: number; color: string; bold?: boolean; italics?: boolean }): (TextRun | ExternalHyperlink)[] {
  return list.map((r) => {
    const run = new TextRun({
      text: r.text,
      font: PRO_FONT,
      size: base.size,
      bold: r.bold ?? base.bold,
      italics: r.italic ?? base.italics,
      color: r.href ? P.link : r.muted ? P.muted : base.color,
    });
    return r.href ? new ExternalHyperlink({ link: r.href, children: [run] }) : run;
  });
}

function proParagraphs(line: ProLine, keepNext: boolean, before = 0): Paragraph {
  switch (line.kind) {
    case "head":
      return new Paragraph({
        keepNext: true,
        keepLines: true,
        spacing: { before },
        tabStops: [{ type: TabStopType.RIGHT, position: PRO_TAB }],
        children: [
          ...runs(line.left, { size: SIZE.entry, color: P.ink, bold: true }),
          ...(line.right.length ? [new TextRun({ text: "\t", font: PRO_FONT, size: SIZE.small }), ...runs(line.right, { size: SIZE.small, color: P.link, bold: true })] : []),
        ],
      });
    case "meta":
      return new Paragraph({ keepNext, keepLines: true, spacing: { before }, children: runs(line.runs, { size: SIZE.small, color: P.muted, italics: true }) });
    case "para":
      return new Paragraph({ keepNext, spacing: { before }, alignment: AlignmentType.JUSTIFIED, children: runs(line.runs, { size: SIZE.body, color: P.body }) });
    case "plain":
      return new Paragraph({ keepNext, spacing: { before, after: 20 }, children: runs(line.runs, { size: SIZE.body, color: P.body }) });
    case "bullet":
      return new Paragraph({
        keepNext,
        keepLines: true,
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: Math.max(before, 20) },
        numbering: { reference: "bullets", level: 0 },
        children: runs(line.runs, { size: SIZE.body, color: P.body }),
      });
  }
}

async function renderProfessional(model: ResumeModel): Promise<Buffer> {
  const doc = professionalLayout(model);
  const children: Paragraph[] = [];

  children.push(
    new Paragraph({
      children: [new TextRun({ text: doc.name, bold: true, allCaps: true, size: SIZE.name, color: P.ink, font: PRO_FONT, characterSpacing: 4 })],
    }),
  );
  if (doc.headline)
    children.push(
      new Paragraph({
        spacing: { before: 40 },
        children: [new TextRun({ text: doc.headline, bold: true, allCaps: true, size: SIZE.small, color: P.muted, font: PRO_FONT, characterSpacing: 22 })],
      }),
    );
  doc.contactLines.forEach((line, i) =>
    children.push(new Paragraph({ spacing: { before: i === 0 ? 80 : 0 }, children: runs(line, { size: SIZE.small, color: P.muted }) })),
  );

  for (const sec of doc.sections) {
    children.push(
      new Paragraph({
        keepNext: true,
        spacing: { before: 180, after: 90 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: P.rule, space: 1 } },
        children: [new TextRun({ text: sec.title, bold: true, allCaps: true, size: SIZE.heading, color: P.ink, font: PRO_FONT, characterSpacing: 18 })],
      }),
    );
    sec.items.forEach((item, idx) => {
      item.lines.forEach((line, j) => {
        // Mantém juntos cabeçalho, metadados e o primeiro marcador de cada item.
        const keepNext = j < Math.min(item.lines.length - 1, 2);
        children.push(proParagraphs(line, keepNext, idx > 0 && j === 0 ? 90 : 0));
      });
    });
  }

  const d = new Document({
    creator: "Farol",
    title: `${model.name} — CV`,
    styles: { default: { document: { run: { font: PRO_FONT, size: SIZE.body, color: P.body } } } },
    // Marcador a 3,8 pt da margem e texto a 10,5 pt, como no PDF.
    numbering: bulletNumbering(210, 134),
    sections: [{ properties: { page: { margin: { top: 600, bottom: 600, left: MARGIN_X, right: MARGIN_X } } }, children }],
  });
  return Packer.toBuffer(d);
}

export async function renderResumeDocx(model: ResumeModel, template: ResumeTemplateKey): Promise<Buffer> {
  return template === "PROFESSIONAL" ? renderProfessional(model) : renderClassic(model, template === "MODERN");
}
