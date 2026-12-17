import "server-only";
import path from "node:path";
import { Fragment } from "react";
import { Document, Font, Link, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ResumeBlock, ResumeModel } from "./model";

const FONT_DIR = path.join(process.cwd(), "assets", "fonts", "geist");
let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  Font.register({
    family: "Geist",
    fonts: [
      { src: path.join(FONT_DIR, "Geist-Regular.ttf"), fontWeight: 400 },
      { src: path.join(FONT_DIR, "Geist-Medium.ttf"), fontWeight: 500 },
      { src: path.join(FONT_DIR, "Geist-SemiBold.ttf"), fontWeight: 600 },
      { src: path.join(FONT_DIR, "Geist-Bold.ttf"), fontWeight: 700 },
      { src: path.join(FONT_DIR, "Geist-Italic.ttf"), fontWeight: 400, fontStyle: "italic" },
    ],
  });
  // Sem hifenização automática: palavras inteiras são mais legíveis para recrutadores e ATS.
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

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
  text: { marginTop: 2 },
  bulletRow: { flexDirection: "row", marginTop: 1 },
  bulletDot: { width: 9, color: "#8a929c" },
  bulletText: { flex: 1 },
  extra: { fontSize: 8.4, color: MUTED, marginTop: 1.5 },
  bold: { fontWeight: 600, color: INK },
});

function Block({ block, modern }: { block: ResumeBlock; modern: boolean }) {
  return (
    <View style={s.section}>
      <View wrap={false}>
        <Text style={modern ? s.sectionTitleModern : s.sectionTitleClassic}>{block.title.toUpperCase()}</Text>
      </View>
      {block.kind === "text" ? <Text>{block.text}</Text> : null}
      {block.kind === "entries"
        ? block.entries.map((e) => (
            <View key={e.id} style={s.entry} wrap={e.bullets.length > 6}>
              <View style={s.entryHead}>
                <Text style={s.entryTitle}>{e.title}</Text>
                {e.period ? <Text style={s.period}>{e.period}</Text> : null}
              </View>
              {e.org || e.location ? (
                <Text style={[s.org, { color: modern ? ACCENT : "#3a414a" }]}>{[e.org, e.location].filter(Boolean).join(" · ")}</Text>
              ) : null}
              {e.text ? <Text style={s.text}>{e.text}</Text> : null}
              {e.bullets.map((b, i) => (
                <View key={i} style={s.bulletRow}>
                  <Text style={s.bulletDot}>•</Text>
                  <Text style={s.bulletText}>{b}</Text>
                </View>
              ))}
              {e.extra ? <Text style={s.extra}>{e.extra}</Text> : null}
            </View>
          ))
        : null}
      {block.kind === "skills"
        ? block.groups.map((g, i) => (
            <Text key={i} style={{ marginBottom: 2 }}>
              {g.label ? <Text style={s.bold}>{g.label}: </Text> : null}
              {g.items.join(", ")}
            </Text>
          ))
        : null}
      {block.kind === "languages" ? (
        <Text>
          {block.items.map((l, i) => (
            <Text key={l.id}>
              <Text style={s.bold}>{l.name}</Text> ({l.level}){i < block.items.length - 1 ? "  ·  " : ""}
            </Text>
          ))}
        </Text>
      ) : null}
    </View>
  );
}

function ResumePdf({ model, template }: { model: ResumeModel; template: "CLASSIC" | "MODERN" }) {
  const modern = template === "MODERN";
  return (
    <Document title={`${model.name} — CV`} author={model.name} language={model.language} creator="Farol" producer="Farol">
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
    </Document>
  );
}

export async function renderResumePdf(model: ResumeModel, template: "CLASSIC" | "MODERN"): Promise<Buffer> {
  ensureFonts();
  return renderToBuffer(<ResumePdf model={model} template={template} />);
}
