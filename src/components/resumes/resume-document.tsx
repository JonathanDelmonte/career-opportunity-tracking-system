// Pré-visualização HTML do currículo — espelha os modelos de PDF (mesma estrutura e hierarquia).
// Componente puro (sem hooks): serve ao servidor e ao cliente.
import localFont from "next/font/local";
import type { ResumeBlock, ResumeModel } from "@/modules/resumes/model";
import type { ResumeTemplateKey } from "@/modules/resumes/config";
import { PRO_THEME, professionalLayout, type ProLine, type Run } from "@/modules/resumes/professional";
import { cn } from "@/lib/utils";

export type ResumeTemplate = ResumeTemplateKey;

// Mesma fonte do PDF (Carlito, métricas da Calibri), carregada só onde a pré-visualização aparece. Primeiro o recorte
// latino, com menos de 40 KB por estilo; a fonte inteira só é baixada quando o texto tem outras letras, como as gregas.
const latin = localFont({
  src: [
    { path: "../../../assets/fonts/curriculo-web/Regular.woff2", weight: "400", style: "normal" },
    { path: "../../../assets/fonts/curriculo-web/Bold.woff2", weight: "700", style: "normal" },
    { path: "../../../assets/fonts/curriculo-web/Italic.woff2", weight: "400", style: "italic" },
    { path: "../../../assets/fonts/curriculo-web/BoldItalic.woff2", weight: "700", style: "italic" },
  ],
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--font-curriculo",
  // A mesma lista do recorte (assets/fonts/curriculo-web/gerar.py).
  declarations: [{ prop: "unicode-range", value: "U+20-7E, U+A0-17F, U+218-21B, U+2010-2015, U+2018-201E, U+2020-2022, U+2026, U+202F, U+2039-203A, U+20AC, U+2122, U+2190-2193, U+2212" }],
});
const complete = localFont({
  src: [
    { path: "../../../assets/fonts/carlito/Carlito-Regular.ttf", weight: "400", style: "normal" },
    { path: "../../../assets/fonts/carlito/Carlito-Bold.ttf", weight: "700", style: "normal" },
    { path: "../../../assets/fonts/carlito/Carlito-Italic.ttf", weight: "400", style: "italic" },
    { path: "../../../assets/fonts/carlito/Carlito-BoldItalic.ttf", weight: "700", style: "italic" },
  ],
  display: "swap",
  preload: false,
  variable: "--font-curriculo-completa",
});

function Entries({ block, modern }: { block: Extract<ResumeBlock, { kind: "entries" }>; modern: boolean }) {
  return (
    <div className="flex flex-col gap-[11px]">
      {block.entries.map((e) => (
        <article key={e.id} className="break-inside-avoid">
          <div className="flex items-baseline justify-between gap-4">
            <h4 className="text-[12.5px] font-semibold text-[#111418]">
              {e.subtitle ? `${e.title} — ${e.subtitle}` : e.title}
              {e.note ? <span className="font-normal text-[#5b6470]"> ({e.note})</span> : null}
            </h4>
            {e.period ? <span className="shrink-0 text-[11px] text-[#5b6470] tabular-nums">{e.period}</span> : null}
          </div>
          {e.org || e.client || e.location ? (
            <p className={cn("text-[11.5px]", modern ? "text-[#0e6f7d]" : "text-[#3a414a]")}>
              {[e.org, e.client, e.location].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          {e.tech?.length ? <p className="text-[11px] italic text-[#5b6470]">{e.tech.join(", ")}</p> : null}
          {e.text ? <p className="mt-[3px] whitespace-pre-line text-[11.5px] leading-[1.5] text-[#2b3138]">{e.text}</p> : null}
          {e.bullets.length ? (
            <ul className="mt-[3px] flex list-disc flex-col gap-[1px] pl-[15px] text-[11.5px] leading-[1.5] text-[#2b3138] marker:text-[#8a929c]">
              {e.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          ) : null}
          {e.extra ? <p className="mt-[2px] text-[10.5px] text-[#5b6470]">{e.extra}</p> : null}
        </article>
      ))}
    </div>
  );
}

function Block({ block, modern }: { block: ResumeBlock; modern: boolean }) {
  return (
    <section className="break-inside-avoid-page">
      <h3
        className={cn(
          "mb-[8px] text-[10.5px] font-semibold uppercase tracking-[0.12em]",
          modern ? "flex items-center gap-2 text-[#0e6f7d]" : "border-b border-[#d9dde2] pb-[4px] text-[#111418]",
        )}
      >
        {modern ? <span aria-hidden className="inline-block h-[10px] w-[3px] rounded-full bg-[#0e9aab]" /> : null}
        {block.title}
      </h3>
      {block.kind === "text" ? <p className="whitespace-pre-line text-[11.5px] leading-[1.55] text-[#2b3138]">{block.text}</p> : null}
      {block.kind === "entries" ? <Entries block={block} modern={modern} /> : null}
      {block.kind === "entries" && block.languages ? (
        <p className="mt-[8px] text-[11.5px] leading-[1.5] text-[#2b3138]">
          <span className="font-semibold text-[#111418]">{block.languages.label}: </span>
          {block.languages.items.map((l) => `${l.name} (${l.level})`).join(" · ")}
        </p>
      ) : null}
      {block.kind === "skills" ? (
        <div className="flex flex-col gap-[4px] text-[11.5px] leading-[1.5] text-[#2b3138]">
          {block.groups.map((g, i) => (
            <p key={i}>
              {g.label ? <span className="font-semibold text-[#111418]">{g.label}: </span> : null}
              {g.items.join(", ")}
            </p>
          ))}
        </div>
      ) : null}
      {block.kind === "languages" ? (
        <p className="text-[11.5px] leading-[1.5] text-[#2b3138]">
          {block.items.map((l, i) => (
            <span key={l.id}>
              <span className="font-semibold text-[#111418]">{l.name}</span> ({l.level}){i < block.items.length - 1 ? " · " : ""}
            </span>
          ))}
        </p>
      ) : null}
    </section>
  );
}

// ───────────────────────── Modelo Profissional ─────────────────────────
// Medidas em px = pt × 4/3 (A4 a 96 dpi), as mesmas do PDF.

function RunSpan({ run }: { run: Run }) {
  const cls = cn(run.bold && "font-bold", run.italic && "italic");
  const style = run.href ? { color: PRO_THEME.link } : run.muted ? { color: PRO_THEME.muted } : undefined;
  return run.href ? (
    <a href={run.href} className={cls} style={style} target="_blank" rel="noopener noreferrer">
      {run.text}
    </a>
  ) : (
    <span className={cls} style={style}>
      {run.text}
    </span>
  );
}

function RunsView({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((r, i) => (
        <RunSpan key={i} run={r} />
      ))}
    </>
  );
}

function ProLineView({ line }: { line: ProLine }) {
  switch (line.kind) {
    case "head":
      return (
        <div className="flex items-start justify-between gap-4">
          <h4 className="text-[13.3px] font-bold" style={{ color: PRO_THEME.ink }}>
            <RunsView runs={line.left} />
          </h4>
          {line.right.length ? (
            <span className="shrink-0 text-[11.7px] font-bold">
              <RunsView runs={line.right} />
            </span>
          ) : null}
        </div>
      );
    case "meta":
      return (
        <p className="mt-[1px] text-[11.7px] italic" style={{ color: PRO_THEME.muted }}>
          <RunsView runs={line.runs} />
        </p>
      );
    case "para":
      return (
        <p className="text-justify">
          <RunsView runs={line.runs} />
        </p>
      );
    case "plain":
      return (
        <p className="mb-[1.6px]">
          <RunsView runs={line.runs} />
        </p>
      );
    case "bullet":
      return (
        <div className="mt-[1.6px] flex pl-[8px]">
          <span className="w-[12px] shrink-0" aria-hidden>
            •
          </span>
          <p className="flex-1 text-justify">
            <RunsView runs={line.runs} />
          </p>
        </div>
      );
  }
}

function ProfessionalDocument({ model }: { model: ResumeModel }) {
  const doc = professionalLayout(model);
  return (
    <div
      lang={model.language}
      className={cn(latin.variable, complete.variable, "font-[family-name:var(--font-curriculo),var(--font-curriculo-completa)] mx-auto min-h-[1123px] w-[794px] bg-white px-[50.7px] py-[40px] text-[12.8px] leading-[1.3] shadow-[0_1px_2px_rgba(0,0,0,0.4),0_12px_40px_rgba(0,0,0,0.35)]")}
      style={{ color: PRO_THEME.body }}
    >
      <header>
        <h2 className="text-[29.3px] font-bold uppercase leading-[1.1] tracking-[0.27px]" style={{ color: PRO_THEME.ink }}>
          {doc.name || "Seu nome"}
        </h2>
        {doc.headline ? (
          <p className="mt-[5px] text-[11.7px] font-bold uppercase leading-[1.2] tracking-[1px]" style={{ color: PRO_THEME.muted }}>
            {doc.headline}
          </p>
        ) : null}
        {doc.contactLines.length ? (
          <div className="mt-[8px] text-[11.7px] leading-[1.35]" style={{ color: PRO_THEME.muted }}>
            {doc.contactLines.map((runs, i) => (
              <p key={i}>
                <RunsView runs={runs} />
              </p>
            ))}
          </div>
        ) : null}
      </header>
      {doc.sections.map((sec) => (
        <section key={sec.key} className="mt-[12px]">
          <h3
            className="mb-[6.7px] border-b-[1.07px] pb-[2.7px] text-[12.8px] font-bold uppercase leading-[1.2] tracking-[1.2px]"
            style={{ color: PRO_THEME.ink, borderColor: PRO_THEME.rule }}
          >
            {sec.title}
          </h3>
          {sec.items.map((it, i) => (
            <div key={i} className={cn(i > 0 && "mt-[6px]")}>
              {it.lines.map((l, j) => (
                <ProLineView key={j} line={l} />
              ))}
            </div>
          ))}
        </section>
      ))}
      {doc.sections.length === 0 ? (
        <p className="py-16 text-center text-[12px] text-[#8a929c]">Nenhuma seção com conteúdo. Preencha o perfil para montar o currículo.</p>
      ) : null}
    </div>
  );
}

export function ResumeDocument({ model, template }: { model: ResumeModel; template: ResumeTemplate }) {
  if (template === "PROFESSIONAL") return <ProfessionalDocument model={model} />;
  const modern = template === "MODERN";
  return (
    <div
      lang={model.language}
      className="mx-auto min-h-[1123px] w-[794px] bg-white px-[54px] py-[50px] font-sans text-[#111418] shadow-[0_1px_2px_rgba(0,0,0,0.4),0_12px_40px_rgba(0,0,0,0.35)]"
    >
      <header className={cn("mb-[18px]", modern ? "border-l-[3px] border-[#0e9aab] pl-[14px]" : "text-center")}>
        <h2 className={cn("font-semibold tracking-[-0.01em] text-[#0b0d10]", modern ? "text-[26px]" : "text-[24px]")}>{model.name || "Seu nome"}</h2>
        {model.headline ? <p className={cn("mt-[2px] text-[13px]", modern ? "text-[#0e6f7d]" : "text-[#3a414a]")}>{model.headline}</p> : null}
        {model.contacts.length ? (
          <p className={cn("mt-[6px] flex flex-wrap gap-x-[10px] gap-y-[2px] text-[10.5px] text-[#4a525c]", !modern && "justify-center")}>
            {model.contacts.map((c, i) => (
              <span key={i}>{c.text}</span>
            ))}
          </p>
        ) : null}
      </header>
      <div className="flex flex-col gap-[16px]">
        {model.blocks.map((b) => (
          <Block key={b.key} block={b} modern={modern} />
        ))}
        {model.blocks.length === 0 ? (
          <p className="py-16 text-center text-[12px] text-[#8a929c]">Nenhuma seção com conteúdo. Preencha o perfil para montar o currículo.</p>
        ) : null}
      </div>
    </div>
  );
}
