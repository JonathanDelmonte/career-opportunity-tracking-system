"use client";

import { startTransition, useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { FileText, TriangleAlert, Upload, CheckCircle2, ChevronDown, Loader2 } from "lucide-react";
import type { FieldErrors } from "@/lib/forms";
import { languageName, languageOptions } from "@/lib/languages";
import { cn } from "@/lib/utils";
import {
  CERTIFICATION_KIND_LABELS,
  EDUCATION_LEVEL_LABELS,
  EDUCATION_STATUS_LABELS,
  EXPERIENCE_TYPE_LABELS,
  LANGUAGE_LEVEL_LABELS,
  PROJECT_KIND_LABELS,
  SKILL_CATEGORY_LABELS,
  WORK_MODE_LABELS,
} from "@/modules/profiles/labels";
import { applyResumeImportAction, parseResumeImportAction, type ImportReviewData } from "@/modules/resumes/import/actions";
import type { ImportKind, PersonalImportField } from "@/modules/resumes/import/apply";
import { fold } from "@/modules/resumes/import/dates";
import { importKey } from "@/modules/resumes/import/keys";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { Notice, Panel } from "@/components/ui/layout";
import { useFileSizeLimit, type UploadLimit } from "@/components/ui/file-limit";

// ───────────────────────── Envio ─────────────────────────

export function ImportWizard({
  profiles,
  defaultProfileId,
  limit,
}: {
  profiles: { id: string; label: string }[];
  defaultProfileId: string;
  limit: UploadLimit;
}) {
  const [state, action] = useActionState(parseResumeImportAction, undefined);
  const size = useFileSizeLimit(limit);
  const review = state?.ok ? state.data : undefined;

  return (
    <div className="flex flex-col gap-6">
      <Panel
        title="1. Arquivo"
        description={`PDF com texto selecionável ou DOCX, até ${limit.label}. A leitura é feita no servidor do Farol, sem envio a serviços externos.`}
      >
        <form action={action} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
            <Field label="Perfil de destino" htmlFor="imp-profile">
              <Select id="imp-profile" name="profileId" defaultValue={defaultProfileId}>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Currículo" htmlFor="imp-file" error={size.error ? [size.error] : !state?.ok ? state?.fieldErrors?.file : undefined}>
              <Input
                id="imp-file"
                name="file"
                type="file"
                required
                onChange={size.onChange}
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-white/[0.08] file:px-2.5 file:py-1 file:text-[13px] file:text-fg"
              />
            </Field>
          </div>
          <Checkbox
            name="keepOriginal"
            defaultChecked
            label="Guardar o arquivo original em Documentos"
            help="Fica criptografado e pode ser excluído a qualquer momento."
          />
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton pendingLabel="Lendo arquivo…" disabled={Boolean(size.error)}>
              <Upload aria-hidden /> Ler currículo
            </SubmitButton>
            {!state?.ok ? <FormMessage state={state} /> : null}
          </div>
        </form>
      </Panel>

      {review && state?.nonce ? <Review key={state.nonce} data={review} /> : null}
    </div>
  );
}

// ───────────────────────── Revisão ─────────────────────────

type Data = Record<string, string | boolean>;
interface Draft {
  key: string;
  kind: ImportKind;
  selected: boolean;
  data: Data;
  source?: string;
  notes: string[];
  error?: string;
  fieldErrors?: FieldErrors;
}

const PERSONAL_LABELS: Record<PersonalImportField, string> = {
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

function buildDrafts(d: ImportReviewData): Draft[] {
  const out: Draft[] = [];
  const p = d.parsed;
  const approx = "Datas aproximadas: só o ano estava no arquivo";
  const existing = new Set(d.existingKeys);
  const dup = "Parece já existir no perfil";
  p.experiences.forEach((e, i) => {
    const isDup = existing.has(importKey.experience(e.title, e.organization, e.startDate));
    out.push({
      key: `exp-${i}`,
      kind: "experience",
      selected: Boolean(e.title && e.organization && e.startDate) && !isDup,
      data: {
        type: e.type, workMode: e.workMode, title: e.title, organization: e.organization, projectName: e.projectName, client: e.client,
        location: e.location, startDate: e.startDate, endDate: e.endDate, isCurrent: e.isCurrent, description: e.description,
        highlights: e.highlights.join("\n"), technologies: e.technologies.join(", "), url: e.url, repositoryUrl: e.repositoryUrl,
      },
      source: e.source,
      notes: [...(isDup ? [dup] : []), ...(e.approximateDates ? [approx] : [])],
    });
  });
  p.education.forEach((e, i) => {
    const isDup = existing.has(importKey.education(e.institution, e.course));
    out.push({
      key: `edu-${i}`,
      kind: "education",
      selected: Boolean(e.institution) && !isDup,
      data: {
        level: e.level, status: e.status, institution: e.institution, degree: e.degree, course: e.course, currentPeriod: e.currentPeriod,
        city: e.city, state: e.state, startDate: e.startDate, endDate: e.endDate, description: e.description, highlights: e.highlights.join("\n"),
      },
      source: e.source,
      notes: [...(isDup ? [dup] : []), ...(e.approximateDates ? [approx] : [])],
    });
  });
  p.projects.forEach((e, i) => {
    const isDup = existing.has(importKey.project(e.name));
    out.push({
      key: `prj-${i}`,
      kind: "project",
      selected: Boolean(e.name) && !isDup,
      data: {
        kind: e.kind, name: e.name, role: e.role, url: e.url, repositoryUrl: e.repositoryUrl, isLive: e.isLive,
        technologies: e.technologies.join(", "), startDate: e.startDate, endDate: e.endDate, isOngoing: e.isOngoing,
        description: e.description, highlights: e.highlights.join("\n"),
      },
      source: e.source,
      notes: [...(isDup ? [dup] : []), ...(e.approximateDates ? [approx] : [])],
    });
  });
  p.certifications.forEach((e, i) => {
    const isDup = existing.has(importKey.certification(e.name, e.issuer));
    out.push({
      key: `crt-${i}`,
      kind: "certification",
      selected: Boolean(e.name && e.issuer) && !isDup,
      data: {
        kind: e.kind, name: e.name, issuer: e.issuer, issueDate: e.issueDate,
        workloadHours: e.workloadHours ? String(e.workloadHours) : "", credentialUrl: e.credentialUrl, description: e.description,
      },
      source: e.source,
      notes: [...(isDup ? [dup] : []), ...(e.approximateDates ? ["Data aproximada: só o ano estava no arquivo"] : [])],
    });
  });
  p.skills.forEach((s, i) => {
    const exists = d.existingSkills.includes(fold(s.name));
    out.push({
      key: `skl-${i}`,
      kind: "skill",
      selected: !exists,
      data: { name: s.name, category: s.category, status: s.status, group: s.group },
      notes: exists ? ["Já existe no perfil"] : [],
    });
  });
  p.languages.forEach((l, i) => {
    const exists = d.existingLanguages.includes(l.language);
    out.push({
      key: `lng-${i}`,
      kind: "language",
      selected: !exists && l.level !== "",
      data: { language: l.language, level: l.level },
      source: l.source,
      notes: [
        ...(exists ? ["Já existe no perfil"] : []),
        ...(l.levelSource === "estimated" ? [`Nível estimado a partir de “${l.source}”`] : []),
        ...(l.levelSource === "missing" ? ["Nível não informado no arquivo — escolha antes de aplicar"] : []),
      ],
    });
  });
  return out;
}

function toPayloadData(d: Draft): Record<string, unknown> {
  const data: Record<string, unknown> = { ...d.data };
  if (typeof data.highlights === "string")
    data.highlights = data.highlights
      .split("\n")
      .map((s) => s.replace(/^\s*[-•*]\s*/, "").trim())
      .filter(Boolean)
      .slice(0, 25);
  if (typeof data.technologies === "string") {
    const seen = new Set<string>();
    data.technologies = data.technologies
      .split(/[,;\n]/)
      .map((t) => t.trim().slice(0, 60))
      .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
      .slice(0, 30);
  }
  if (d.kind === "certification") {
    const h = String(data.workloadHours ?? "").trim();
    data.workloadHours = h ? Number(h) : null;
  }
  if (d.kind === "experience" && data.isCurrent) data.endDate = "";
  if (d.kind === "project" && data.isOngoing) data.endDate = "";
  return data;
}

const SECTIONS: { kind: ImportKind; title: string; empty: string }[] = [
  { kind: "experience", title: "Experiências", empty: "Nenhuma experiência reconhecida." },
  { kind: "education", title: "Formação", empty: "Nenhuma formação reconhecida." },
  { kind: "project", title: "Projetos", empty: "Nenhum projeto reconhecido." },
  { kind: "certification", title: "Cursos, certificações e prêmios", empty: "Nenhum curso ou certificação reconhecido." },
  { kind: "skill", title: "Competências", empty: "Nenhuma competência reconhecida." },
  { kind: "language", title: "Idiomas", empty: "Nenhum idioma reconhecido." },
];

function Review({ data }: { data: ImportReviewData }) {
  const [drafts, setDrafts] = useState<Draft[]>(() => buildDrafts(data));
  const [personal, setPersonal] = useState(() =>
    (Object.keys(PERSONAL_LABELS) as PersonalImportField[])
      .map((f) => ({ field: f, value: data.parsed.personal[f] ?? "", current: data.current[f] ?? "" }))
      .filter((r) => r.value)
      .map((r) => ({ ...r, apply: !r.current && Boolean(r.value), done: false })),
  );
  const [state, action, applying] = useActionState(applyResumeImportAction, undefined);
  const [handled, setHandled] = useState<number | undefined>(undefined);
  const [personalError, setPersonalError] = useState<{ message: string; fieldErrors?: FieldErrors } | null>(null);

  // Incorpora o resultado da aplicação: remove os itens gravados e mostra os erros dos demais.
  if (state?.nonce && state.nonce !== handled) {
    setHandled(state.nonce);
    const res = state.data;
    if (res) {
      setDrafts((ds) =>
        ds
          .filter((d) => !res.applied.includes(d.key))
          .map((d) => {
            const f = res.failed.find((x) => x.key === d.key);
            return { ...d, error: f?.message, fieldErrors: f?.fieldErrors };
          }),
      );
      setPersonal((rows) => rows.map((r) => (res.personalApplied.includes(r.field) ? { ...r, done: true, apply: false, current: r.value } : r)));
      setPersonalError(res.personalError);
    }
  }

  const selectedItems = drafts.filter((d) => d.selected);
  const selectedPersonal = personal.filter((r) => r.apply && !r.done);
  const payload = useMemo(
    () =>
      JSON.stringify({
        profileId: data.profileId,
        personal: Object.fromEntries(selectedPersonal.map((r) => [r.field, r.value])),
        items: selectedItems.map((d) => ({ key: d.key, kind: d.kind, data: toPayloadData(d) })),
      }),
    [data.profileId, selectedItems, selectedPersonal],
  );
  const update = (key: string, patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...(typeof patch === "function" ? patch(d) : patch) } : d)));
  const setField = (key: string, name: string, value: string | boolean) =>
    update(key, (d) => ({ data: { ...d.data, [name]: value } }));

  const p = data.parsed;
  const total = selectedItems.length + selectedPersonal.length;
  const remaining = drafts.length + personal.filter((r) => !r.done).length;

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        // Envio por transição (e não por `action`): evita que o React redefina o formulário
        // e desfaça o estado das caixas de seleção controladas após a aplicação.
        e.preventDefault();
        const fd = new FormData();
        fd.set("payload", payload);
        startTransition(() => action(fd));
      }}
    >
      <Panel title="2. Revisão" description="Nada foi salvo no perfil ainda. Ajuste o que for preciso, desmarque o que não quiser e aplique.">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-muted">
            <FileText className="size-4 text-fg-subtle" aria-hidden />
            <span className="text-fg">{data.fileName}</span>
            <Badge>{data.fileType.toUpperCase()}</Badge>
            {data.pages ? <Badge>{data.pages === 1 ? "1 página" : `${data.pages} páginas`}</Badge> : null}
            {p.detectedLanguage ? <Badge tone="blue">Idioma: {languageName(p.detectedLanguage)}</Badge> : null}
            {data.documentId ? <Badge tone="success">Original guardado em Documentos</Badge> : null}
          </div>
          <p className="text-xs text-fg-subtle">
            Seções reconhecidas: {p.sectionsFound.length ? p.sectionsFound.map((s) => SECTION_NAMES[s]).join(", ") : "nenhuma"} · {p.lineCount} linhas lidas.
            Leitura automática por regras (sem IA nesta fase): confira cada item.
          </p>
          {p.warnings.length ? (
            <Notice tone="warning" icon={<TriangleAlert />} title="Pontos de atenção">
              <ul className="list-disc space-y-1 pl-4">
                {p.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </Notice>
          ) : null}
          {p.detectedLanguage && p.detectedLanguage !== "pt" ? (
            <Notice tone="neutral">
              O arquivo parece estar em {languageName(p.detectedLanguage).toLowerCase()}. Os textos serão gravados como estão; traduções podem ser
              adicionadas depois em cada item.
            </Notice>
          ) : null}
        </div>
      </Panel>

      {personal.length ? (
        <Panel title="Dados pessoais" description="Marcado por padrão apenas o que ainda está vazio no perfil. Para substituir um valor existente, marque a caixa.">
          {personalError ? <p className="mb-3 text-[13px] text-danger">{personalError.message}</p> : null}
          <ul className="divide-y divide-line">
            {personal.map((r, i) => (
              <li key={r.field} className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[170px_minmax(0,1fr)] sm:items-start">
                <Checkbox
                  checked={r.apply}
                  disabled={r.done}
                  onChange={(e) => {
                    const apply = e.currentTarget.checked;
                    setPersonal((rows) => rows.map((x, j) => (j === i ? { ...x, apply } : x)));
                  }}
                  label={PERSONAL_LABELS[r.field]}
                />
                <div className="min-w-0">
                  {r.field === "summary" ? (
                    <Textarea
                      aria-label={PERSONAL_LABELS[r.field]}
                      rows={4}
                      value={r.value}
                      disabled={r.done}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        setPersonal((rows) => rows.map((x, j) => (j === i ? { ...x, value } : x)));
                      }}
                    />
                  ) : (
                    <Input
                      aria-label={PERSONAL_LABELS[r.field]}
                      value={r.value}
                      disabled={r.done}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        setPersonal((rows) => rows.map((x, j) => (j === i ? { ...x, value } : x)));
                      }}
                    />
                  )}
                  <p className="mt-1 text-xs text-fg-subtle">
                    {r.done ? (
                      <span className="text-success">Aplicado.</span>
                    ) : r.current ? (
                      <>Atual no perfil: {r.current.length > 120 ? `${r.current.slice(0, 120)}…` : r.current}</>
                    ) : (
                      "Vazio no perfil."
                    )}
                  </p>
                  {personalError?.fieldErrors?.[r.field] ? <p className="mt-1 text-xs text-danger">{personalError.fieldErrors[r.field]![0]}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {SECTIONS.map((s) => {
        const items = drafts.filter((d) => d.kind === s.kind);
        const original = countOf(p, s.kind);
        if (!original) return null;
        return (
          <Panel key={s.kind} title={s.title} actions={<span className="text-xs text-fg-subtle num">{items.filter((d) => d.selected).length}/{items.length}</span>}>
            {items.length === 0 ? (
              <p className="flex items-center gap-2 text-[13px] text-success">
                <CheckCircle2 className="size-4" aria-hidden /> Todos os itens desta seção foram aplicados.
              </p>
            ) : s.kind === "skill" ? (
              <SkillRows items={items} update={update} setField={setField} />
            ) : s.kind === "language" ? (
              <LanguageRows items={items} update={update} setField={setField} />
            ) : (
              <ul className="flex flex-col gap-3">
                {items.map((d) => (
                  <ItemCard key={d.key} d={d} update={update} setField={setField} />
                ))}
              </ul>
            )}
          </Panel>
        );
      })}

      {p.unclassified.length ? (
        <Panel title="Texto não classificado" description="Linhas que a leitura automática não soube onde encaixar. Nada aqui é gravado — copie o que for útil para o perfil.">
          <Textarea readOnly rows={Math.min(10, p.unclassified.length + 1)} value={p.unclassified.join("\n")} className="font-mono text-xs" aria-label="Texto não classificado" />
        </Panel>
      ) : null}

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-line-strong bg-ink-900/95 px-4 py-3 shadow-2xl backdrop-blur">
        <span className="text-[13px] text-fg-muted">
          <span className="num text-fg">{total}</span> {total === 1 ? "item selecionado" : "itens selecionados"}
        </span>
        <FormMessage state={state} className="py-1.5" />
        <div className="ml-auto flex items-center gap-2">
          {remaining === 0 ? (
            <Link href={`/perfis/${data.profileId}`} className={buttonClass("secondary", "sm")}>
              Ver perfil
            </Link>
          ) : null}
          <Link href="/curriculos/importar" className={buttonClass("ghost", "sm")}>
            Descartar
          </Link>
          <button type="submit" disabled={total === 0 || applying} className={buttonClass("primary", "sm")}>
            {applying ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {applying ? "Aplicando…" : "Aplicar ao perfil"}
          </button>
        </div>
      </div>
    </form>
  );
}

const SECTION_NAMES: Record<string, string> = {
  summary: "resumo",
  experience: "experiência",
  education: "formação",
  projects: "projetos",
  skills: "competências",
  languages: "idiomas",
  certifications: "certificações",
  courses: "cursos",
  volunteering: "voluntariado",
  awards: "prêmios",
  activities: "atividades",
  ignored: "outras",
};

function countOf(p: ImportReviewData["parsed"], kind: ImportKind): number {
  return {
    experience: p.experiences.length,
    education: p.education.length,
    project: p.projects.length,
    certification: p.certifications.length,
    skill: p.skills.length,
    language: p.languages.length,
  }[kind];
}

// ───────────────────────── Itens ─────────────────────────

type Updater = (key: string, patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => void;
type Setter = (key: string, name: string, value: string | boolean) => void;

function opts<T extends Record<string, string>>(labels: T): [string, string][] {
  return Object.entries(labels);
}

function F({
  d,
  name,
  label,
  setField,
  type = "text",
  options,
  allowEmpty,
  className,
  rows,
  disabled,
}: {
  d: Draft;
  name: string;
  label: string;
  setField: Setter;
  type?: "text" | "month" | "number" | "url" | "textarea" | "select";
  options?: [string, string][];
  allowEmpty?: string;
  className?: string;
  rows?: number;
  disabled?: boolean;
}) {
  const id = `${d.key}-${name}`;
  const value = String(d.data[name] ?? "");
  const error = d.fieldErrors?.[name]?.[0];
  return (
    <Field label={label} htmlFor={id} error={error} className={className}>
      {type === "select" ? (
        <Select id={id} value={value} onChange={(e) => setField(d.key, name, e.currentTarget.value)} aria-invalid={Boolean(error)}>
          {allowEmpty !== undefined ? <option value="">{allowEmpty}</option> : null}
          {options?.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      ) : type === "textarea" ? (
        <Textarea id={id} rows={rows ?? 2} value={value} onChange={(e) => setField(d.key, name, e.currentTarget.value)} aria-invalid={Boolean(error)} />
      ) : (
        <Input
          id={id}
          type={type}
          value={value}
          disabled={disabled}
          min={type === "number" ? 1 : undefined}
          onChange={(e) => setField(d.key, name, e.currentTarget.value)}
          aria-invalid={Boolean(error)}
        />
      )}
    </Field>
  );
}

function itemTitle(d: Draft): string {
  const x = d.data;
  switch (d.kind) {
    case "experience":
      return [x.title, x.organization].filter(Boolean).join(" — ") || "Experiência sem título";
    case "education": {
      const course = x.degree && x.course ? `${x.degree} em ${x.course}` : x.course;
      return [course || EDUCATION_LEVEL_LABELS[x.level as keyof typeof EDUCATION_LEVEL_LABELS], x.institution].filter(Boolean).join(" — ");
    }
    case "project":
      return String(x.name || "Projeto sem nome");
    case "certification":
      return [x.name, x.issuer].filter(Boolean).join(" — ") || "Item sem nome";
    default:
      return "";
  }
}

function ItemCard({ d, update, setField }: { d: Draft; update: Updater; setField: Setter }) {
  const [open, setOpen] = useState(true);
  return (
    <li className={cn("rounded-xl border bg-ink-900/40", d.error ? "border-danger/40" : d.selected ? "border-line-strong" : "border-line opacity-80")}>
      <div className="flex items-start gap-3 px-4 py-3">
        <Checkbox
          checked={d.selected}
          onChange={(e) => update(d.key, { selected: e.currentTarget.checked })}
          label={<span className="font-medium">{itemTitle(d)}</span>}
          className="min-w-0 flex-1"
        />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="rounded-md p-1 text-fg-subtle hover:bg-white/[0.06] hover:text-fg"
          aria-expanded={open}
          aria-label={open ? "Recolher" : "Expandir"}
        >
          <ChevronDown className={cn("size-4 transition-transform", open ? "rotate-180" : "")} aria-hidden />
        </button>
      </div>
      {d.notes.length || d.error ? (
        <div className="flex flex-wrap gap-2 px-4 pb-2">
          {d.notes.map((n, i) => (
            <Badge key={i} tone="warning">
              {n}
            </Badge>
          ))}
          {d.error ? <Badge tone="danger">{d.error}</Badge> : null}
        </div>
      ) : null}
      {open ? (
        <div className="grid gap-3 border-t border-line px-4 py-4 sm:grid-cols-2">
          {d.kind === "experience" ? (
            <>
              <F d={d} name="type" label="Tipo" type="select" options={opts(EXPERIENCE_TYPE_LABELS)} setField={setField} />
              <F d={d} name="workMode" label="Modalidade" type="select" options={opts(WORK_MODE_LABELS)} allowEmpty="—" setField={setField} />
              <F d={d} name="title" label="Cargo / função / atividade" setField={setField} />
              <F d={d} name="organization" label="Organização / instituição" setField={setField} />
              <F d={d} name="projectName" label="Projeto (opcional)" setField={setField} />
              <F d={d} name="client" label="Cliente (opcional)" setField={setField} />
              <F d={d} name="startDate" label="Início" type="month" setField={setField} />
              <div className="flex flex-col gap-2">
                <F d={d} name="endDate" label="Término" type="month" disabled={Boolean(d.data.isCurrent)} setField={setField} />
                <Checkbox checked={Boolean(d.data.isCurrent)} onChange={(e) => setField(d.key, "isCurrent", e.currentTarget.checked)} label="Atual" />
              </div>
              <F d={d} name="location" label="Local" setField={setField} className="sm:col-span-2" />
              <F d={d} name="technologies" label="Tecnologias (separadas por vírgula)" setField={setField} className="sm:col-span-2" />
              <F d={d} name="url" label="Link (site ou demonstração)" setField={setField} />
              <F d={d} name="repositoryUrl" label="Repositório" setField={setField} />
              <F d={d} name="description" label="Descrição" type="textarea" setField={setField} className="sm:col-span-2" />
              <F d={d} name="highlights" label="Destaques (um por linha)" type="textarea" rows={3} setField={setField} className="sm:col-span-2" />
            </>
          ) : d.kind === "education" ? (
            <>
              <F d={d} name="level" label="Nível" type="select" options={opts(EDUCATION_LEVEL_LABELS)} setField={setField} />
              <F d={d} name="status" label="Situação" type="select" options={opts(EDUCATION_STATUS_LABELS)} setField={setField} />
              <F d={d} name="degree" label="Grau (bacharelado, técnico…)" setField={setField} />
              <F d={d} name="course" label="Curso" setField={setField} />
              <F d={d} name="institution" label="Instituição" setField={setField} className="sm:col-span-2" />
              <F d={d} name="city" label="Cidade" setField={setField} />
              <F d={d} name="state" label="Estado" setField={setField} />
              <F d={d} name="startDate" label="Início" type="month" setField={setField} />
              <F d={d} name="endDate" label="Conclusão ou previsão" type="month" setField={setField} />
              <F d={d} name="currentPeriod" label="Ano / período atual" setField={setField} />
              <F d={d} name="description" label="Descrição" type="textarea" setField={setField} className="sm:col-span-2" />
            </>
          ) : d.kind === "project" ? (
            <>
              <F d={d} name="name" label="Nome" setField={setField} />
              <F d={d} name="kind" label="Tipo" type="select" options={opts(PROJECT_KIND_LABELS)} setField={setField} />
              <F d={d} name="role" label="Seu papel" setField={setField} />
              <F d={d} name="url" label="Link (site ou demonstração)" setField={setField} />
              <F d={d} name="repositoryUrl" label="Repositório" setField={setField} />
              <F d={d} name="technologies" label="Tecnologias (separadas por vírgula)" setField={setField} />
              <div className="flex items-end pb-2">
                <Checkbox checked={Boolean(d.data.isLive)} onChange={(e) => setField(d.key, "isLive", e.currentTarget.checked)} label="Em produção" />
              </div>
              <F d={d} name="startDate" label="Início" type="month" setField={setField} />
              <div className="flex flex-col gap-2">
                <F d={d} name="endDate" label="Término" type="month" disabled={Boolean(d.data.isOngoing)} setField={setField} />
                <Checkbox checked={Boolean(d.data.isOngoing)} onChange={(e) => setField(d.key, "isOngoing", e.currentTarget.checked)} label="Em andamento" />
              </div>
              <F d={d} name="description" label="Descrição" type="textarea" setField={setField} className="sm:col-span-2" />
              <F d={d} name="highlights" label="Destaques (um por linha)" type="textarea" rows={3} setField={setField} className="sm:col-span-2" />
            </>
          ) : (
            <>
              <F d={d} name="kind" label="Tipo" type="select" options={opts(CERTIFICATION_KIND_LABELS)} setField={setField} />
              <F d={d} name="name" label="Nome" setField={setField} />
              <F d={d} name="issuer" label="Emissor / instituição" setField={setField} />
              <F d={d} name="issueDate" label="Data" type="month" setField={setField} />
              <F d={d} name="workloadHours" label="Carga horária (h)" type="number" setField={setField} />
              <F d={d} name="credentialUrl" label="Link da credencial" setField={setField} />
              <F d={d} name="description" label="Resultado / observação (ex.: nível, nota)" setField={setField} className="sm:col-span-2" />
            </>
          )}
          {d.source ? (
            <details className="text-xs text-fg-subtle sm:col-span-2">
              <summary className="cursor-pointer hover:text-fg">Texto original</summary>
              <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-ink-950/60 p-3 font-mono text-[11px] leading-relaxed">{d.source}</pre>
            </details>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function SkillRows({ items, update, setField }: { items: Draft[]; update: Updater; setField: Setter }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-fg-subtle">
        Competências importadas entram como “Praticada” ou “Em desenvolvimento”. “Comprovada” exige evidência e pode ser definida depois, no perfil.
        O grupo define o título da linha no currículo (ex.: “Front-end: React, Next.js”).
      </p>
      <ul className="divide-y divide-line">
        {items.map((d) => (
          <li key={d.key} className="grid items-center gap-2 py-2 sm:grid-cols-[28px_minmax(0,1fr)_170px_170px_170px]">
            <input
              type="checkbox"
              checked={d.selected}
              onChange={(e) => update(d.key, { selected: e.currentTarget.checked })}
              aria-label={`Incluir ${String(d.data.name)}`}
              className="size-4 cursor-pointer appearance-none rounded border border-line-strong bg-ink-850 checked:border-accent checked:bg-accent checkbox-tick"
            />
            <div className="min-w-0">
              <Input aria-label="Nome da competência" value={String(d.data.name)} onChange={(e) => setField(d.key, "name", e.currentTarget.value)} />
              {d.notes.length || d.error ? <p className="mt-1 text-xs text-warning">{[...d.notes, d.error].filter(Boolean).join(" · ")}</p> : null}
            </div>
            <Input aria-label="Grupo no currículo" placeholder="Grupo (ex.: Front-end)" value={String(d.data.group ?? "")} onChange={(e) => setField(d.key, "group", e.currentTarget.value)} />
            <Select aria-label="Categoria" value={String(d.data.category)} onChange={(e) => setField(d.key, "category", e.currentTarget.value)}>
              {opts(SKILL_CATEGORY_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
            <Select aria-label="Situação" value={String(d.data.status)} onChange={(e) => setField(d.key, "status", e.currentTarget.value)}>
              <option value="PRACTICED">Praticada</option>
              <option value="LEARNING">Em desenvolvimento</option>
            </Select>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LanguageRows({ items, update, setField }: { items: Draft[]; update: Updater; setField: Setter }) {
  const languages = useMemo(() => languageOptions(), []);
  return (
    <ul className="divide-y divide-line">
      {items.map((d) => (
        <li key={d.key} className="grid items-center gap-2 py-2 sm:grid-cols-[28px_minmax(0,1fr)_220px]">
          <input
            type="checkbox"
            checked={d.selected}
            onChange={(e) => update(d.key, { selected: e.currentTarget.checked })}
            aria-label="Incluir idioma"
            className="size-4 cursor-pointer appearance-none rounded border border-line-strong bg-ink-850 checked:border-accent checked:bg-accent checkbox-tick"
          />
          <div className="min-w-0">
            <Select aria-label="Idioma" value={String(d.data.language)} onChange={(e) => setField(d.key, "language", e.currentTarget.value)}>
              {languages.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
            {d.notes.length || d.error ? <p className="mt-1 text-xs text-warning">{[...d.notes, d.error].filter(Boolean).join(" · ")}</p> : null}
          </div>
          <Select aria-label="Nível" value={String(d.data.level)} onChange={(e) => setField(d.key, "level", e.currentTarget.value)}>
            <option value="">Selecione o nível</option>
            {opts(LANGUAGE_LEVEL_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </li>
      ))}
    </ul>
  );
}
