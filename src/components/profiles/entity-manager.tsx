"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Plus, Sparkles } from "lucide-react";
import { COLLECTIONS, type CollectionKind } from "@/modules/profiles/fields";
import type { EntityItem } from "@/modules/profiles/present";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { FlagCards, LanguageCards, NoteCards, SkillCards, StoryCards, type CardsProps } from "./entity-cards";
import { ItemDrawer, type SkillOption } from "./item-drawer";
import { SectionHeader } from "./section-header";
import { KIND_ICON } from "./sections";

const CARDS: Record<CollectionKind, (props: CardsProps) => ReactNode> = {
  education: StoryCards,
  experience: StoryCards,
  project: StoryCards,
  certification: StoryCards,
  skill: SkillCards,
  language: LanguageCards,
  nationality: FlagCards,
  workAuthorization: FlagCards,
  instruction: NoteCards,
};

export interface Template {
  label: string;
  values: Record<string, unknown>;
}

export function EntityManager({
  kind,
  profileId,
  items,
  skills = [],
  translationLangs = [],
  templates = [],
  secondary,
}: {
  kind: CollectionKind;
  profileId: string;
  items: EntityItem[];
  skills?: SkillOption[];
  translationLangs?: string[];
  /** Modelos prontos para começar (ex.: instruções). */
  templates?: Template[];
  secondary?: boolean;
}) {
  const spec = COLLECTIONS[kind];
  const toast = useToast();
  // Guarda o item, e não só o id: ao excluir, ele sai da lista antes de o painel avisar que terminou.
  const [open, setOpen] = useState<{ item: EntityItem | null } | null>(null);
  // Um cartão excluído não existe mais para receber o foco de volta: ele vai para o título da seção.
  const finished = useRef(false);
  useEffect(() => {
    if (open || !finished.current) return;
    finished.current = false;
    if (document.activeElement === document.body) document.getElementById(`h-${kind}`)?.focus();
  }, [open, kind]);

  const Cards = CARDS[kind];
  const Icon = KIND_ICON[kind];
  const icon = <Icon />;
  const add = (item: EntityItem | null = null) => setOpen({ item });

  // Ao lado do título, "Adicionar" basta; no estado vazio, o botão diz o quê.
  const addButton = (text: string) => (
    <Button variant={secondary ? "secondary" : "accent"} onClick={() => add()} aria-label={spec.addLabel}>
      <Plus aria-hidden /> {text}
    </Button>
  );

  return (
    <section aria-labelledby={`h-${kind}`}>
      <SectionHeader id={`h-${kind}`} icon={icon} title={spec.title} description={spec.description} action={items.length ? addButton("Adicionar") : undefined} secondary={secondary} />

      {items.length ? (
        <Cards items={items} icon={icon} onEdit={add} />
      ) : (
        <div className={secondary ? "rounded-2xl border border-dashed border-white/[0.12] px-6 py-7 text-center" : "rounded-2xl border border-dashed border-white/[0.14] px-6 py-12 text-center"}>
          <p className="text-[15px] font-medium text-fg">{spec.emptyText}</p>
          {secondary ? null : <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-fg-subtle">Comece por um item. Dá para editar e completar depois.</p>}
          <div className="mt-5">{addButton(spec.addLabel)}</div>
        </div>
      )}

      {templates.length ? (
        <div className="mt-8">
          <h3 className="flex items-center gap-2 text-sm font-medium text-fg-muted">
            <Sparkles className="size-4 text-accent" aria-hidden /> Começar de um modelo
          </h3>
          <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {templates.map((t) => (
              <li key={t.label}>
                <button
                  type="button"
                  onClick={() => add({ id: "", title: "", values: t.values })}
                  className="flex h-full w-full flex-col rounded-xl border border-line-strong p-4 text-left transition-colors hover:border-accent/50 hover:bg-white/[0.03]"
                >
                  <span className="block text-sm font-medium text-fg">{t.label}</span>
                  <span className="mt-1 line-clamp-2 block text-[13px] leading-relaxed text-fg-subtle">{String(t.values.content ?? "")}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {open ? (
        <ItemDrawer
          kind={kind}
          profileId={profileId}
          item={open.item}
          skills={skills}
          translationLangs={translationLangs}
          icon={icon}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null);
            toast.show(message);
            finished.current = true;
          }}
        />
      ) : null}
      {toast.view}
    </section>
  );
}
