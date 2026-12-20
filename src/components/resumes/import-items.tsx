"use client";

import type { ReactNode } from "react";
import { Check, CircleHelp, Pencil, Plus, TriangleAlert } from "lucide-react";
import { COLLECTIONS } from "@/modules/profiles/fields";
import { SKILL_CATEGORY_LABELS } from "@/modules/profiles/labels";
import { describeItem } from "@/modules/resumes/import/describe";
import type { ImportItem, ImportPersonal, PersonalImportField } from "@/modules/resumes/import/items";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { chipClass } from "@/components/ui/choice";
import { LevelBar } from "@/components/profiles/level-scale";
import { KIND_ICON } from "@/components/profiles/sections";

export interface Draft extends ImportItem {
  /** Enquanto estiver em "Já estavam no perfil", nunca está selecionado. */
  selected: boolean;
  /** Recusado pelo servidor por um motivo que não é de um campo. */
  failure?: string;
}

export interface PersonalDraft extends ImportPersonal {
  selected: boolean;
  error?: string;
}

export const PERSONAL_LABELS: Record<PersonalImportField, string> = {
  fullName: "Nome completo",
  contactEmail: "E-mail",
  phone: "Telefone",
  linkedinUrl: "LinkedIn",
  githubUrl: "GitHub",
  websiteUrl: "Site",
  city: "Cidade",
  state: "Estado",
  headline: "Título profissional",
  summary: "Resumo",
};

const isBlank = (v: unknown) => v == null || v === "" || (Array.isArray(v) && v.length === 0);

/** "Falta: início e término" ou, se o campo está preenchido, o que há de errado com ele. */
export function problemOf(d: Draft): string | null {
  const names = Object.keys(d.errors ?? {}).map((k) => k.split(".")[0]!);
  if (!names.length) return d.failure ?? null;
  const label = (name: string) => COLLECTIONS[d.kind].fields.find((f) => f.name === name)?.label ?? name;
  const missing = [...new Set(names)].filter((n) => isBlank(d.data[n])).map((n) => label(n).toLowerCase());
  if (missing.length) return `Falta: ${missing.length > 1 ? `${missing.slice(0, -1).join(", ")} e ` : ""}${missing.at(-1)}`;
  return `${label(names[0]!)}: ${Object.values(d.errors!)[0]![0]}`;
}

const OVERLAY = "text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent";

function Tick({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-lg border transition-colors",
        on ? "border-accent bg-accent text-ink-950" : "border-white/25 bg-ink-850 group-hover:border-white/50",
      )}
    >
      {on ? <Check className="size-4" strokeWidth={3} /> : null}
    </span>
  );
}

/**
 * Um item lido do arquivo. Tocar no cartão inclui ou tira; "Editar" abre os campos. Se falta algo
 * obrigatório, o cartão inteiro leva aos campos: não há o que incluir ainda.
 */
export function ImportCard({ draft, onToggle, onEdit }: { draft: Draft; onToggle: () => void; onEdit: () => void }) {
  const s = describeItem(draft.kind, draft.data);
  const title = s.title || "Sem título";
  const blocked = Boolean(draft.errors);
  const problem = problemOf(draft);
  const off = !draft.selected && !blocked;
  const level = draft.kind === "language" && draft.data.level ? String(draft.data.level) : null;
  return (
    <li
      className={cn(
        "surface group relative flex gap-3.5 p-4 transition-colors hover:bg-ink-850",
        problem ? "border-warning/30 hover:border-warning/50" : draft.selected ? "border-accent/25 hover:border-accent/45" : "hover:border-white/[0.18]",
      )}
    >
      {blocked ? (
        <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-dashed border-warning/60 text-warning">
          <TriangleAlert className="size-3.5" />
        </span>
      ) : (
        <Tick on={draft.selected} />
      )}
      <div className="min-w-0 flex-1">
        <div className={cn("transition-opacity", off && "opacity-65")}>
          <h4 className="break-words text-[15px] font-medium leading-6 text-fg">
            {blocked ? (
              <button type="button" onClick={onEdit} aria-label={`Completar ${title}`} className={cn(OVERLAY, "after:rounded-2xl")}>
                {title}
              </button>
            ) : (
              <button type="button" role="checkbox" aria-checked={draft.selected} onClick={onToggle} className={cn(OVERLAY, "after:rounded-2xl")}>
                {title}
              </button>
            )}
          </h4>
          {s.subtitle ? <p className="break-words text-sm text-fg-muted">{s.subtitle}</p> : null}
          {s.facts ? <p className="num mt-0.5 break-words text-[13px] text-fg-subtle">{s.facts}</p> : null}
          {level ? <LevelBar level={level} className="mt-3 max-w-64" /> : null}
          {s.body ? <p className="mt-2.5 line-clamp-2 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-fg-muted">{s.body}</p> : null}
          {s.bullets.length ? (
            <ul className="mt-2.5 flex max-w-2xl flex-col gap-1 text-sm leading-relaxed text-fg-muted">
              {s.bullets.slice(0, 2).map((b, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="mt-[9px] size-1 shrink-0 rounded-full bg-accent/70" aria-hidden />
                  <span className="line-clamp-2 min-w-0">{b}</span>
                </li>
              ))}
              {s.bullets.length > 2 ? <li className="pl-3.5 text-[13px] text-fg-subtle">e mais {s.bullets.length - 2}</li> : null}
            </ul>
          ) : null}
          {s.chips.length ? <p className="mt-2.5 break-words text-[13px] text-fg-subtle">{s.chips.join(" · ")}</p> : null}
        </div>
        {draft.notes.map((note) => (
          <p key={note} className="mt-2.5 flex gap-2 text-[13px] leading-snug text-warning">
            <CircleHelp className="mt-px size-4 shrink-0" aria-hidden /> {note}
          </p>
        ))}
        {problem ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2.5">
            <p className="min-w-0 flex-1 basis-40 text-sm text-warning">{problem}</p>
            <span aria-hidden className={buttonClass("secondary", "sm", "border-warning/40 text-warning")}>
              {blocked ? "Completar" : "Ver"}
            </span>
          </div>
        ) : null}
      </div>
      {blocked ? null : (
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Editar ${title}`}
          className="relative z-10 -mr-2 -mt-2 inline-flex size-10 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg text-[13px] text-fg-muted transition-colors hover:bg-white/[0.07] hover:text-fg sm:w-auto sm:px-3"
        >
          <Pencil className="size-4" aria-hidden /> <span className="max-sm:hidden">Editar</span>
        </button>
      )}
    </li>
  );
}

/** Competências como no currículo: em grupos, cada uma ligada ou desligada com um toque. */
export function ImportSkills({ drafts, onToggle }: { drafts: Draft[]; onToggle: (d: Draft) => void }) {
  const groups = new Map<string, Draft[]>();
  for (const d of drafts) {
    const name = String(d.data.group || SKILL_CATEGORY_LABELS[d.data.category as keyof typeof SKILL_CATEGORY_LABELS]);
    groups.set(name, [...(groups.get(name) ?? []), d]);
  }
  return (
    <div className="surface divide-y divide-line">
      {[...groups].map(([name, list]) => (
        <div key={name} role="group" aria-label={name} className="p-4 sm:px-5">
          {groups.size > 1 ? <p className="mb-2.5 text-[13px] font-medium text-fg-muted">{name}</p> : null}
          <div className="flex flex-wrap gap-2">
            {list.map((d) => (
              <button key={d.key} type="button" aria-pressed={d.selected} onClick={() => onToggle(d)} className={chipClass(d.selected)}>
                {d.selected ? <Check className="size-3.5 text-accent" aria-hidden /> : <Plus className="size-3.5 text-fg-subtle" aria-hidden />}
                {String(d.data.name)}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** O que o perfil já tem. Competências e idiomas não se repetem; o resto pode ser outro item parecido. */
export function ImportKnown({ drafts, onInclude }: { drafts: Draft[]; onInclude: (d: Draft) => void }) {
  const names = (["skill", "language"] as const).map((kind) => ({ kind, list: drafts.filter((d) => d.kind === kind).map((d) => describeItem(kind, d.data).title) }));
  return (
    <ul className="-my-2 divide-y divide-line">
      {drafts
        .filter((d) => d.kind !== "skill" && d.kind !== "language")
        .map((d) => {
          const s = describeItem(d.kind, d.data);
          const Icon = KIND_ICON[d.kind];
          return (
            <li key={d.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              <p className="min-w-0 flex-1 basis-44 break-words text-sm text-fg">
                {s.title} <span className="text-fg-subtle">{s.subtitle}</span>
              </p>
              <button type="button" onClick={() => onInclude(d)} aria-label={`Incluir mesmo assim: ${s.title}`} className="min-h-8 rounded text-[13px] text-accent underline-offset-2 hover:underline max-sm:ml-7">
                Incluir mesmo assim
              </button>
            </li>
          );
        })}
      {names.map(({ kind, list }) => {
        const Icon = KIND_ICON[kind];
        return list.length ? (
          <li key={kind} className="flex gap-3 py-2.5">
            <Icon className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
            <p className="min-w-0 break-words text-sm leading-relaxed text-fg">{list.join(", ")}</p>
          </li>
        ) : null;
      })}
    </ul>
  );
}

function Current({ draft }: { draft: PersonalDraft }) {
  if (!draft.current) return null;
  return (
    <p className={cn("mt-0.5 line-clamp-2 break-words text-[13px]", draft.selected ? "text-warning" : "text-fg-subtle")}>
      {draft.selected ? "Vai substituir" : "No perfil hoje"}: {draft.current}
    </p>
  );
}

/** Nome, contatos e resumo. O que já existe no perfil só muda se a pessoa marcar. */
export function ImportPersonalRows({ rows, onToggle }: { rows: PersonalDraft[]; onToggle: (field: PersonalImportField) => void }): ReactNode {
  return (
    <ul className="surface divide-y divide-line">
      {rows.map((r) => (
        <li key={r.field} className="group relative flex gap-3.5 px-4 py-3 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-white/[0.02]">
          <Tick on={r.selected} />
          <div className={cn("grid min-w-0 flex-1 gap-x-4 transition-opacity sm:grid-cols-[140px_minmax(0,1fr)]", !r.selected && "opacity-65")}>
            <button type="button" role="checkbox" aria-checked={r.selected} onClick={() => onToggle(r.field)} className={cn(OVERLAY, "self-start text-[13px] leading-6 text-fg-subtle after:rounded-2xl")}>
              {PERSONAL_LABELS[r.field]}
            </button>
            <div className="min-w-0">
              <p className={cn("break-words text-sm leading-6 text-fg", r.field === "summary" && "line-clamp-4 whitespace-pre-line")}>{r.value}</p>
              <Current draft={r} />
              {r.error ? <p className="mt-0.5 text-[13px] text-danger">{r.error}</p> : null}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
