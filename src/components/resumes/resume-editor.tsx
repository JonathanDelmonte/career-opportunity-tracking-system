"use client";

import { useActionState, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "@/components/ui/link";
import { ArrowUpRight, ChevronLeft, Eye, FileDown, History, SlidersHorizontal } from "lucide-react";
import { updateResumeAction } from "@/modules/resumes/actions";
import { normalizeResumeConfig, type ResumeConfig, type ResumeTemplateKey } from "@/modules/resumes/config";
import { exportUrl } from "@/modules/resumes/export-url";
import { buildResumeModel, type ResumeSource } from "@/modules/resumes/model";
import { suggestedTitle } from "@/modules/resumes/naming";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { SaveForm } from "@/components/ui/save-form";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { ProfileAvatar } from "@/components/profiles/profile-avatar";
import { ContactPanel, StylePanel, TextsPanel, type Draft } from "./editor-panels";
import { SectionsPanel, type PanelProps } from "./editor-sections";
import { EmptyProfile } from "./empty-profile";
import { PreviewNotices } from "./preview-notices";
import { ResumeDocument } from "./resume-document";
import { ResumeMenu } from "./resume-menu";
import { VersionsDrawer, type VersionItem } from "./resume-versions";
import { ScaledPaper } from "./scaled-paper";

export interface EditorResume {
  id: string;
  title: string;
  isMain: boolean;
  language: string;
  template: ResumeTemplateKey;
  targetArea: string | null;
  config: unknown;
}

const TABS = [
  { value: "modelo", label: "Modelo" },
  { value: "secoes", label: "Seções" },
  { value: "textos", label: "Textos" },
  { value: "contato", label: "Contato" },
] as const;
type Tab = (typeof TABS)[number]["value"];

/** No celular e no tablet, uma coisa de cada vez. */
const VIEWS = [
  { value: "ajustar", label: "Ajustar", icon: <SlidersHorizontal aria-hidden /> },
  { value: "previa", label: "Prévia", icon: <Eye aria-hidden /> },
] as const;
type View = (typeof VIEWS)[number]["value"];

const toDraft = (r: EditorResume): Draft => ({
  title: r.title,
  language: r.language,
  template: r.template,
  targetArea: r.targetArea ?? "",
  config: normalizeResumeConfig(r.config),
});

/** Os campos enviados, já no formato final: comparar dois destes diz se algo mudou de verdade. */
const toFields = (d: Draft) => ({
  title: d.title.trim() || suggestedTitle(d.language, d.targetArea),
  language: d.language,
  template: d.template,
  targetArea: d.targetArea.trim(),
  config: JSON.stringify(normalizeResumeConfig(d.config)),
});

export function ResumeEditor({
  resume,
  source,
  versions,
  person,
}: {
  resume: EditorResume;
  source: ResumeSource;
  versions: VersionItem[];
  person: { id: string; name: string; accent: string };
}) {
  const formId = useId();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("modelo");
  const [view, setView] = useState<View>("ajustar");
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [state, save] = useActionState(updateResumeAction, undefined);

  const saved = useMemo(() => toDraft(resume), [resume]);
  const savedKey = JSON.stringify(toFields(saved));
  const [draft, setDraft] = useState(saved);
  // Se o que está gravado mudou por outro caminho (voltar a uma versão), o editor acompanha. Se foi o
  // que saiu daqui, não: enquanto salvava, a pessoa pode já ter mexido em outra coisa.
  const [synced, setSynced] = useState(savedKey);
  const [sent, setSent] = useState<string | null>(null);
  if (savedKey !== synced) {
    setSynced(savedKey);
    if (savedKey !== sent) setDraft(saved);
  }

  const fields = toFields(draft);
  const key = JSON.stringify(fields);
  const dirty = key !== savedKey;
  const change = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const changeConfig = (patch: Partial<ResumeConfig>) => setDraft((d) => ({ ...d, config: { ...d.config, ...patch } }));

  const waiting = useRef<((ok: boolean) => void) | null>(null);
  useEffect(() => {
    waiting.current?.(Boolean(state?.ok));
    waiting.current = null;
  }, [state]);
  /** Grava o que estiver pendente. Baixar, duplicar e guardar versão usam o que está gravado, não o que está na tela. */
  const saveFirst = () =>
    dirty
      ? new Promise<boolean>((resolve) => {
          waiting.current = resolve;
          (document.getElementById(formId) as HTMLFormElement).requestSubmit();
        })
      : Promise.resolve(true);

  const openPdf = async () => {
    // A aba precisa nascer no clique: depois de esperar, o navegador a trataria como pop-up.
    const page = window.open("", "_blank");
    if (!page) return;
    if (await saveFirst()) page.location.href = `${exportUrl(resume.id, "pdf")}&inline=1`;
    else page.close();
  };

  const model = useMemo(() => buildResumeModel(source, draft.config, draft.language), [source, draft.config, draft.language]);
  const empty = model.blocks.length === 0;
  const panel: PanelProps = { source, config: draft.config, language: draft.language, profileId: person.id, onChange: changeConfig };

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-full">
          <Link href="/curriculos" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> Currículos
          </Link>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="min-w-0 break-words text-[22px] font-semibold leading-tight tracking-tight text-fg">{fields.title}</h1>
            {resume.isMain ? <Badge tone="accent">Principal</Badge> : null}
          </div>
          <Link href={`/perfis/${person.id}`} className="mt-2 inline-flex max-w-full items-center gap-2 text-sm text-fg-muted hover:text-fg">
            <ProfileAvatar name={person.name} accent={person.accent} size="sm" />
            <span className="truncate">{person.name}</span>
          </Link>
        </div>
        <div className="flex items-center gap-2 max-sm:w-full">
          <Button onClick={() => setVersionsOpen(true)} aria-label={`Versões (${versions.length})`} className="order-2 max-sm:h-10 max-sm:px-3 sm:order-none">
            <History aria-hidden />
            <span className="max-sm:hidden">Versões</span>
            {versions.length ? <span className="num text-fg-subtle">{versions.length}</span> : null}
          </Button>
          <DownloadLink
            href={exportUrl(resume.id, "docx")}
            before={dirty ? saveFirst : undefined}
            icon={<FileDown aria-hidden />}
            aria-label="Baixar em Word"
            className={buttonClass("secondary", "md", "max-sm:h-10 max-sm:px-3")}
          >
            Word
          </DownloadLink>
          <DownloadLink href={exportUrl(resume.id, "pdf")} before={dirty ? saveFirst : undefined} className={buttonClass(empty ? "secondary" : "accent", "md", "max-sm:-order-1 max-sm:h-10 max-sm:flex-1")}>
            Baixar PDF
          </DownloadLink>
          <ResumeMenu resumeId={resume.id} title={fields.title} isMain={resume.isMain} before={saveFirst} className="order-3 -mr-1.5 sm:order-none" />
        </div>
      </div>

      {empty ? <EmptyProfile profileId={person.id} className="mb-6" /> : null}

      <Tabs id={`${formId}-view`} label="Ajustar ou ver a prévia" items={VIEWS} value={view} onChange={setView} className="mb-4 lg:hidden" />

      <SaveForm
        id={formId}
        state={state}
        dirty={dirty}
        action={(fd) => {
          setSent(key);
          save(fd);
        }}
      >
        <input type="hidden" name="resumeId" value={resume.id} />
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[330px_minmax(0,1fr)] xl:grid-cols-[392px_minmax(0,1fr)]">
          <div id={`${formId}-view-ajustar-panel`} className={cn("surface min-w-0 p-3 sm:p-4", view !== "ajustar" && "max-lg:hidden")}>
            <Tabs id={`${formId}-tab`} label="O que ajustar" items={TABS} value={tab} onChange={setTab} />
            <TabPanel id={`${formId}-tab`} value={tab} className="px-1 pb-2 pt-5">
              {tab === "modelo" ? <StylePanel draft={draft} onChange={change} /> : null}
              {tab === "secoes" ? <SectionsPanel {...panel} /> : null}
              {tab === "textos" ? <TextsPanel {...panel} /> : null}
              {tab === "contato" ? <ContactPanel {...panel} /> : null}
            </TabPanel>
          </div>

          <section id={`${formId}-view-previa-panel`} aria-label="Prévia" className={cn("min-w-0 lg:sticky lg:top-6", view !== "previa" && "max-lg:hidden")}>
            <div className="mb-2.5 flex items-center justify-between gap-3 text-[13px]">
              <p className="text-fg-subtle">Prévia: muda enquanto você ajusta</p>
              <button type="button" onClick={openPdf} className="inline-flex min-h-8 shrink-0 items-center gap-1 text-accent underline-offset-2 hover:underline">
                Abrir o PDF <ArrowUpRight className="size-3.5" aria-hidden />
              </button>
            </div>
            <PreviewNotices
              model={model}
              profileId={person.id}
              profileLanguage={source.primaryLanguage}
              contactInProfile={Boolean(source.personal?.contactEmail || source.personal?.phone)}
              onShowContact={() => {
                setTab("contato");
                setView("ajustar");
              }}
            />
            <div className="scrollbar-thin overflow-y-auto overscroll-contain rounded-2xl border border-line bg-ink-800 p-3 sm:p-5 lg:max-h-[calc(100dvh-9.5rem)]">
              <ScaledPaper>
                <ResumeDocument model={model} template={draft.template} />
              </ScaledPaper>
            </div>
          </section>
        </div>
      </SaveForm>

      {versionsOpen ? (
        <VersionsDrawer
          resumeId={resume.id}
          versions={versions}
          dirty={dirty}
          saveFirst={saveFirst}
          onClose={() => setVersionsOpen(false)}
          onRestored={(message) => {
            setVersionsOpen(false);
            toast.show(message);
          }}
        />
      ) : null}
      {toast.view}
    </>
  );
}
