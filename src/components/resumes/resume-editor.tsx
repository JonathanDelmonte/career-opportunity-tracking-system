"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileDown,
  History,
  RotateCcw,
  Save,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { buildResumeModel, sectionItems, type ResumeSource } from "@/modules/resumes/model";
import {
  CONTACT_FIELDS,
  CONTACT_LABELS,
  RESUME_TEMPLATES,
  SECTION_LABELS_PT,
  SECTION_TITLE_MAX,
  TEMPLATE_INFO,
  normalizeResumeConfig,
  type ContactField,
  type ResumeConfig,
  type ResumeSection,
  type ResumeTemplateKey,
} from "@/modules/resumes/config";
import { dict } from "@/modules/resumes/i18n";
import { deleteVersionAction, restoreVersionAction, snapshotResumeAction, updateResumeAction } from "@/modules/resumes/actions";
import { RESUME_LOCALES } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { ResumeDocument } from "./resume-document";
import { ScaledPaper } from "./scaled-paper";

export interface EditorResume {
  id: string;
  title: string;
  kind: "MASTER" | "VARIANT" | "TAILORED";
  language: string;
  template: ResumeTemplateKey;
  targetArea: string | null;
  config: unknown;
}

export interface EditorVersion {
  id: string;
  number: number;
  label: string | null;
  origin: "MANUAL_SNAPSHOT" | "EXPORT" | "AI_TAILORED";
  /** Data já formatada no servidor (evita divergência de formatação entre servidor e navegador). */
  createdAtLabel: string;
}

const SENSITIVE: ContactField[] = ["age", "birthDate", "nationality", "workAuthorization"];
const ORIGIN_LABEL = { MANUAL_SNAPSHOT: "Salva manualmente", EXPORT: "Exportação", AI_TAILORED: "Personalizada (IA)" } as const;

function move<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length) return arr;
  const copy = [...arr];
  const [x] = copy.splice(from, 1);
  copy.splice(to, 0, x!);
  return copy;
}

function Disclosure({ title, children, defaultOpen = false }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="group border-b border-line last:border-b-0" open={defaultOpen || undefined}>
      <summary className="flex cursor-pointer items-center justify-between px-5 py-3.5 text-sm font-medium text-fg hover:bg-white/[0.02]">
        {title}
        <ChevronDown className="size-4 text-fg-subtle transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="px-5 pb-5">{children}</div>
    </details>
  );
}

function ItemList({
  section,
  items,
  config,
  setConfig,
}: {
  section: ResumeSection;
  items: { id: string; label: string }[];
  config: ResumeConfig;
  setConfig: (c: ResumeConfig) => void;
}) {
  const order = config.itemOrder[section] ?? [];
  const idx = new Map(order.map((id, i) => [id, i]));
  const sorted = items
    .map((it, i) => ({ it, rank: idx.get(it.id) ?? 1_000_000 + i }))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.it);
  const hidden = new Set(config.hiddenItems);
  if (!items.length) return <p className="py-2 text-xs text-fg-subtle">Sem itens no perfil.</p>;
  return (
    <ul className="mt-1 flex flex-col gap-0.5">
      {sorted.map((it, i) => {
        const isHidden = hidden.has(it.id);
        return (
          <li key={it.id} className="flex items-center gap-1 rounded-md py-0.5 pl-2 hover:bg-white/[0.03]">
            <span className={cn("min-w-0 flex-1 truncate text-xs", isHidden ? "text-fg-subtle line-through" : "text-fg-muted")}>{it.label}</span>
            <button
              type="button"
              aria-label={isHidden ? `Mostrar ${it.label}` : `Ocultar ${it.label}`}
              onClick={() =>
                setConfig({
                  ...config,
                  hiddenItems: isHidden ? config.hiddenItems.filter((h) => h !== it.id) : [...config.hiddenItems, it.id],
                })
              }
              className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:bg-white/[0.06] hover:text-fg"
            >
              {isHidden ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
            </button>
            <button
              type="button"
              aria-label={`Mover ${it.label} para cima`}
              disabled={i === 0}
              onClick={() => setConfig({ ...config, itemOrder: { ...config.itemOrder, [section]: move(sorted, i, i - 1).map((x) => x.id) } })}
              className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:bg-white/[0.06] hover:text-fg disabled:opacity-30"
            >
              <ArrowUp className="size-3.5" aria-hidden />
            </button>
            <button
              type="button"
              aria-label={`Mover ${it.label} para baixo`}
              disabled={i === sorted.length - 1}
              onClick={() => setConfig({ ...config, itemOrder: { ...config.itemOrder, [section]: move(sorted, i, i + 1).map((x) => x.id) } })}
              className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:bg-white/[0.06] hover:text-fg disabled:opacity-30"
            >
              <ArrowDown className="size-3.5" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function ResumeEditor({
  resume,
  source,
  versions,
  profileId,
}: {
  resume: EditorResume;
  source: ResumeSource;
  versions: EditorVersion[];
  profileId: string;
}) {
  const initial = useMemo(
    () => ({
      title: resume.title,
      language: resume.language,
      template: resume.template,
      targetArea: resume.targetArea ?? "",
      config: normalizeResumeConfig(resume.config),
    }),
    [resume],
  );
  const [title, setTitle] = useState(initial.title);
  const [language, setLanguage] = useState(initial.language);
  const [template, setTemplate] = useState(initial.template);
  const [targetArea, setTargetArea] = useState(initial.targetArea);
  const [config, setConfig] = useState<ResumeConfig>(initial.config);

  // Quando os dados salvos mudam no servidor (salvar, restaurar versão), sincroniza o estado local.
  const initialKey = JSON.stringify(initial);
  const [syncedKey, setSyncedKey] = useState(initialKey);
  if (initialKey !== syncedKey) {
    setSyncedKey(initialKey);
    setTitle(initial.title);
    setLanguage(initial.language);
    setTemplate(initial.template);
    setTargetArea(initial.targetArea);
    setConfig(initial.config);
  }
  const [openSection, setOpenSection] = useState<ResumeSection | null>(null);
  const [state, action] = useActionState(updateResumeAction, undefined);
  const [snapState, snapAction] = useActionState(snapshotResumeAction, undefined);

  const items = useMemo(() => sectionItems(source), [source]);
  const sectionDict = dict(language);
  const model = useMemo(() => buildResumeModel(source, config, language), [source, config, language]);
  const dirty =
    JSON.stringify({ t: title.trim(), language, template, a: targetArea.trim(), c: config }) !==
    JSON.stringify({ t: initial.title, language: initial.language, template: initial.template, a: initial.targetArea, c: initial.config });

  const base = `/api/v1/resumes/${resume.id}/export`;
  const per = source.personal;

  return (
    <div className="grid gap-6 xl:grid-cols-[400px_minmax(0,1fr)]">
      {/* ── Controles ── */}
      <div className="flex min-w-0 flex-col gap-6">
        <form action={action} className="surface overflow-hidden">
          <input type="hidden" name="resumeId" value={resume.id} />
          <input type="hidden" name="title" value={title} />
          <input type="hidden" name="language" value={language} />
          <input type="hidden" name="template" value={template} />
          <input type="hidden" name="targetArea" value={targetArea} />
          <input type="hidden" name="config" value={JSON.stringify(config)} />

          <Disclosure title="Geral" defaultOpen>
            <div className="flex flex-col gap-4">
              <Field label="Título interno" htmlFor="r-title" error={state && !state.ok ? state.fieldErrors?.title : undefined}>
                <Input id="r-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Idioma" htmlFor="r-lang">
                  <Select id="r-lang" value={language} onChange={(e) => setLanguage(e.target.value)}>
                    {RESUME_LOCALES.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Área-alvo" htmlFor="r-area">
                  <Input id="r-area" value={targetArea} onChange={(e) => setTargetArea(e.target.value)} placeholder="Ex.: Front-end" maxLength={100} />
                </Field>
              </div>
              <fieldset>
                <legend className="mb-2 text-[13px] font-medium text-fg-muted">Modelo</legend>
                <div className="flex flex-col gap-2">
                  {RESUME_TEMPLATES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTemplate(value)}
                      aria-pressed={template === value}
                      className={cn(
                        "rounded-lg border px-3 py-2.5 text-left transition-colors",
                        template === value ? "border-accent/50 bg-accent/[0.06]" : "border-line-strong hover:border-white/20",
                      )}
                    >
                      <span className="block text-[13px] font-medium text-fg">{TEMPLATE_INFO[value].label}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-fg-subtle">{TEMPLATE_INFO[value].description}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
          </Disclosure>

          <Disclosure title="Título e resumo">
            <div className="flex flex-col gap-4">
              <p className="text-xs leading-relaxed text-fg-subtle">
                Em branco, usa o texto do perfil (e a tradução para o idioma escolhido, quando houver). Escreva aqui apenas para adaptar este currículo.
              </p>
              <Field label="Título profissional" htmlFor="r-headline">
                <Input
                  id="r-headline"
                  value={config.headline ?? ""}
                  placeholder={per?.headline ?? "—"}
                  onChange={(e) => setConfig({ ...config, headline: e.target.value || null })}
                  maxLength={160}
                />
              </Field>
              <Field label="Resumo" htmlFor="r-summary">
                <Textarea
                  id="r-summary"
                  rows={6}
                  value={config.summary ?? ""}
                  placeholder={per?.summary ?? "—"}
                  onChange={(e) => setConfig({ ...config, summary: e.target.value || null })}
                  maxLength={2500}
                />
              </Field>
            </div>
          </Disclosure>

          <Disclosure title="Seções e itens">
            <ul className="flex flex-col gap-1">
              {config.sections.map((s, i) => {
                const list = items[s.key] ?? [];
                const countable = s.key !== "summary";
                const defaultTitle =
                  s.key === "certifications" && config.layout.mergeLanguages ? sectionDict.certsAndLanguages : sectionDict.sections[s.key];
                return (
                  <li key={s.key} className="rounded-lg border border-line">
                    <div className="flex items-center gap-1 py-1 pl-2.5 pr-1">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={s.visible}
                          onChange={() =>
                            setConfig({ ...config, sections: config.sections.map((x) => (x.key === s.key ? { ...x, visible: !x.visible } : x)) })
                          }
                          className="size-4 shrink-0 cursor-pointer appearance-none rounded border border-line-strong bg-ink-850 checked:border-accent checked:bg-accent checkbox-tick"
                        />
                        <span className={cn("truncate text-[13px]", s.visible ? "text-fg" : "text-fg-subtle")}>
                          {config.titles[s.key] ?? SECTION_LABELS_PT[s.key]}
                        </span>
                        {countable ? <span className="text-[11px] text-fg-subtle num">{list.length}</span> : null}
                      </label>
                      <button
                        type="button"
                        onClick={() => setOpenSection(openSection === s.key ? null : s.key)}
                        aria-expanded={openSection === s.key}
                        className="rounded px-1.5 text-[11px] text-fg-subtle hover:text-fg"
                      >
                        {openSection === s.key ? "Fechar" : "Editar"}
                      </button>
                      <button
                        type="button"
                        aria-label={`Mover ${SECTION_LABELS_PT[s.key]} para cima`}
                        disabled={i === 0}
                        onClick={() => setConfig({ ...config, sections: move(config.sections, i, i - 1) })}
                        className="inline-flex size-7 items-center justify-center rounded text-fg-subtle hover:bg-white/[0.06] hover:text-fg disabled:opacity-30"
                      >
                        <ArrowUp className="size-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={`Mover ${SECTION_LABELS_PT[s.key]} para baixo`}
                        disabled={i === config.sections.length - 1}
                        onClick={() => setConfig({ ...config, sections: move(config.sections, i, i + 1) })}
                        className="inline-flex size-7 items-center justify-center rounded text-fg-subtle hover:bg-white/[0.06] hover:text-fg disabled:opacity-30"
                      >
                        <ArrowDown className="size-3.5" aria-hidden />
                      </button>
                    </div>
                    {openSection === s.key ? (
                      <div className="flex flex-col gap-2 border-t border-line px-2.5 pb-2 pt-2.5">
                        <Field label="Título no currículo" htmlFor={`r-title-${s.key}`}>
                          <Input
                            id={`r-title-${s.key}`}
                            value={config.titles[s.key] ?? ""}
                            placeholder={defaultTitle}
                            maxLength={SECTION_TITLE_MAX}
                            onChange={(e) => {
                              const titles = { ...config.titles };
                              if (e.target.value.trim()) titles[s.key] = e.target.value;
                              else delete titles[s.key];
                              setConfig({ ...config, titles });
                            }}
                          />
                        </Field>
                        {countable ? <ItemList section={s.key} items={list} config={config} setConfig={setConfig} /> : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Disclosure>

          <Disclosure title="Dados de contato exibidos">
            <div className="flex flex-col gap-2.5">
              {CONTACT_FIELDS.map((f) => (
                <Checkbox
                  key={f}
                  label={CONTACT_LABELS[f]}
                  help={SENSITIVE.includes(f) ? "Dado pessoal sensível ou desnecessário na maioria das vagas — inclua só quando exigido." : undefined}
                  checked={config.contact[f]}
                  onChange={() => setConfig({ ...config, contact: { ...config.contact, [f]: !config.contact[f] } })}
                />
              ))}
            </div>
          </Disclosure>

          <Disclosure title="Competências">
            <div className="flex flex-col gap-3">
              <Field label="Agrupar por" htmlFor="r-group">
                <Select
                  id="r-group"
                  value={config.skills.groupBy}
                  onChange={(e) => setConfig({ ...config, skills: { ...config.skills, groupBy: e.target.value as ResumeConfig["skills"]["groupBy"] } })}
                >
                  <option value="group">Grupos do perfil (ex.: Linguagens, Front-end)</option>
                  <option value="category">Categoria</option>
                  <option value="status">Comprovação</option>
                  <option value="none">Sem agrupamento</option>
                </Select>
              </Field>
              <Checkbox
                label="Mostrar nível"
                checked={config.skills.showLevels}
                onChange={() => setConfig({ ...config, skills: { ...config.skills, showLevels: !config.skills.showLevels } })}
              />
              <Checkbox
                label="Incluir competências em desenvolvimento"
                help="Aparecem sempre em grupo próprio, identificadas como em desenvolvimento — nunca como domínio."
                checked={config.skills.includeLearning}
                onChange={() => setConfig({ ...config, skills: { ...config.skills, includeLearning: !config.skills.includeLearning } })}
              />
            </div>
          </Disclosure>

          <Disclosure title="Formato">
            <div className="flex flex-col gap-3">
              <Field label="Datas" htmlFor="r-dates">
                <Select
                  id="r-dates"
                  value={config.layout.dateStyle}
                  onChange={(e) => setConfig({ ...config, layout: { ...config.layout, dateStyle: e.target.value as ResumeConfig["layout"]["dateStyle"] } })}
                >
                  <option value="month">Mês e ano (jan. 2024 – presente)</option>
                  <option value="year">Somente o ano (2024 – presente)</option>
                </Select>
              </Field>
              <Checkbox
                label="Idiomas dentro de Certificações"
                help="Uma linha “Idiomas: …” no fim da seção, que passa a se chamar “Certificações & idiomas”."
                checked={config.layout.mergeLanguages}
                onChange={() => setConfig({ ...config, layout: { ...config.layout, mergeLanguages: !config.layout.mergeLanguages } })}
              />
            </div>
          </Disclosure>

          <div className="flex flex-wrap items-center gap-2 border-t border-line bg-ink-850/60 px-5 py-3.5">
            <SubmitButton size="sm" pendingLabel="Salvando…" disabled={!dirty}>
              <Save aria-hidden /> Salvar
            </SubmitButton>
            {dirty ? <span className="text-xs text-warning">Alterações não salvas</span> : <span className="text-xs text-fg-subtle">Tudo salvo</span>}
            <FormMessage state={state} className="w-full" />
          </div>
        </form>

        {/* ── Versões ── */}
        <section className="surface">
          <div className="flex items-center gap-2 border-b border-line px-5 py-3.5">
            <History className="size-4 text-fg-subtle" aria-hidden />
            <h2 className="text-sm font-semibold text-fg">Versões</h2>
            <span className="text-xs text-fg-subtle num">{versions.length}</span>
          </div>
          <form action={snapAction} className="flex flex-wrap items-end gap-2 border-b border-line px-5 py-4">
            <input type="hidden" name="resumeId" value={resume.id} />
            <Field label="Salvar versão atual" htmlFor="snap-label" className="min-w-0 flex-1">
              <Input id="snap-label" name="label" placeholder="Rótulo opcional — ex.: enviado à empresa X" maxLength={80} />
            </Field>
            <SubmitButton size="sm" variant="secondary" pendingLabel="Salvando…" disabled={dirty} title={dirty ? "Salve as alterações primeiro" : undefined}>
              Salvar versão
            </SubmitButton>
            <FormMessage state={snapState} className="w-full" />
          </form>
          {versions.length ? (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto scrollbar-thin">
              {versions.map((v) => (
                <li key={v.id} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="w-8 shrink-0 text-xs font-medium text-fg-muted num">v{v.number}</span>
                  <span className="min-w-0 flex-1">
                    <Link href={`/curriculos/${resume.id}/versoes/${v.id}`} className="block truncate text-[13px] text-fg hover:text-accent">
                      {v.label ?? ORIGIN_LABEL[v.origin]}
                    </Link>
                    <span className="block text-[11px] text-fg-subtle">{v.createdAtLabel}</span>
                  </span>
                  <a href={`${base}?format=pdf&version=${v.id}`} className="text-[11px] text-fg-subtle hover:text-fg" aria-label={`Baixar PDF da versão ${v.number}`}>
                    PDF
                  </a>
                  <a href={`${base}?format=docx&version=${v.id}`} className="text-[11px] text-fg-subtle hover:text-fg" aria-label={`Baixar DOCX da versão ${v.number}`}>
                    DOCX
                  </a>
                  <form action={restoreVersionAction}>
                    <input type="hidden" name="resumeId" value={resume.id} />
                    <input type="hidden" name="versionId" value={v.id} />
                    <button type="submit" title="Restaurar configuração desta versão" aria-label={`Restaurar versão ${v.number}`} className="inline-flex size-7 items-center justify-center rounded text-fg-subtle hover:bg-white/[0.06] hover:text-fg">
                      <RotateCcw className="size-3.5" aria-hidden />
                    </button>
                  </form>
                  <form action={deleteVersionAction}>
                    <input type="hidden" name="resumeId" value={resume.id} />
                    <input type="hidden" name="versionId" value={v.id} />
                    <ConfirmSubmit icon={<Trash2 aria-hidden />} confirmLabel="Excluir?" className="px-2">
                      <span className="sr-only">Excluir versão {v.number}</span>
                    </ConfirmSubmit>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-xs text-fg-subtle">Nenhuma versão ainda. Exportar ou salvar uma versão registra um retrato imutável do currículo.</p>
          )}
        </section>
      </div>

      {/* ── Pré-visualização ── */}
      <div className="min-w-0">
        <div className="sticky top-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-fg-subtle">
              Pré-visualização · {RESUME_LOCALES.find((l) => l.value === language)?.label} · {TEMPLATE_INFO[template].label}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {dirty ? (
                <span className="text-xs text-fg-subtle">Salve para exportar</span>
              ) : (
                <>
                  <a href={`${base}?format=pdf&inline=1`} target="_blank" rel="noopener" className={buttonClass("ghost", "sm")}>
                    <Eye aria-hidden /> Ver PDF
                  </a>
                  <a href={`${base}?format=docx`} className={buttonClass("secondary", "sm")}>
                    <FileDown aria-hidden /> DOCX
                  </a>
                  <a href={`${base}?format=pdf`} className={buttonClass("primary", "sm")}>
                    <Download aria-hidden /> PDF
                  </a>
                </>
              )}
            </div>
          </div>
          {model.warnings.length ? (
            <ul className="flex flex-col gap-1.5">
              {model.warnings.map((w, i) => (
                <li key={i} className="flex gap-2 rounded-lg border border-warning/25 bg-warning/[0.06] px-3 py-2 text-xs leading-relaxed text-fg-muted">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
                  <span>
                    {w}{" "}
                    {w.includes("tradução") ? (
                      <Link href={`/perfis/${profileId}`} className="text-fg underline underline-offset-2">
                        Adicionar traduções no perfil
                      </Link>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="max-h-[calc(100dvh-9rem)] overflow-y-auto rounded-xl border border-line bg-ink-800 p-4 scrollbar-thin sm:p-6">
            <ScaledPaper>
              <ResumeDocument model={model} template={template} />
            </ScaledPaper>
          </div>
          <p className="text-[11px] text-fg-subtle">
            O conteúdo vem do perfil — para corrigir uma informação, edite-a no perfil e ela se atualiza em todos os currículos.
          </p>
        </div>
      </div>
    </div>
  );
}
