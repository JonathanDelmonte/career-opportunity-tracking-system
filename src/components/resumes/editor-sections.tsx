"use client";

import { useState, type ReactNode } from "react";
import Link from "@/components/ui/link";
import { ChevronDown, Eye, EyeOff } from "lucide-react";
import { SECTION_LABELS_PT, SECTION_TITLE_MAX, type ResumeConfig, type ResumeSection, type SkillGrouping } from "@/modules/resumes/config";
import { dict } from "@/modules/resumes/i18n";
import { sectionItems, type ResumeSource } from "@/modules/resumes/model";
import { cn, pluralize } from "@/lib/utils";
import { ChoiceGroup, Switch } from "@/components/ui/choice";
import { Field, Input } from "@/components/ui/field";
import { SortableList } from "@/components/ui/sortable";

export interface PanelProps {
  source: ResumeSource;
  config: ResumeConfig;
  language: string;
  profileId: string;
  onChange: (patch: Partial<ResumeConfig>) => void;
}

const iconButton = "inline-flex size-10 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.06] hover:text-fg sm:size-9 [&_svg]:size-4";

const GROUPINGS: { value: SkillGrouping; label: string }[] = [
  { value: "group", label: "Grupos do perfil" },
  { value: "category", label: "Tipo" },
  { value: "status", label: "Comprovação" },
  { value: "none", label: "Sem grupos" },
];

function VisibilityToggle({ label, visible, onToggle }: { label: string; visible: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={visible}
      aria-label={`Mostrar ${label} no currículo`}
      title={visible ? "Aparece no currículo. Clique para esconder" : "Escondido. Clique para mostrar"}
      onClick={onToggle}
      className={cn(iconButton, visible ? "text-fg-muted" : "text-fg-subtle")}
    >
      {visible ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
    </button>
  );
}

/** Ordem, visibilidade e título de cada seção, com os itens do perfil dentro. */
export function SectionsPanel({ source, config, language, profileId, onChange }: PanelProps) {
  const [open, setOpen] = useState<ResumeSection | null>(null);
  const items = sectionItems(source, config);
  const titles = dict(language);
  const hidden = new Set(config.hiddenItems);

  const hasContent = (key: ResumeSection) => (key === "summary" ? Boolean(config.summary?.trim() || source.personal?.summary) : items[key].length > 0);
  const filled = config.sections.filter((s) => hasContent(s.key));
  const empty = config.sections.filter((s) => !hasContent(s.key));
  // Idiomas viram uma linha dentro de Certificações quando as duas seções aparecem.
  const canMerge = items.certifications.some((i) => !hidden.has(i.id)) && config.sections.some((s) => s.key === "certifications" && s.visible);
  const merged = config.layout.mergeLanguages && canMerge;

  const toggleItem = (id: string) => onChange({ hiddenItems: hidden.has(id) ? config.hiddenItems.filter((h) => h !== id) : [...config.hiddenItems, id] });
  const rename = (key: ResumeSection, title: string) => onChange({ titles: { ...config.titles, [key]: title } });

  const summaryOf = (key: ResumeSection, visible: boolean) => {
    if (!visible) return "Escondida";
    if (key === "summary") return "O texto fica na aba Textos";
    if (key === "languages" && merged) return "Dentro de Certificações";
    const off = items[key].filter((i) => hidden.has(i.id)).length;
    return [pluralize(items[key].length, "item", "itens"), off ? pluralize(off, "escondido", "escondidos") : null].filter(Boolean).join(" · ");
  };

  const options = (key: ResumeSection): ReactNode => {
    if (key === "skills")
      return (
        <>
          <Field label="Juntar por" htmlFor="sk-group" group>
            <ChoiceGroup
              id="sk-group"
              label="Juntar competências por"
              options={GROUPINGS}
              value={config.skills.groupBy}
              onChange={(v) => onChange({ skills: { ...config.skills, groupBy: v as SkillGrouping } })}
            />
          </Field>
          <Switch label="Mostrar o nível" checked={config.skills.showLevels} onChange={(showLevels) => onChange({ skills: { ...config.skills, showLevels } })} />
          {source.skills.some((s) => s.status === "LEARNING") ? (
            <Switch
              label="Incluir as em desenvolvimento"
              help="Ficam num grupo separado, com esse nome."
              checked={config.skills.includeLearning}
              onChange={(includeLearning) => onChange({ skills: { ...config.skills, includeLearning } })}
            />
          ) : null}
        </>
      );
    if (key === "languages" && canMerge)
      return (
        <Switch
          label="Mostrar dentro de Certificações"
          help="Vira uma linha no fim dela e economiza espaço."
          checked={config.layout.mergeLanguages}
          onChange={(mergeLanguages) => onChange({ layout: { ...config.layout, mergeLanguages } })}
        />
      );
    return null;
  };

  if (!filled.length)
    return <p className="rounded-xl border border-dashed border-white/[0.14] px-5 py-8 text-center text-sm leading-relaxed text-fg-subtle">As seções aparecem aqui quando o perfil tiver conteúdo.</p>;

  return (
    <>
      <p className="mb-3 text-[13px] leading-snug text-fg-subtle">Arraste para mudar a ordem. O olho mostra ou esconde.</p>
      <SortableList
        items={filled}
        itemKey={(s) => s.key}
        itemLabel={(s) => SECTION_LABELS_PT[s.key]}
        onReorder={(next) => {
          // As vazias guardam o lugar delas: quando o perfil tiver conteúdo, aparecem onde estavam.
          const queue = [...next];
          onChange({ sections: config.sections.map((s) => (hasContent(s.key) ? queue.shift()! : s)) });
        }}
        className="flex flex-col gap-2"
      >
        {({ key, visible }, handle) => {
          const expanded = open === key;
          const label = SECTION_LABELS_PT[key];
          const standard = key === "certifications" && merged && config.sections.some((s) => s.key === "languages" && s.visible) && items.languages.some((i) => !hidden.has(i.id)) ? titles.certsAndLanguages : titles.sections[key];
          return (
            <div className={cn("rounded-xl border bg-ink-850 transition-colors", expanded ? "border-white/[0.16]" : "border-line-strong")}>
              <div className="flex items-center gap-0.5 py-1.5 pl-1 pr-1.5">
                {handle}
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : key)}
                  className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 pl-1.5 pr-2 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm", visible ? "font-medium text-fg" : "text-fg-subtle")}>{config.titles[key]?.trim() || label}</span>
                    <span className="num block truncate text-[13px] text-fg-subtle">{summaryOf(key, visible)}</span>
                  </span>
                  <ChevronDown className={cn("size-4 shrink-0 text-fg-subtle transition-transform group-hover:text-fg", expanded && "rotate-180")} aria-hidden />
                </button>
                <VisibilityToggle label={label} visible={visible} onToggle={() => onChange({ sections: config.sections.map((s) => (s.key === key ? { ...s, visible: !visible } : s)) })} />
              </div>
              {expanded ? (
                <div className="flex animate-fade-in flex-col gap-4 border-t border-line p-3.5">
                  {items[key].length ? (
                    <SortableList
                      items={items[key]}
                      itemKey={(i) => i.id}
                      itemLabel={(i) => i.label}
                      onReorder={(next) => onChange({ itemOrder: { ...config.itemOrder, [key]: next.map((i) => i.id) } })}
                      className="-mx-2 flex flex-col"
                    >
                      {(item, grip) => {
                        const shown = !hidden.has(item.id);
                        return (
                          <div className="flex items-center rounded-xl bg-ink-850">
                            {grip}
                            <span className={cn("min-w-0 flex-1 py-1 pl-1", !shown && "opacity-55")}>
                              <span className={cn("line-clamp-2 text-[13px] leading-snug text-fg", !shown && "line-through")}>{item.label}</span>
                              {item.detail ? <span className="block truncate text-[13px] leading-snug text-fg-subtle">{item.detail}</span> : null}
                            </span>
                            <VisibilityToggle label={item.label} visible={shown} onToggle={() => toggleItem(item.id)} />
                          </div>
                        );
                      }}
                    </SortableList>
                  ) : null}
                  {options(key)}
                  <Field label="Título no currículo" htmlFor={`title-${key}`}>
                    <Input id={`title-${key}`} value={config.titles[key] ?? ""} placeholder={standard} maxLength={SECTION_TITLE_MAX} autoComplete="off" onChange={(e) => rename(key, e.target.value)} />
                  </Field>
                </div>
              ) : null}
            </div>
          );
        }}
      </SortableList>
      {empty.length ? (
        <p className="mt-4 text-[13px] leading-relaxed text-fg-subtle">
          Ainda sem conteúdo no perfil: {empty.map((s) => SECTION_LABELS_PT[s.key].toLowerCase()).join(", ")}.{" "}
          <Link href={`/perfis/${profileId}`} className="text-accent underline-offset-2 hover:underline">
            Completar o perfil
          </Link>
        </p>
      ) : null}
    </>
  );
}
