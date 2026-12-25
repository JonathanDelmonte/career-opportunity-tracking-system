"use client";

import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { PencilLine, Undo2 } from "lucide-react";
import {
  CONTACT_FIELDS,
  CONTACT_LABELS,
  SENSITIVE_CONTACTS,
  defaultResumeConfig,
  type ContactField,
  type DateStyle,
  type ResumeConfig,
  type ResumeTemplateKey,
} from "@/modules/resumes/config";
import { buildResumeModel, profileTexts } from "@/modules/resumes/model";
import { RESUME_TITLE_MAX, suggestedTitle } from "@/modules/resumes/naming";
import { RESUME_LOCALES } from "@/lib/languages";
import { Button, ButtonLink } from "@/components/ui/button";
import { ChoiceGroup, Switch } from "@/components/ui/choice";
import { Disclosure } from "@/components/ui/disclosure";
import { Field, Input, Textarea } from "@/components/ui/field";
import { TemplateTiles } from "./template-tiles";
import type { PanelProps } from "./editor-sections";

/** O que a pessoa está editando. Nada vai para o servidor até salvar. */
export interface Draft {
  title: string;
  language: string;
  template: ResumeTemplateKey;
  targetArea: string;
  config: ResumeConfig;
}

const DATES: { value: DateStyle; label: string }[] = [
  { value: "month", label: "Mês e ano" },
  { value: "year", label: "Só o ano" },
];

/** Modelo, idioma, datas e o nome do currículo na lista. */
export function StylePanel({ draft, onChange }: { draft: Draft; onChange: (patch: Partial<Draft>) => void }) {
  const { title, language, template, targetArea, config } = draft;
  const suggestion = suggestedTitle(language, targetArea);
  return (
    <div className="flex flex-col gap-6">
      <Field label="Modelo" group>
        <TemplateTiles value={template} onChange={(v) => onChange({ template: v })} />
      </Field>
      <Field label="Idioma" htmlFor="ed-language" group>
        <ChoiceGroup id="ed-language" label="Idioma" options={RESUME_LOCALES} value={language} onChange={(v) => onChange({ language: v })} />
      </Field>
      <Field label="Datas" htmlFor="ed-dates" group>
        <ChoiceGroup
          id="ed-dates"
          label="Datas"
          options={DATES}
          value={config.layout.dateStyle}
          onChange={(v) => onChange({ config: { ...config, layout: { ...config.layout, dateStyle: v as DateStyle } } })}
        />
      </Field>
      <Disclosure title="Nome e área" summary={[title.trim() || suggestion, targetArea.trim()].filter(Boolean).join(" · ")}>
        <div className="flex flex-col gap-5">
          <Field label="Nome do currículo" htmlFor="ed-title" hint="Só você vê. Não sai no currículo.">
            <Input id="ed-title" value={title} onChange={(e) => onChange({ title: e.target.value })} placeholder={suggestion} maxLength={RESUME_TITLE_MAX} autoComplete="off" />
          </Field>
          <Field label="Área ou vaga" htmlFor="ed-area">
            <Input id="ed-area" value={targetArea} onChange={(e) => onChange({ targetArea: e.target.value })} placeholder="Ex.: Desenvolvimento web" maxLength={60} autoComplete="off" />
          </Field>
        </div>
      </Disclosure>
    </div>
  );
}

/** Um texto que vem do perfil, com a opção de escrever outro só para este currículo. */
function OwnText({
  id,
  label,
  missing,
  fromProfile,
  own,
  profileId,
  onChange,
  children,
}: {
  id: string;
  label: string;
  /** O que dizer quando o perfil não tem este texto. */
  missing: string;
  fromProfile: string | null;
  own: string | null;
  profileId: string;
  onChange: (value: string | null) => void;
  children: ReactNode;
}) {
  if (own !== null)
    return (
      <Field label={label} htmlFor={id}>
        {children}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-[13px] text-fg-subtle">{own.trim() ? "Vale só neste currículo." : "Em branco, vale o texto do perfil."}</p>
          <Button variant="ghost" size="sm" onClick={() => onChange(null)} className="-mr-2">
            <Undo2 aria-hidden /> {fromProfile ? "Voltar ao do perfil" : "Desistir"}
          </Button>
        </div>
      </Field>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[13px] font-medium text-fg-muted">{label}</p>
      <div className="rounded-xl border border-line-strong bg-ink-850 p-4">
        <p className={fromProfile ? "whitespace-pre-line break-words text-sm leading-relaxed text-fg" : "text-sm text-fg-subtle"}>{fromProfile ?? missing}</p>
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line pt-3">
          {fromProfile ? (
            <span className="text-[13px] text-fg-subtle">Vem do perfil</span>
          ) : (
            <Link href={`/perfis/${profileId}/dados`} className="text-[13px] text-accent underline-offset-2 hover:underline">
              Completar no perfil
            </Link>
          )}
          <Button size="sm" onClick={() => onChange(fromProfile ?? "")}>
            <PencilLine aria-hidden /> {fromProfile ? "Mudar só aqui" : "Escrever só aqui"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Título profissional e resumo. */
export function TextsPanel({ source, config, language, profileId, onChange }: PanelProps) {
  const texts = profileTexts(source, language);
  return (
    <div className="flex flex-col gap-6">
      <OwnText
        id="ed-headline"
        label="Título profissional"
        missing="O perfil ainda não tem título profissional."
        fromProfile={texts.headline}
        own={config.headline}
        profileId={profileId}
        onChange={(headline) => onChange({ headline })}
      >
        <Input id="ed-headline" value={config.headline ?? ""} onChange={(e) => onChange({ headline: e.target.value })} placeholder="Ex.: Desenvolvedora front-end" maxLength={160} autoComplete="off" autoFocus />
      </OwnText>
      <OwnText
        id="ed-summary"
        label="Resumo"
        missing="O perfil ainda não tem resumo."
        fromProfile={texts.summary}
        own={config.summary}
        profileId={profileId}
        onChange={(summary) => onChange({ summary })}
      >
        <Textarea id="ed-summary" rows={8} value={config.summary ?? ""} onChange={(e) => onChange({ summary: e.target.value })} placeholder="Em duas ou três frases: o que faz, no que é bom e o que procura." maxLength={2500} autoFocus />
      </OwnText>
    </div>
  );
}

const everyContact = Object.fromEntries(CONTACT_FIELDS.map((f) => [f, true])) as Record<ContactField, boolean>;

/** Dados que aparecem no topo do currículo, cada um com o valor que sairia. */
export function ContactPanel({ source, config, language, profileId, onChange }: PanelProps) {
  const values = new Map(buildResumeModel(source, { ...defaultResumeConfig(), contact: everyContact }, language).contacts.map((c) => [c.field, c.text]));
  const usual = CONTACT_FIELDS.filter((f) => !SENSITIVE_CONTACTS.includes(f));
  const missing = usual.filter((f) => !values.has(f));
  const switches = (fields: readonly ContactField[]) =>
    fields
      .filter((f) => values.has(f))
      .map((f) => (
        <Switch
          key={f}
          label={CONTACT_LABELS[f]}
          help={<span className="break-words [overflow-wrap:anywhere]">{values.get(f)}</span>}
          checked={config.contact[f]}
          onChange={(on) => onChange({ contact: { ...config.contact, [f]: on } })}
        />
      ));
  const sensitive = switches(SENSITIVE_CONTACTS);
  if (!values.size)
    return (
      <div className="flex flex-col items-center px-4 py-8 text-center">
        <p className="text-sm font-medium text-fg">O perfil ainda não tem contatos</p>
        <p className="mb-4 mt-1 text-[13px] leading-snug text-fg-subtle">Sem e-mail ou telefone, quem lê o currículo não tem como responder.</p>
        <ButtonLink href={`/perfis/${profileId}/dados`}>Adicionar no perfil</ButtonLink>
      </div>
    );
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="ct-top">
        <h3 id="ct-top" className="mb-2 text-[13px] font-medium text-fg-muted">
          Aparecem no topo
        </h3>
        <div className="flex flex-col gap-3">{switches(usual)}</div>
        {missing.length ? (
          <p className="mt-3.5 text-[13px] leading-relaxed text-fg-subtle">
            Faltam no perfil: {missing.map((f) => CONTACT_LABELS[f]).join(", ")}.{" "}
            <Link href={`/perfis/${profileId}/dados`} className="text-accent underline-offset-2 hover:underline">
              Completar
            </Link>
          </p>
        ) : null}
      </section>
      {sensitive.length ? (
        <section aria-labelledby="ct-sensitive" className="border-t border-line pt-5">
          <h3 id="ct-sensitive" className="text-[13px] font-medium text-fg-muted">
            Normalmente ficam de fora
          </h3>
          <p className="mb-2.5 mt-0.5 text-[13px] leading-snug text-fg-subtle">Ligue só se a vaga pedir.</p>
          <div className="flex flex-col gap-3">{sensitive}</div>
        </section>
      ) : null}
    </div>
  );
}
