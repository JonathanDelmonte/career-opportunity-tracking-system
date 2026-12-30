import "server-only";
import path from "node:path";
import { Fragment } from "react";
import { Document, Font, Link, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ResumeTemplateKey } from "./config";
import type { ResumeBlock, ResumeEntry, ResumeModel } from "./model";
import { PRO_THEME, professionalLayout, type ProLine, type Run } from "./professional";

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
let fontsReady = false;
export function ensureFonts() {
  if (fontsReady) return;
  Font.register({
    family: "Geist",
    fonts: [
      { src: path.join(FONT_DIR, "geist", "Geist-Regular.ttf"), fontWeight: 400 },
      { src: path.join(FONT_DIR, "geist", "Geist-Medium.ttf"), fontWeight: 500 },
      { src: path.join(FONT_DIR, "geist", "Geist-SemiBold.ttf"), fontWeight: 600 },
      { src: path.join(FONT_DIR, "geist", "Geist-Bold.ttf"), fontWeight: 700 },
      { src: path.join(FONT_DIR, "geist", "Geist-Italic.ttf"), fontWeight: 400, fontStyle: "italic" },
    ],
  });
  // Carlito: métricas idênticas às da Calibri (licença OFL) — o PDF fica igual ao DOCX aberto no Word.
  Font.register({
    family: "Carlito",
    fonts: [
      { src: path.join(FONT_DIR, "carlito", "Carlito-Regular.ttf"), fontWeight: 400 },
      { src: path.join(FONT_DIR, "carlito", "Carlito-Bold.ttf"), fontWeight: 700 },
      { src: path.join(FONT_DIR, "carlito", "Carlito-Italic.ttf"), fontWeight: 400, fontStyle: "italic" },
      { src: path.join(FONT_DIR, "carlito", "Carlito-BoldItalic.ttf"), fontWeight: 700, fontStyle: "italic" },
    ],
  });
  // Sem hifenização automática: palavras inteiras são mais legíveis para recrutadores e ATS. Dois espaços seguidos vão
  // um a um: juntos, o gerador os toma por um pedaço de palavra e põe um hífen se a linha quebrar ali.
  Font.registerHyphenationCallback((word) => (word.trim() ? [word] : [...word]));
  fontsReady = true;
}

// ───────────────────────── Modelos Clássico e Moderno ─────────────────────────

const INK = "#111418";
const BODY = "#2b3138";
const MUTED = "#5b6470";
const ACCENT = "#0e6f7d";
const ACCENT_BAR = "#0e9aab";

const s = StyleSheet.create({
  page: { fontFamily: "Geist", fontSize: 9.2, color: BODY, paddingTop: 38, paddingBottom: 40, paddingHorizontal: 42, lineHeight: 1.45 },
  headerClassic: { marginBottom: 14, alignItems: "center" },
  headerModern: { marginBottom: 14, borderLeftWidth: 2.5, borderLeftColor: ACCENT_BAR, paddingLeft: 11 },
  name: { fontSize: 19, lineHeight: 1.2, fontWeight: 600, color: "#0b0d10" },
  headline: { fontSize: 10.5, lineHeight: 1.35, marginTop: 3 },
  contacts: { marginTop: 5, fontSize: 8.4, lineHeight: 1.55, color: "#4a525c" },
  separator: { color: "#a3aab3" },
  section: { marginTop: 11 },
  sectionTitleClassic: { fontSize: 8.6, lineHeight: 1.3, fontWeight: 600, color: INK, borderBottomWidth: 0.6, borderBottomColor: "#d9dde2", paddingBottom: 3, marginBottom: 6 },
  sectionTitleModern: { fontSize: 8.6, lineHeight: 1.3, fontWeight: 600, color: ACCENT, marginBottom: 6 },
  entry: { marginBottom: 8 },
  entryHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  entryTitle: { fontSize: 9.8, fontWeight: 600, color: INK, flexShrink: 1, paddingRight: 10 },
  period: { fontSize: 8.6, color: MUTED },
  org: { fontSize: 9.1 },
  tech: { fontSize: 8.6, color: MUTED, fontStyle: "italic" },
  text: { marginTop: 2 },
  bulletRow: { flexDirection: "row", marginTop: 1 },
  bulletDot: { width: 9, color: "#8a929c" },
  bulletText: { flex: 1 },
  extra: { fontSize: 8.4, color: MUTED, marginTop: 1.5 },
  bold: { fontWeight: 600, color: INK },
});

/** Cargo, empresa, tecnologias e texto de um item: nunca se separam. */
function EntryHead({ e, modern }: { e: ResumeEntry; modern: boolean }) {
  return (
    <>
      <View style={s.entryHead}>
        <Text style={s.entryTitle}>
          {e.subtitle ? `${e.title} — ${e.subtitle}` : e.title}
          {e.note ? <Text style={{ fontWeight: 400, color: MUTED }}>{` (${e.note})`}</Text> : null}
        </Text>
        {e.period ? <Text style={s.period}>{e.period}</Text> : null}
      </View>
      {e.org || e.client || e.location ? (
        <Text style={[s.org, { color: modern ? ACCENT : "#3a414a" }]}>{[e.org, e.client, e.location].filter(Boolean).join(" · ")}</Text>
      ) : null}
      {e.tech?.length ? <Text style={s.tech}>{e.tech.join(", ")}</Text> : null}
      {e.text ? <Text style={s.text}>{e.text}</Text> : null}
    </>
  );
}

function EntryRest({ e }: { e: ResumeEntry }) {
  return (
    <>
      {e.bullets.map((b, i) => (
        <View key={i} style={s.bulletRow}>
          <Text style={s.bulletDot}>•</Text>
          <Text style={s.bulletText}>{b}</Text>
        </View>
      ))}
      {e.extra ? <Text style={s.extra}>{e.extra}</Text> : null}
    </>
  );
}

function Block({ block, modern }: { block: ResumeBlock; modern: boolean }) {
  // O título da seção nunca fica sozinho no fim da página: vai junto com o que vem logo embaixo dele.
  const heading = <Text style={modern ? s.sectionTitleModern : s.sectionTitleClassic}>{block.title.toUpperCase()}</Text>;
  switch (block.kind) {
    case "text":
      return (
        <View style={s.section} wrap={false}>
          {heading}
          <Text>{block.text}</Text>
        </View>
      );
    case "entries":
      return (
        <View style={s.section}>
          {block.entries.map((e, i) =>
            // Uma lista longa pode continuar na página seguinte; o resto do item, não.
            e.bullets.length > 6 ? (
              <Fragment key={e.id}>
                <View wrap={false}>
                  {i === 0 ? heading : null}
                  <EntryHead e={e} modern={modern} />
                </View>
                <View style={s.entry}>
                  <EntryRest e={e} />
                </View>
              </Fragment>
            ) : (
              <View key={e.id} style={s.entry} wrap={false}>
                {i === 0 ? heading : null}
                <EntryHead e={e} modern={modern} />
                <EntryRest e={e} />
              </View>
            ),
          )}
          {block.languages ? (
            <Text>
              <Text style={s.bold}>{block.languages.label}: </Text>
              {block.languages.items.map((l) => `${l.name} (${l.level})`).join("  ·  ")}
            </Text>
          ) : null}
        </View>
      );
    case "skills":
      return (
        <View style={s.section}>
          {block.groups.map((g, i) => (
            <View key={i} wrap={false}>
              {i === 0 ? heading : null}
              <Text style={{ marginBottom: 2 }}>
                {g.label ? <Text style={s.bold}>{g.label}: </Text> : null}
                {g.items.join(", ")}
              </Text>
            </View>
          ))}
        </View>
      );
    case "languages":
      return (
        <View style={s.section} wrap={false}>
          {heading}
          <Text>
            {block.items.map((l, i) => (
              <Text key={l.id}>
                <Text style={s.bold}>{l.name}</Text> ({l.level}){i < block.items.length - 1 ? "  ·  " : ""}
              </Text>
            ))}
          </Text>
        </View>
      );
  }
}

function ClassicPdf({ model, modern }: { model: ResumeModel; modern: boolean }) {
  return (
    <Page size="A4" style={s.page}>
      <View style={modern ? s.headerModern : s.headerClassic}>
        <Text style={[s.name, modern ? { fontSize: 21 } : {}]}>{model.name}</Text>
        {model.headline ? <Text style={[s.headline, { color: modern ? ACCENT : "#3a414a" }]}>{model.headline}</Text> : null}
        {model.contacts.length ? (
          <Text style={[s.contacts, { textAlign: modern ? "left" : "center" }]}>
            {model.contacts.map((c, i) => (
              <Fragment key={i}>
                {i > 0 ? <Text style={s.separator}>{"  ·  "}</Text> : null}
                {c.href ? (
                  <Link src={c.href} style={{ color: "#4a525c", textDecoration: "none" }}>
                    {c.text}
                  </Link>
                ) : (
                  <Text>{c.text}</Text>
                )}
              </Fragment>
            ))}
          </Text>
        ) : null}
      </View>
      {model.blocks.map((b) => (
        <Block key={b.key} block={b} modern={modern} />
      ))}
    </Page>
  );
}

// ───────────────────────── Modelo Profissional ─────────────────────────

const P = PRO_THEME;
// Medidas calibradas a partir de um currículo de referência de uma página (A4, margens de 13 mm).
const BODY_SIZE = 9.2;

const ps = StyleSheet.create({
  page: { fontFamily: "Carlito", fontSize: BODY_SIZE, color: P.body, paddingTop: 26, paddingBottom: 28, paddingHorizontal: 36.85, lineHeight: 1.3 },
  name: { fontSize: 21, lineHeight: 1.1, fontWeight: 700, color: P.ink, textTransform: "uppercase", letterSpacing: 0.35 },
  // Até um décimo da letra: com mais espaço, quem lê o PDF por programa (como os sistemas de seleção) vê letras soltas.
  headline: { marginTop: 6, fontSize: 9.3, lineHeight: 1.2, fontWeight: 700, color: P.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  contacts: { marginTop: 4, fontSize: 8.8, lineHeight: 1.3, color: P.muted },
  section: { marginTop: 6.5 },
  heading: {
    fontSize: 9.8,
    lineHeight: 1.2,
    fontWeight: 700,
    color: P.ink,
    textTransform: "uppercase",
    letterSpacing: 0.84,
    borderBottomWidth: 0.8,
    borderBottomColor: P.rule,
    paddingBottom: 2,
    marginBottom: 3.5,
  },
  item: { marginTop: 2.9 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingTop: 0.8 },
  headLeft: { flexShrink: 1, paddingRight: 12, fontSize: 9.8, fontWeight: 700, color: P.ink },
  // Deslocamento visual (sem afetar o layout) para alinhar a linha de base dos links, menores, com a do título.
  headRight: { fontSize: 8.7, fontWeight: 700, color: P.link, position: "relative", top: 1 },
  meta: { marginTop: 1.5, fontSize: 8.8, color: P.muted, fontStyle: "italic" },
  para: { textAlign: "justify" },
  // Espaço só ENTRE linhas consecutivas (como "p + p" e "li + li"): nada sobra antes do próximo título.
  plain: { marginTop: 0.95 },
  bulletRow: { flexDirection: "row", marginTop: 1.15, paddingLeft: 3.8 },
  bulletDot: { width: 6.7 },
  bulletText: { flex: 1, textAlign: "justify" },
});

function RunText({ run }: { run: Run }) {
  const style = {
    fontWeight: run.bold ? 700 : 400,
    fontStyle: run.italic ? ("italic" as const) : ("normal" as const),
    ...(run.muted ? { color: P.muted } : {}),
    ...(run.href ? { color: P.link, textDecoration: "none" as const } : {}),
  };
  return run.href ? (
    <Link src={run.href} style={style}>
      {run.text}
    </Link>
  ) : (
    <Text style={style}>{run.text}</Text>
  );
}

function Runs({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((r, i) => (
        <RunText key={i} run={r} />
      ))}
    </>
  );
}

/**
 * `leading`: a linha abre a seção (logo abaixo do título) e não leva espaçamento extra acima.
 * `after`: tipo da linha anterior no mesmo item (a lista de marcadores se afasta um pouco dos metadados).
 */
function ProLineView({ line, leading = false, after }: { line: ProLine; leading?: boolean; after?: ProLine["kind"] }) {
  switch (line.kind) {
    case "head":
      return (
        <View style={ps.head}>
          <Text style={ps.headLeft}>
            <Runs runs={line.left} />
          </Text>
          {line.right.length ? (
            <Text style={ps.headRight}>
              <Runs runs={line.right} />
            </Text>
          ) : null}
        </View>
      );
    case "meta":
      return (
        <Text style={ps.meta}>
          <Runs runs={line.runs} />
        </Text>
      );
    case "para":
      return (
        <Text style={ps.para}>
          <Runs runs={line.runs} />
        </Text>
      );
    case "plain":
      return (
        <Text style={leading ? undefined : ps.plain}>
          <Runs runs={line.runs} />
        </Text>
      );
    case "bullet":
      return (
        <View style={[ps.bulletRow, leading ? { marginTop: 0 } : after === "meta" ? { marginTop: 1.65 } : {}]} wrap={false}>
          <Text style={ps.bulletDot}>•</Text>
          <Text style={ps.bulletText}>
            <Runs runs={line.runs} />
          </Text>
        </View>
      );
  }
}

function ProfessionalPdf({ model }: { model: ResumeModel }) {
  const doc = professionalLayout(model);
  return (
    <Page size="A4" style={ps.page}>
      <View>
        <Text style={ps.name}>{doc.name}</Text>
        {doc.headline ? <Text style={ps.headline}>{doc.headline}</Text> : null}
        {doc.contactLines.length ? (
          <View style={ps.contacts}>
            {doc.contactLines.map((runs, i) => (
              <Text key={i}>
                <Runs runs={runs} />
              </Text>
            ))}
          </View>
        ) : null}
      </View>
      {doc.sections.map((sec) => {
        const [first, ...others] = sec.items;
        const head = first ? first.lines.slice(0, 3) : [];
        const rest = first ? first.lines.slice(3) : [];
        return (
          <View key={sec.key} style={ps.section}>
            {/* O título nunca fica sozinho no fim da página: vai junto com o início do primeiro item. */}
            <View wrap={false}>
              <Text style={ps.heading}>{sec.title}</Text>
              {head.map((l, i) => (
                <ProLineView key={i} line={l} leading={i === 0} after={head[i - 1]?.kind} />
              ))}
            </View>
            {rest.map((l, i) => (
              <ProLineView key={i} line={l} after={(i ? rest[i - 1] : head[head.length - 1])?.kind} />
            ))}
            {others.map((it, i) => (
              <View key={i} style={ps.item} wrap={it.lines.length > 8}>
                {it.lines.map((l, j) => (
                  <ProLineView key={j} line={l} after={it.lines[j - 1]?.kind} />
                ))}
              </View>
            ))}
          </View>
        );
      })}
    </Page>
  );
}

function ResumePdf({ model, template }: { model: ResumeModel; template: ResumeTemplateKey }) {
  return (
    <Document title={`${model.name} — CV`} author={model.name} language={model.language} creator="Farol" producer="Farol">
      {template === "PROFESSIONAL" ? <ProfessionalPdf model={model} /> : <ClassicPdf model={model} modern={template === "MODERN"} />}
    </Document>
  );
}

export async function renderResumePdf(model: ResumeModel, template: ResumeTemplateKey): Promise<Buffer> {
  ensureFonts();
  return renderToBuffer(<ResumePdf model={model} template={template} />);
}
