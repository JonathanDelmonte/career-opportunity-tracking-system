"use client";

import type { ReactNode } from "react";
import { ArrowUpRight, Pencil } from "lucide-react";
import type { EntityItem } from "@/modules/profiles/present";
import { SKILL_LEVEL_LABELS, SKILL_STATUS_HELP, SKILL_STATUS_LABELS } from "@/modules/profiles/labels";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Flag } from "@/components/ui/flag";
import { LevelBar, levelText } from "./level-scale";

export interface CardsProps {
  items: EntityItem[];
  icon?: ReactNode;
  onEdit: (item: EntityItem) => void;
}

/** O cartão inteiro abre a edição; o título é o botão de verdade (teclado e leitores de tela). */
function EditButton({ item, onEdit, className }: { item: EntityItem; onEdit: CardsProps["onEdit"]; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => onEdit(item)}
      aria-label={`Editar ${item.title}`}
      className={cn(
        "text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent",
        className,
      )}
    >
      {item.title}
    </button>
  );
}

const EditHint = ({ className }: { className?: string }) => (
  <Pencil className={cn("size-4 shrink-0 text-fg-subtle transition-colors group-hover:text-accent", className)} aria-hidden />
);

const CARD = "surface group relative transition-colors hover:border-white/[0.16] hover:bg-ink-850";

/** Formação, experiências, projetos e certificações. */
export function StoryCards({ items, icon, onEdit }: CardsProps) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id} className={cn(CARD, "flex gap-4 p-4 sm:p-5")}>
          <span className="hidden size-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-fg-muted sm:flex [&_svg]:size-5" aria-hidden>
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="min-w-0 break-words text-[15px] font-medium leading-snug text-fg">
                <EditButton item={item} onEdit={onEdit} />
              </h3>
              {item.badges?.map((b) => (
                <Badge key={b.label} tone={b.tone}>
                  {b.label}
                </Badge>
              ))}
            </div>
            {item.subtitle ? <p className="mt-0.5 text-sm text-fg-muted">{item.subtitle}</p> : null}
            {item.period || item.facts?.length ? (
              <p className="num mt-1 text-[13px] text-fg-subtle">{[item.period, ...(item.facts ?? [])].filter(Boolean).join(" · ")}</p>
            ) : null}
            {item.body ? <p className="mt-3 line-clamp-3 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-fg-muted">{item.body}</p> : null}
            {item.bullets?.length ? (
              <ul className="mt-3 flex max-w-2xl flex-col gap-1.5 text-sm leading-relaxed text-fg-muted">
                {item.bullets.slice(0, 3).map((b, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="mt-[9px] size-1 shrink-0 rounded-full bg-accent/70" aria-hidden />
                    <span className="line-clamp-2 min-w-0">{b}</span>
                  </li>
                ))}
                {item.bullets.length > 3 ? <li className="pl-3.5 text-[13px] text-fg-subtle">e mais {item.bullets.length - 3}</li> : null}
              </ul>
            ) : null}
            {item.chips?.length ? (
              <ul className="mt-3.5 flex flex-wrap gap-1.5">
                {item.chips.slice(0, 10).map((c) => (
                  <li key={c} className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[13px] text-fg-muted">
                    {c}
                  </li>
                ))}
                {item.chips.length > 10 ? <li className="px-1 py-0.5 text-[13px] text-fg-subtle">+{item.chips.length - 10}</li> : null}
              </ul>
            ) : null}
            {item.links?.length ? (
              <p className="mt-3.5 flex flex-wrap gap-x-4 gap-y-1">
                {item.links.map((l) => (
                  <a
                    key={l.href}
                    href={l.href}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="relative z-10 inline-flex items-center gap-1 text-[13px] text-accent underline-offset-2 hover:underline"
                  >
                    {l.label}
                    <ArrowUpRight className="size-3.5" aria-hidden />
                  </a>
                ))}
              </p>
            ) : null}
          </div>
          <EditHint className="mt-1" />
        </li>
      ))}
    </ul>
  );
}

const STATUS_DOT = { PROVEN: "bg-success", PRACTICED: "bg-blue", LEARNING: "bg-warning" } as const;
type SkillStatus = keyof typeof STATUS_DOT;
const STATUSES = Object.keys(STATUS_DOT) as SkillStatus[];

function statusCount(status: SkillStatus, n: number): string {
  const name = SKILL_STATUS_LABELS[status].toLowerCase();
  return `${n} ${n === 1 || status === "LEARNING" ? name : `${name}s`}`;
}

/** Competências em grupos (os mesmos do currículo), com a situação na cor do ponto. */
export function SkillCards({ items, onEdit }: CardsProps) {
  const groups = new Map<string, EntityItem[]>();
  for (const item of items) groups.set(item.subtitle ?? "", [...(groups.get(item.subtitle ?? "") ?? []), item]);
  const used = STATUSES.filter((s) => items.some((i) => i.values.status === s));
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-fg-subtle" aria-label="Legenda">
        {used.map((s) => (
          <li key={s} className="flex items-center gap-2" title={SKILL_STATUS_HELP[s]}>
            <span className={cn("size-2 rounded-full", STATUS_DOT[s])} aria-hidden />
            <span className="num">{statusCount(s, items.filter((i) => i.values.status === s).length)}</span>
          </li>
        ))}
      </ul>
      <div className="surface divide-y divide-line">
        {[...groups].map(([name, list]) => (
          <section key={name} className="grid grid-cols-1 gap-x-6 gap-y-3 p-4 sm:grid-cols-[170px_minmax(0,1fr)] sm:p-5">
            <h3 className="text-sm font-medium text-fg-muted sm:pt-2">{name}</h3>
            <ul className="flex flex-wrap gap-2">
              {list.map((item) => {
                const status = item.values.status as SkillStatus;
                const level = item.values.level as keyof typeof SKILL_LEVEL_LABELS | null;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onEdit(item)}
                      aria-label={`Editar ${item.title}: ${item.facts?.join(", ").toLowerCase()}`}
                      className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-ink-850 px-3 py-1 text-left text-sm text-fg transition-colors hover:border-white/30 hover:bg-ink-750 sm:min-h-9"
                    >
                      <span className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[status])} aria-hidden />
                      <span>
                        {item.title}
                        {level ? <span className="ml-2 text-[13px] text-fg-subtle">{SKILL_LEVEL_LABELS[level]}</span> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

export function LanguageCards({ items, onEdit }: CardsProps) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {items.map((item) => {
        const level = levelText(String(item.values.level));
        return (
          <li key={item.id} className={cn(CARD, "p-4 sm:p-5")}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-[15px] font-medium text-fg">
                <EditButton item={item} onEdit={onEdit} />
              </h3>
              <EditHint className="mt-0.5" />
            </div>
            <p className="mt-0.5 text-sm text-fg-muted">
              {level.code ? <span className="num font-medium text-fg">{level.code}</span> : null}
              {level.code ? " · " : ""}
              {level.name}
            </p>
            <LevelBar level={String(item.values.level)} className="mt-3.5" />
            {item.subtitle ? <p className="mt-3 text-[13px] text-fg-subtle">Certificado: {item.subtitle}</p> : null}
            {item.body ? <p className="mt-1 text-[13px] text-fg-subtle">{item.body}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Nacionalidades e vistos: a bandeira identifica antes do texto. */
export function FlagCards({ items, onEdit }: CardsProps) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <li key={item.id} className={cn(CARD, "flex items-center gap-4 p-4")}>
          <Flag code={String(item.values.countryCode)} size="lg" className="size-12" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-[15px] font-medium text-fg">
                <EditButton item={item} onEdit={onEdit} />
              </h3>
              {item.badges?.map((b) => (
                <Badge key={b.label} tone={b.tone}>
                  {b.label}
                </Badge>
              ))}
            </div>
            <p className="text-sm text-fg-muted">{item.subtitle}</p>
            {item.period || item.facts?.length ? <p className="num mt-0.5 text-[13px] text-fg-subtle">{[item.period, ...(item.facts ?? [])].filter(Boolean).join(" · ")}</p> : null}
            {item.body ? <p className="mt-0.5 text-[13px] text-fg-subtle">{item.body}</p> : null}
          </div>
          <EditHint />
        </li>
      ))}
    </ul>
  );
}

export function NoteCards({ items, onEdit }: CardsProps) {
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {items.map((item) => (
        <li key={item.id} className={cn(CARD, "flex flex-col p-4 sm:p-5", !item.values.isActive && "opacity-70")}>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="text-[15px] font-medium leading-snug text-fg">
                  <EditButton item={item} onEdit={onEdit} />
                </h3>
                {item.badges?.map((b) => (
                  <Badge key={b.label} tone={b.tone}>
                    {b.label}
                  </Badge>
                ))}
              </div>
              <p className="mt-0.5 text-[13px] text-fg-subtle">{item.facts?.join(" · ")}</p>
            </div>
            <EditHint className="mt-0.5" />
          </div>
          <p className="mt-3 line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-fg-muted">{item.body}</p>
        </li>
      ))}
    </ul>
  );
}
