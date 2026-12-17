// Pré-visualização HTML do currículo — espelha os modelos de PDF (mesma estrutura e hierarquia).
// Componente puro (sem hooks): serve ao servidor e ao cliente.
import type { ResumeBlock, ResumeModel } from "@/modules/resumes/model";
import { cn } from "@/lib/utils";

export type ResumeTemplate = "CLASSIC" | "MODERN";

function Entries({ block, modern }: { block: Extract<ResumeBlock, { kind: "entries" }>; modern: boolean }) {
  return (
    <div className="flex flex-col gap-[11px]">
      {block.entries.map((e) => (
        <article key={e.id} className="break-inside-avoid">
          <div className="flex items-baseline justify-between gap-4">
            <h4 className="text-[12.5px] font-semibold text-[#111418]">{e.title}</h4>
            {e.period ? <span className="shrink-0 text-[11px] text-[#5b6470] tabular-nums">{e.period}</span> : null}
          </div>
          {e.org || e.location ? (
            <p className={cn("text-[11.5px]", modern ? "text-[#0e6f7d]" : "text-[#3a414a]")}>
              {[e.org, e.location].filter(Boolean).join(" · ")}
            </p>
          ) : null}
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

export function ResumeDocument({ model, template }: { model: ResumeModel; template: ResumeTemplate }) {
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
