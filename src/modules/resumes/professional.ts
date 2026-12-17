// Modelo "Profissional": diagramação única (texto rico simples) consumida pela pré-visualização HTML,
// pelo PDF e pelo DOCX — os três formatos ficam com a mesma estrutura e as mesmas quebras lógicas.
// Função pura, sem dependências de servidor.
import type { ContactField } from "./config";
import type { ResumeBlock, ResumeEntry, ResumeLanguageItem, ResumeModel } from "./model";

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** Cinza secundário (metadados). */
  muted?: boolean;
  href?: string;
}

export type ProLine =
  /** Título da entrada à esquerda, links curtos à direita. */
  | { kind: "head"; left: Run[]; right: Run[] }
  /** Linha de metadados em itálico (instituição · período · tecnologias). */
  | { kind: "meta"; runs: Run[] }
  /** Parágrafo justificado. */
  | { kind: "para"; runs: Run[] }
  | { kind: "bullet"; runs: Run[] }
  /** Linha simples, sem justificar (ex.: "Linguagens: …"). */
  | { kind: "plain"; runs: Run[] };

/** Conjunto de linhas que deve, sempre que possível, ficar na mesma página. */
export interface ProItem {
  lines: ProLine[];
}

export interface ProSection {
  key: string;
  title: string;
  items: ProItem[];
}

export interface ProDocument {
  language: string;
  name: string;
  headline: string | null;
  contactLines: Run[][];
  sections: ProSection[];
}

export const PRO_THEME = {
  ink: "#1a1a1a",
  body: "#222222",
  muted: "#555555",
  link: "#0563c1",
  rule: "#555555",
} as const;

const PRIMARY_CONTACTS: ContactField[] = ["location", "phone", "email"];
const LINK_CONTACTS: ContactField[] = ["linkedin", "github", "portfolio", "website"];
const SEP = " · ";

function joinRuns(parts: Run[][], sep: Run): Run[] {
  const out: Run[] = [];
  parts.forEach((p, i) => {
    if (i > 0) out.push({ ...sep });
    out.push(...p);
  });
  return out;
}

function linkRuns(links: { label: string; href: string }[] | undefined): Run[] {
  if (!links?.length) return [];
  return joinRuns(
    links.map((l) => [{ text: l.label, href: l.href, bold: true }]),
    { text: SEP, bold: true },
  );
}

/** "Hackathon Cidade 2026 (três meses, em andamento)" → negrito só fora dos parênteses. */
function splitParenthetical(title: string): [string, string | null] {
  const m = /^(.*\S)\s+(\([^()]+\))$/.exec(title.trim());
  return m ? [m[1]!, m[2]!] : [title, null];
}

function endWithPeriod(s: string): string {
  // "(79/100)" ainda pede ponto final; "…fim.)" ou "…fim.”" já estão pontuados.
  return /[.!?…:;][)"”’\]]*$/.test(s.trim()) ? s.trim() : `${s.trim()}.`;
}

function sameText(a: string, b: string): boolean {
  const n = (x: string) => x.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
  return n(a).includes(n(b));
}

function entryLines(e: ResumeEntry, opts: { section: string }): ProLine[] {
  const lines: ProLine[] = [];
  const left: Run[] = [];
  if (opts.section === "education") {
    left.push({ text: e.titleSuffix ? `${e.title} — ${e.titleSuffix}` : e.title, bold: true });
  } else {
    const main = e.subtitle ? `${e.title} — ${e.subtitle}` : opts.section === "projects" || !e.org ? e.title : `${e.title} — ${e.org}`;
    left.push({ text: main, bold: true });
  }
  if (e.note) left.push({ text: ` (${e.note})`, italic: true, muted: true });
  lines.push({ kind: "head", left, right: linkRuns(e.links) });

  const meta: Run[][] = [];
  if (opts.section === "education") {
    const place = [e.org, e.location].filter(Boolean).join(", ");
    if (place) meta.push([{ text: place }]);
    if (e.status) meta.push([{ text: e.status, bold: true }]);
    if (e.statusDates) meta.push([{ text: e.statusDates }]);
  } else {
    // Quando há projeto no título, a organização vai para os metadados.
    if (e.org && (e.subtitle || opts.section === "projects")) meta.push([{ text: e.org }]);
    if (e.client) meta.push([{ text: e.client }]);
    if (e.location) meta.push([{ text: e.location }]);
    if (e.period) meta.push([{ text: e.period }]);
    if (e.tech?.length) meta.push([{ text: e.tech.join(", ") }]);
  }
  if (meta.length) lines.push({ kind: "meta", runs: joinRuns(meta, { text: SEP }).map((r) => ({ ...r, italic: true, muted: true })) });
  if (e.text) lines.push({ kind: "para", runs: [{ text: e.text }] });
  for (const b of e.bullets) lines.push({ kind: "bullet", runs: [{ text: b }] });
  return lines;
}

/** O título já traz o(s) ano(s) do período ("Congresso XYZ 2024")? Evita "Congresso XYZ 2024 (2024)". */
function yearsInTitle(title: string, period: string): boolean {
  const years = period.match(/\b(?:19|20)\d{2}\b/g);
  return Boolean(years?.length && years.every((y) => title.includes(y)));
}

/** Atividades: uma linha por item — **Título** (observação) — descrição. */
function activityLine(e: ResumeEntry): ProLine {
  const [main, paren] = splitParenthetical(e.title);
  const runs: Run[] = [{ text: main, bold: true }];
  if (paren) runs.push({ text: ` ${paren}` });
  else if (e.period && !yearsInTitle(main, e.period)) runs.push({ text: ` (${e.period})` });
  const detail = e.text ?? (e.bullets.length ? e.bullets.join(" ") : e.org);
  if (detail) runs.push({ text: ` — ${detail}` });
  return { kind: "bullet", runs };
}

/** Certificações agrupadas por emissor quando há mais de uma do mesmo emissor. */
function certificationLines(entries: ResumeEntry[]): ProLine[] {
  const byIssuer = new Map<string, ResumeEntry[]>();
  for (const e of entries) {
    const k = (e.org ?? "").trim().toLowerCase();
    if (!byIssuer.has(k)) byIssuer.set(k, []);
    byIssuer.get(k)!.push(e);
  }
  const lines: ProLine[] = [];
  const done = new Set<string>();
  for (const e of entries) {
    const k = (e.org ?? "").trim().toLowerCase();
    if (done.has(k)) continue;
    const group = byIssuer.get(k)!;
    if (k && group.length > 1) {
      done.add(k);
      const runs: Run[] = [{ text: `${e.org}:`, bold: true }, { text: " " }];
      group.forEach((g, i) => {
        runs.push({ text: g.title });
        if (g.links?.length) runs.push({ text: " " }, ...linkRuns(g.links).map((r) => ({ ...r, bold: false })));
        runs.push({ text: i < group.length - 1 ? "; " : "." });
      });
      lines.push({ kind: "bullet", runs });
      continue;
    }
    const runs: Run[] = [{ text: e.title, bold: true }];
    const detail: string[] = [];
    if (e.org && !sameText(e.title, e.org)) detail.push(e.org);
    if (e.text) detail.push(e.text);
    if (e.period) detail.push(e.period);
    if (detail.length) runs.push({ text: ` — ${endWithPeriod(detail.join(", "))}` });
    else runs.push({ text: "." });
    if (e.links?.length) runs.push({ text: " " }, ...linkRuns(e.links).map((r) => ({ ...r, bold: false })));
    lines.push({ kind: "bullet", runs });
  }
  return lines;
}

function languagesLine(label: string, items: ResumeLanguageItem[]): ProLine {
  return {
    kind: "bullet",
    runs: [
      { text: `${label}:`, bold: true },
      { text: ` ${items.map((i) => `${i.name} (${i.inline ?? i.level})`).join(", ")}.` },
    ],
  };
}

function sectionItems(b: ResumeBlock): ProItem[] {
  switch (b.kind) {
    case "text":
      return [{ lines: [{ kind: "para", runs: [{ text: b.text }] }] }];
    case "skills":
      return [
        {
          lines: b.groups.map((g) => ({
            kind: "plain" as const,
            runs: g.label ? [{ text: `${g.label}:`, bold: true }, { text: ` ${g.items.join(", ")}` }] : [{ text: g.items.join(", ") }],
          })),
        },
      ];
    case "languages":
      return [{ lines: [{ kind: "plain", runs: [{ text: b.items.map((i) => `${i.name} (${i.inline ?? i.level})`).join(", ") }] }] }];
    case "entries": {
      if (b.key === "activities" || b.key === "awards") {
        return [{ lines: b.entries.map((e) => (b.key === "awards" ? certificationLines([e])[0]! : activityLine(e))) }];
      }
      if (b.key === "certifications") {
        const lines = certificationLines(b.entries);
        if (b.languages?.items.length) lines.push(languagesLine(b.languages.label, b.languages.items));
        return [{ lines }];
      }
      return b.entries.map((e) => ({ lines: entryLines(e, { section: b.key }) }));
    }
  }
}

export function professionalLayout(m: ResumeModel): ProDocument {
  const contactRun = (c: ResumeModel["contacts"][number]): Run[] => [c.href && c.field !== "phone" ? { text: c.text, href: c.href } : { text: c.text }];
  const primary = m.contacts.filter((c) => PRIMARY_CONTACTS.includes(c.field));
  const links = m.contacts.filter((c) => LINK_CONTACTS.includes(c.field));
  const other = m.contacts.filter((c) => !PRIMARY_CONTACTS.includes(c.field) && !LINK_CONTACTS.includes(c.field));
  const contactLines = [primary, links, other].filter((g) => g.length).map((g) => joinRuns(g.map(contactRun), { text: SEP }));
  return {
    language: m.language,
    name: m.name,
    headline: m.headline,
    contactLines,
    sections: m.blocks.map((b) => ({ key: b.key, title: b.title, items: sectionItems(b) })).filter((s) => s.items.some((i) => i.lines.length)),
  };
}
