import "server-only";
import type { Style } from "@react-pdf/types";
import { Document, Link, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatDateTime } from "@/lib/dates";
import { ensureFonts } from "@/modules/resumes/render-pdf";
import { sourceOf, trustRange, type ReportBlock, type ReportChart, type ReportSource } from "./model";
import type { ReportView } from "./service";

/** Relatório em PDF, deitado, para até seis países caberem lado a lado. */

const INK = "#111418";
const BODY = "#2b3138";
const MUTED = "#5b6470";
const LINE = "#dfe3e8";
const ACCENT = "#0e6f7d";
const BAR = "#2f62d9";

const s = StyleSheet.create({
  page: { fontFamily: "Geist", color: BODY, paddingTop: 34, paddingBottom: 44, paddingHorizontal: 40 },
  // Fora do Page: lá, a altura de linha faz a biblioteca perder o rodapé.
  content: { fontSize: 8.4, lineHeight: 1.45 },
  eyebrow: { fontSize: 7.6, color: ACCENT, fontWeight: 600 },
  title: { fontSize: 17, lineHeight: 1.25, fontWeight: 600, color: INK, marginTop: 3, maxWidth: 640 },
  subtitle: { color: MUTED, marginTop: 4 },
  top: { flexDirection: "row", gap: 28, marginTop: 16 },
  h2: { fontSize: 11, lineHeight: 1.3, fontWeight: 600, color: INK },
  about: { color: MUTED, marginTop: 1.5 },
  bullet: { flexDirection: "row", gap: 6, marginTop: 5 },
  dot: { width: 3.4, height: 3.4, borderRadius: 1.7, backgroundColor: ACCENT, marginTop: 4.4 },
  bar: { height: 5, borderTopRightRadius: 2.5, borderBottomRightRadius: 2.5, backgroundColor: BAR, marginTop: 2 },
  block: { marginTop: 20 },
  head: { flexDirection: "row", borderBottomWidth: 0.8, borderBottomColor: INK, paddingBottom: 3, marginTop: 9 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE, paddingVertical: 3.4 },
  cell: { paddingRight: 8 },
  value: { color: INK },
  small: { fontSize: 6.8, lineHeight: 1.35, color: MUTED },
  link: { color: ACCENT, textDecoration: "none" },
  footer: { position: "absolute", left: 40, right: 40, bottom: 20, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: MUTED },
});

function Bullet({ children }: { children: string }) {
  return (
    <View style={s.bullet} wrap={false}>
      <View style={s.dot} />
      <Text style={{ flex: 1 }}>{children}</Text>
    </View>
  );
}

function Bars({ chart }: { chart: ReportChart }) {
  const max = Math.max(...chart.bars.map((b) => b.value));
  return (
    <View style={{ width: 260 }}>
      <Text style={s.h2}>{chart.title}</Text>
      <Text style={[s.small, { marginTop: 1.5, marginBottom: 4 }]}>{chart.description}</Text>
      {chart.bars.map((b) => (
        <View key={b.label} style={{ marginTop: 4 }} wrap={false}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text>{b.label}</Text>
            <Text style={s.value}>{b.text}</Text>
          </View>
          <View style={[s.bar, { width: `${Math.max(1, (b.value / max) * 100)}%` }]} />
        </View>
      ))}
    </View>
  );
}

/** Espaço que o cabeçalho e a primeira linha pedem. Sem ele, o quadro começa na página seguinte. */
const ROOM = 74;
/** O mesmo, quando a linha tem texto corrido, como as regras de um visto. */
const LONG_ROOM = 130;

/** Largura da primeira coluna e das outras. As de texto corrido ficam com o dobro. */
function shape({ columns, sections }: ReportBlock["table"]): { label: Style; cells: Style[]; room: number } {
  const rows = sections.flatMap((section) => section.rows);
  const long = columns.map((_, i) => columns.length > 1 && rows.some((r) => (r.cells[i]?.text.length ?? 0) > 100));
  return { label: { width: columns.length > 3 ? 138 : 170, flexShrink: 0 }, cells: long.map((l) => ({ flex: l ? 2 : 1 })), room: long.includes(true) ? LONG_ROOM : ROOM };
}

/** Os pedaços do quadro são irmãos, não filhos: é assim que a biblioteca sabe onde pode quebrar a página. */
function Table({ block }: { block: ReportBlock }) {
  const { columns, sections } = block.table;
  const { label, cells, room } = shape(block.table);
  return (
    <>
      <View style={s.block} wrap={false} minPresenceAhead={room}>
        <Text style={s.h2}>{block.title}</Text>
        {block.description ? <Text style={s.about}>{block.description}</Text> : null}
        {sourceOf(block) ? <Text style={s.small}>{sourceOf(block)}</Text> : null}
      </View>
      {sections.flatMap((section) => [
        <View key={`${section.key}-espaco`} minPresenceAhead={room} />,
        <View key={section.key}>
          {/* O cabeçalho volta no alto de cada página que o quadro ocupar. */}
          <View style={s.head} fixed>
            <Text style={[s.cell, label, { fontWeight: 600, color: sections.length > 1 ? ACCENT : INK }]}>{section.title}</Text>
            {columns.map((c, i) => (
              <Text key={c.name} style={[s.cell, cells[i]!, { fontWeight: 600, color: INK }]}>
                {c.name}
              </Text>
            ))}
          </View>
          {section.rows.map((r) => (
            <View key={r.key} style={s.row} wrap={false}>
              <View style={[s.cell, label]}>
                <Text style={s.value}>{r.label}</Text>
                {sourceOf(r) ? <Text style={s.small}>{sourceOf(r)}</Text> : null}
              </View>
              {r.cells.map((c, i) => (
                <View key={columns[i]!.name} style={[s.cell, cells[i]!]}>
                  {c ? <Text style={s.value}>{c.text}</Text> : <Text style={{ color: MUTED }}>sem dado</Text>}
                  {c?.detail ? <Text style={s.small}>{c.detail}</Text> : null}
                  {c?.link ? (
                    <Link src={c.link.href} style={[s.small, s.link]}>
                      {c.link.label}
                    </Link>
                  ) : null}
                </View>
              ))}
            </View>
          ))}
        </View>,
      ])}
    </>
  );
}

function ReadingText({ report }: { report: ReportView }) {
  const { reading, readAt } = report;
  if (!reading) return null;
  return (
    <View style={s.block}>
      <Text style={s.h2}>Leitura por IA</Text>
      <Text style={s.about}>{`Escrita por ${reading.model}${readAt ? ` em ${formatDateTime(readAt)}` : ""}. O Farol conferiu os números, países e tecnologias com os quadros; a interpretação é da IA.`}</Text>
      <Text style={{ marginTop: 6, color: INK }}>{reading.summary}</Text>
      {reading.points.map((p) => (
        <View key={p.title} style={{ marginTop: 6 }} wrap={false}>
          <Text style={{ fontWeight: 600, color: INK }}>{p.title}</Text>
          <Text>{p.text}</Text>
        </View>
      ))}
      {reading.cautions.length ? (
        <View style={{ marginTop: 6 }}>
          <Text style={{ fontWeight: 600, color: INK }}>Cuidados com os dados</Text>
          {reading.cautions.map((c) => (
            <Bullet key={c}>{c}</Bullet>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Linha da lista de fontes, com o período, a confiança e a licença. */
function Source({ source: f }: { source: ReportSource }) {
  return (
    <View style={s.row} wrap={false}>
      <View style={[s.cell, { width: 170 }]}>
        <Link src={f.url} style={s.link}>
          {f.provider}
        </Link>
        <Text style={s.small}>{f.label}</Text>
      </View>
      <View style={[s.cell, { width: 190 }]}>
        <Text>{[f.period, f.sample].filter(Boolean).join(", ")}</Text>
        <Text style={s.small}>{trustRange(f)}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.small}>{f.attribution}</Text>
        <Text style={s.small}>
          Licença:{" "}
          <Link src={f.licenseUrl} style={s.link}>
            {f.license}
          </Link>
        </Text>
      </View>
    </View>
  );
}

export async function renderReportPdf(report: ReportView): Promise<Buffer> {
  ensureFonts();
  const { data } = report;
  return renderToBuffer(
    <Document title={report.title} language="pt-BR" creator="Farol" producer="Farol">
      <Page size="A4" orientation="landscape" style={s.page}>
        <View style={s.content}>
          <Text style={s.eyebrow}>{report.kind === "COUNTRIES" ? "Comparação de países" : "Relatório de profissão"}</Text>
          <Text style={s.title}>{report.title}</Text>
          <Text style={s.subtitle}>{`Números de ${formatDateTime(report.createdAt)} · Perfil ${report.profile.label}`}</Text>
          <View style={s.top}>
            <View style={{ flex: 1 }}>
              <Text style={s.h2}>Em resumo</Text>
              {data.highlights.map((h) => (
                <Bullet key={h.text}>{h.text}</Bullet>
              ))}
            </View>
            {data.chart ? <Bars chart={data.chart} /> : null}
          </View>
          <ReadingText report={report} />
          {data.blocks.map((b) => (
            <Table key={b.key} block={b} />
          ))}
          <View style={s.block} wrap={false} minPresenceAhead={ROOM}>
            <Text style={s.h2}>Fontes</Text>
          </View>
          {data.sources.map((f) => (
            <Source key={f.dataset} source={f} />
          ))}
        </View>
        <View style={s.footer} fixed>
          <Text>Farol · Inteligência de mercado</Text>
          <Text render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
        </View>
      </Page>
    </Document>,
  );
}
