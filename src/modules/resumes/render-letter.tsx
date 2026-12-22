import "server-only";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { ensureFonts } from "./render-pdf";

/** Carta de apresentação em PDF: o texto da pessoa, com o contato no topo e a mesma fonte do currículo. */

const s = StyleSheet.create({
  page: { fontFamily: "Carlito", fontSize: 11, lineHeight: 1.5, color: "#1c1f23", paddingTop: 56, paddingBottom: 56, paddingHorizontal: 62 },
  name: { fontSize: 15, fontWeight: 700, color: "#0b0d10", lineHeight: 1.25 },
  contact: { fontSize: 9.5, color: "#4a525c", marginTop: 2 },
  body: { marginTop: 22 },
  paragraph: { marginBottom: 9 },
});

export interface LetterDocument {
  name: string;
  contact: string[];
  body: string;
  language: string;
}

export async function renderLetterPdf(letter: LetterDocument): Promise<Buffer> {
  ensureFonts();
  const paragraphs = letter.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return renderToBuffer(
    <Document title={letter.name} author={letter.name} language={letter.language} creator="Farol" producer="Farol">
      <Page size="A4" style={s.page}>
        <View>
          <Text style={s.name}>{letter.name}</Text>
          {letter.contact.length ? <Text style={s.contact}>{letter.contact.join("  ·  ")}</Text> : null}
        </View>
        <View style={s.body}>
          {paragraphs.map((p, i) => (
            <Text key={i} style={s.paragraph}>
              {p}
            </Text>
          ))}
        </View>
      </Page>
    </Document>,
  );
}
