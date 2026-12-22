"use client";

import { useActionState } from "react";
import { CalendarPlus, KeyRound, Link2, PowerOff, RefreshCw } from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { createCalendarFeedAction, revokeCalendarFeedAction, saveCalendarPrefsAction, setFeedApplicationsAction } from "@/modules/events/calendar-actions";
import { TimeZoneSelect } from "@/components/settings/time-zone-select";
import { buttonClass } from "@/components/ui/button";
import { MultiChoice, Switch } from "@/components/ui/choice";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, errorsFor, FormMessage, pickBool, pickList, pickValue, SubmitButton } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";
import { FormCard, SaveForm } from "@/components/ui/save-form";
import { DEADLINE_CHOICES, LEAD_DAY_CHOICES } from "./event-reminders";

export interface CalendarPrefsView {
  leadDays: number[];
  deadlineLeadDays: number[];
  /** "09:00" */
  remindAt: string;
  timeZone: string;
  notifyChanges: boolean;
}

const wide = "@md:col-span-2";

/** Lembretes padrão do perfil. */
export function CalendarPrefsForm({ profileId, values }: { profileId: string; values: CalendarPrefsView }) {
  const [state, action] = useActionState(saveCalendarPrefsAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  return (
    <SaveForm action={action} state={state}>
      <input type="hidden" name="_profileId" value={profileId} />
      <FormCard title="Lembretes padrão" description="Valem para todo evento salvo. Num evento em especial, você escolhe outros na página dele. Os avisos chegam em Notificações, aqui no Farol.">
        <Field label="Antes do evento" htmlFor="leadDays" group error={e("leadDays")} className={wide}>
          <MultiChoice id="leadDays" name="leadDays" label="Antes do evento" options={LEAD_DAY_CHOICES} defaultValue={pickList(state, "leadDays", values.leadDays.map(String))} />
        </Field>
        <Field label="Antes do fim das inscrições" htmlFor="deadlineLeadDays" group error={e("deadlineLeadDays")} hint="Só quando a fonte informa o prazo e você ainda não se inscreveu." className={wide}>
          <MultiChoice id="deadlineLeadDays" name="deadlineLeadDays" label="Antes do fim das inscrições" options={DEADLINE_CHOICES} defaultValue={pickList(state, "deadlineLeadDays", values.deadlineLeadDays.map(String))} />
        </Field>
        <Field label="Hora dos lembretes" htmlFor="remindAt" error={e("remindAt")}>
          <Input id="remindAt" name="remindAt" type="time" defaultValue={pickValue(state, "remindAt", values.remindAt)} aria-invalid={e("remindAt") ? true : undefined} className="@md:max-w-40" />
        </Field>
        <Field label="Fuso horário" htmlFor="timeZone" error={e("timeZone")} hint="O mesmo dos limites de envio de candidaturas.">
          <TimeZoneSelect id="timeZone" name="timeZone" defaultValue={pickValue(state, "timeZone", values.timeZone)} />
        </Field>
        <Switch
          name="notifyChanges"
          label="Avisar quando um evento salvo mudar"
          help="Cancelamento, adiamento, novo horário ou novo local, quando a fonte informa."
          defaultChecked={pickBool(state, "notifyChanges", values.notifyChanges)}
          className={wide}
        />
      </FormCard>
    </SaveForm>
  );
}

export interface FeedView {
  tokenHint: string;
  includeApplications: boolean;
  createdAt: string;
  lastReadAt: string | null;
  readCount: number;
}

/** Links que abrem a assinatura já preenchida em cada aplicativo. */
function subscribeLinks(url: string, name: string) {
  const webcal = url.replace(/^https?:/, "webcal:");
  return [
    { label: "Google Agenda", href: `https://www.google.com/calendar/render?cid=${encodeURIComponent(webcal)}` },
    { label: "Outlook", href: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name)}` },
    { label: "Calendário deste aparelho", href: webcal },
  ];
}

const HOW_TO = [
  { app: "Google Agenda", steps: "Num computador, abra o Google Agenda, clique no + ao lado de “Outras agendas” e em “Do URL”. Cole o endereço. Depois disso, ele aparece também no celular." },
  { app: "iPhone, iPad e Mac", steps: "Toque em “Calendário deste aparelho”. Ou, no app Calendário, adicione uma “assinatura de calendário” e cole o endereço." },
  { app: "Outlook", steps: "Em outlook.com, abra Calendário › Adicionar calendário › Assinar a partir da Web e cole o endereço." },
];

/** Endereço privado de assinatura: criar, copiar, trocar e desativar. */
export function CalendarFeedSetup({ profileId, name, feed, now }: { profileId: string; name: string; feed: FeedView | null; now: string }) {
  const [created, create] = useActionState(createCalendarFeedAction, undefined);
  const [included, include] = useActionState(setFeedApplicationsAction, undefined);
  const [revoked, revoke] = useActionState(revokeCalendarFeedAction, undefined);
  const url = feed && created?.ok ? created.data?.url : undefined;
  const id = <input type="hidden" name="_profileId" value={profileId} />;
  if (!feed)
    return (
      <form action={create} className="flex flex-col items-start gap-3">
        {id}
        {revoked?.ok ? <FormMessage state={revoked} /> : null}
        <SubmitButton variant="accent" pendingLabel="Criando…">
          <Link2 aria-hidden /> Criar endereço de assinatura
        </SubmitButton>
        <FormMessage state={created} />
      </form>
    );
  return (
    <div className="flex flex-col gap-5">
      {url ? (
        <div className="flex flex-col gap-3">
          <Notice tone="accent" icon={<KeyRound />} title="Copie agora: este endereço não aparece de novo">
            Quem tiver o endereço vê os eventos salvos deste perfil. Se ele vazar, troque.
          </Notice>
          <div className="flex items-center gap-2">
            <Input readOnly value={url} aria-label="Endereço de assinatura" onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
            <CopyButton text={url} name="endereço de assinatura" variant="secondary" size="md" className="shrink-0" />
          </div>
          <div className="flex flex-wrap gap-2">
            {subscribeLinks(url, name).map((l) => (
              <a key={l.label} href={l.href} {...(l.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})} className={buttonClass("secondary", "sm")}>
                <CalendarPlus aria-hidden /> {l.label}
              </a>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-[13px] leading-relaxed text-fg-muted">
          Endereço ativo, terminado em <span className="font-mono text-fg">{feed.tokenHint}</span>, criado em {formatDateTime(new Date(feed.createdAt))}.{" "}
          {feed.lastReadAt ? (
            <>
              Última leitura {formatRelative(new Date(feed.lastReadAt), new Date(now))} ({feed.readCount.toLocaleString("pt-BR")} no total).
            </>
          ) : (
            "Nenhum aplicativo leu ainda."
          )}
        </p>
      )}

      <form action={include} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-4">
        {id}
        {feed.includeApplications ? null : <input type="hidden" name="includeApplications" value="on" />}
        <p className="min-w-0 flex-1 basis-64 text-[13px] leading-relaxed text-fg-muted">
          {feed.includeApplications ? "Entrevistas e tarefas das candidaturas vão junto, com o nome da empresa." : "Só os eventos salvos vão neste endereço. Entrevistas e tarefas das candidaturas ficam de fora."}
        </p>
        <SubmitButton size="sm" variant="secondary">
          {feed.includeApplications ? "Tirar candidaturas" : "Incluir candidaturas"}
        </SubmitButton>
        {included && !included.ok ? <FormMessage state={included} /> : null}
      </form>

      <details className="group border-t border-line pt-4">
        <summary className="cursor-pointer text-[13px] font-medium text-fg hover:text-accent">Como assinar em cada aplicativo</summary>
        <dl className="mt-3 flex flex-col gap-3">
          {HOW_TO.map((h) => (
            <div key={h.app}>
              <dt className="text-[13px] font-medium text-fg-muted">{h.app}</dt>
              <dd className="text-[13px] leading-relaxed text-fg-subtle">{h.steps}</dd>
            </div>
          ))}
        </dl>
      </details>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-4">
        <form action={create}>
          {id}
          <ConfirmSubmit confirmLabel="Confirmar: o atual para de funcionar" icon={<RefreshCw aria-hidden />}>
            Trocar endereço
          </ConfirmSubmit>
        </form>
        <form action={revoke}>
          {id}
          <ConfirmSubmit confirmLabel="Confirmar: desativar" icon={<PowerOff aria-hidden />}>
            Desativar
          </ConfirmSubmit>
        </form>
        {created && !created.ok ? <FormMessage state={created} /> : null}
        {revoked && !revoked.ok ? <FormMessage state={revoked} /> : null}
      </div>
    </div>
  );
}
