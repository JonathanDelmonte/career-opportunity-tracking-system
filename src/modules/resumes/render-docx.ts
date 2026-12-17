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
import type { ResumeModel } from "./model";

// DOCX compatível com ATS: um fluxo, sem tabelas nem caixas de texto, fonte padrão do sistema.
const FONT = "Arial";
const INK = "111418";
const BODY = "2B3138";
const MUTED = "5B6470";
const ACCENT = "0E6F7D";
const RIGHT_TAB = 9638; // largura útil A4 com margens de 2 cm (em twips)

export async function renderResumeDocx(model: ResumeModel, template: "CLASSIC" | "MODERN"): Promise<Buffer> {
  const modern = template === "MODERN";
  const children: Paragraph[] = [];
  const align = modern ? AlignmentType.LEFT : AlignmentType.CENTER;

  children.push(
    new Paragraph({ alignment: align, children: [new TextRun({ text: model.name, bold: true, size: 38, color: INK, font: FONT })] }),
  );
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
              new TextRun({ text: e.title, bold: true, size: 20, color: INK, font: FONT }),
              ...(e.period ? [new TextRun({ text: `\t${e.period}`, size: 17, color: MUTED, font: FONT })] : []),
            ],
          }),
        );
        if (e.org || e.location)
          children.push(
            new Paragraph({
              keepNext: Boolean(e.text || e.bullets.length),
              children: [new TextRun({ text: [e.org, e.location].filter(Boolean).join(" · "), size: 19, color: modern ? ACCENT : "3A414A", font: FONT })],
            }),
          );
        if (e.text) children.push(new Paragraph({ spacing: { before: 30 }, children: [new TextRun({ text: e.text, size: 19, color: BODY, font: FONT })] }));
        for (const bl of e.bullets)
          children.push(new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun({ text: bl, size: 19, color: BODY, font: FONT })] }));
        if (e.extra) children.push(new Paragraph({ children: [new TextRun({ text: e.extra, size: 17, color: MUTED, font: FONT })] }));
      }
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
    numbering: {
      config: [
        {
          reference: "bullets",
          levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 220 } } } }],
        },
      ],
    },
    sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1134, right: 1134 } } }, children }],
  });
  return Packer.toBuffer(doc);
}
