"use client";

import { useActionState } from "react";
import Link from "@/components/ui/link";
import { CalendarPlus, CalendarX2, CircleCheck, ExternalLink, Loader2, PowerOff, RefreshCw, TriangleAlert } from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { pluralize } from "@/lib/utils";
import { calendarOptionsAction, connectCalendarAction, disconnectCalendarAction, syncCalendarAction } from "@/modules/calendars/actions";
import { CALENDARS } from "@/modules/calendars/catalog";
import type { CalendarView } from "@/modules/calendars/service";
import type { OAuthAppView } from "@/modules/oauth/apps";
import type { OAuthProvider } from "@/modules/oauth/catalog";
import type { FormState } from "@/lib/forms";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { buttonClass } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Checkbox } from "@/components/ui/field";
import { ConfirmSubmit, errorsFor, FormMessage, pickBool, SubmitButton } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";
import { OAuthAppDetails, OAuthAppSetup, type OAuthAppProps } from "./oauth-app";

/** Gravação dos eventos de um perfil no Google Agenda ou no Outlook: cadastrar o aplicativo, conectar e acompanhar. */

interface Props {
  provider: OAuthProvider;
  profileId: string;
  /** Nome do calendário na conta. */
  calendarName: string;
  app: OAuthAppView | null;
  /** Endereço de retorno que o cadastro do aplicativo precisa ter. */
  returnUrl: string;
  view: CalendarView | null;
  consented: boolean;
  terms: string;
  minorBlocked: boolean;
  /** Ligado, a menos que o celular já receba os avisos do Farol. */
  defaultReminders: boolean;
  now: Date;
}

function OptionSwitches({ provider, reminders, includeApplications }: { provider: OAuthProvider; reminders: boolean; includeApplications: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <Switch
        name="reminders"
        label="Levar os lembretes"
        help={provider === "google" ? "O Google Agenda avisa nos horários dos lembretes do Farol, até cinco por evento." : "O Outlook aceita um lembrete por compromisso: vai o mais perto do evento."}
        defaultChecked={reminders}
      />
      <Switch name="includeApplications" label="Incluir entrevistas e tarefas das candidaturas" help="Vão com a vaga e o nome da empresa." defaultChecked={includeApplications} />
    </div>
  );
}

function ConnectForm({ provider, profileId, view, consented, terms, defaultReminders }: Props) {
  const [state, action] = useActionState(connectCalendarAction, undefined);
  const { label } = CALENDARS[provider];
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="provider" value={provider} />
      <OptionSwitches
        provider={provider}
        reminders={pickBool(state, "reminders", view?.reminders ?? defaultReminders)}
        includeApplications={pickBool(state, "includeApplications", view?.includeApplications ?? false)}
      />
      {consented ? null : (
        <div className="rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
          <Checkbox name="consent" label={`Autorizo a gravação ${CALENDARS[provider].at}`} help={terms} aria-invalid={errorsFor(state, "consent") ? true : undefined} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="accent" pendingLabel={`Abrindo ${provider === "google" ? "o Google" : "a Microsoft"}…`}>
          <CalendarPlus aria-hidden /> {view ? "Conectar de novo" : `Conectar o ${label}`}
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

/** Quantos compromissos estão lá e o que ficou de fora, sem repetir o óbvio quando está tudo certo. */
function Summary({ provider, calendarName, view, now }: Pick<Props, "provider" | "calendarName" | "now"> & { view: CalendarView }) {
  const { at } = CALENDARS[provider];
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 [&_svg]:size-4" aria-hidden>
        {view.working ? <Loader2 className="animate-spin text-accent" /> : <CircleCheck className="text-success" />}
      </span>
      <div className="min-w-0 text-[13px] leading-relaxed text-fg-muted">
        <p className="text-sm font-medium text-fg">{view.working && !view.lastSyncAt ? "Fazendo a primeira gravação…" : `Conectado: calendário “${calendarName}”`}</p>
        <p>
          {view.written ? `${pluralize(view.written, "compromisso gravado", "compromissos gravados")}` : "Nenhum evento por vir para gravar"}
          {view.lastSyncAt ? `, conferido ${formatRelative(view.lastSyncAt, now)}.` : "."}
        </p>
        {view.removed ? <p>{view.removed === 1 ? "1 que você apagou por lá não volta." : `${view.removed} que você apagou por lá não voltam.`}</p> : null}
        {view.refused ? <p className="text-warning">{view.refused === 1 ? `1 não foi aceito ${at} e aparece só aqui.` : `${view.refused} não foram aceitos ${at} e aparecem só aqui.`}</p> : null}
      </div>
    </div>
  );
}

function Connected(props: Props & { view: CalendarView }) {
  const { provider, profileId, calendarName, view, now } = props;
  const [synced, sync] = useActionState(syncCalendarAction, undefined);
  const [saved, save] = useActionState(calendarOptionsAction, undefined);
  const { label, at, open } = CALENDARS[provider];
  const ids = (
    <>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="provider" value={provider} />
    </>
  );
  const gone = view.status === "gone";
  return (
    <div className="flex flex-col gap-5">
      <TaskRefresher active={view.working} intervalMs={3000} />
      {gone ? (
        <Notice tone="warning" icon={<CalendarX2 />} title={`O calendário do Farol foi apagado ${at}`}>
          Nada é gravado até você decidir. Criar de novo leva os eventos que ainda vêm.
        </Notice>
      ) : (
        <Summary provider={provider} calendarName={calendarName} view={view} now={now} />
      )}
      {view.status === "failing" ? (
        <Notice tone="warning" icon={<TriangleAlert />} title="A última gravação não terminou">
          {view.error} Próxima tentativa em {formatDateTime(view.nextSyncAt)}.
        </Notice>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <form action={sync}>
          {ids}
          {gone ? <input type="hidden" name="recreate" value="1" /> : null}
          <SubmitButton variant={gone ? "accent" : "secondary"} pendingLabel="Gravando…">
            {gone ? <CalendarPlus aria-hidden /> : <RefreshCw aria-hidden />} {gone ? "Criar de novo" : "Gravar agora"}
          </SubmitButton>
        </form>
        <a href={open} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost")}>
          Abrir o {label} <ExternalLink aria-hidden />
        </a>
        {/* O aviso acima já diz que o calendário sumiu. */}
        {gone && synced && !synced.ok ? null : <FormMessage state={synced} />}
      </div>
      {gone ? null : (
        <form action={save} className="flex flex-col gap-4 border-t border-line pt-5">
          {ids}
          <OptionSwitches provider={provider} reminders={view.reminders} includeApplications={view.includeApplications} />
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton pendingLabel="Salvando…">Salvar opções</SubmitButton>
            <FormMessage state={saved} />
          </div>
        </form>
      )}
    </div>
  );
}

function DisconnectForm({ provider, profileId, calendarName, view, state, action }: Pick<Props, "provider" | "profileId" | "calendarName"> & { view: CalendarView; state: FormState; action: (fd: FormData) => void }) {
  const { at } = CALENDARS[provider];
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-line pt-5">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="provider" value={provider} />
      {view.status === "expired" ? (
        <p className="text-[13px] leading-relaxed text-fg-subtle">
          Sem a autorização, o Farol não consegue apagar o calendário “{calendarName}”. Se não quiser mais ele, apague {at}.
        </p>
      ) : view.status === "gone" ? null : (
        <Checkbox name="deleteCalendar" label={`Apagar também o calendário “${calendarName}” da minha conta`} help="Sem marcar, o que já foi gravado continua lá, sem novas mudanças." />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <ConfirmSubmit confirmLabel="Confirmar: desconectar" variant="secondary" icon={<PowerOff aria-hidden />}>
          Desconectar
        </ConfirmSubmit>
        {state && !state.ok ? <FormMessage state={state} /> : null}
      </div>
    </form>
  );
}

export function CalendarConnection(props: Props) {
  const { provider, profileId, app, view, returnUrl, minorBlocked } = props;
  const setup: OAuthAppProps = {
    provider,
    profileId,
    returnUrl,
    withoutAzure: (
      <>
        Sem isso, use o{" "}
        <Link href="/eventos/calendario/configurar" className="text-accent hover:underline">
          endereço de assinatura
        </Link>
        : os eventos aparecem no Outlook do mesmo jeito, só que com mais demora.
      </>
    ),
  };
  // Fica aqui, e não no formulário, porque ele some junto com a conexão.
  const [left, disconnect] = useActionState(disconnectCalendarAction, undefined);
  const { label } = CALENDARS[provider];
  const blocked = minorBlocked ? <GuardianNotice profileId={profileId}>Sem ela, nada deste perfil é gravado {CALENDARS[provider].at}.</GuardianNotice> : null;
  const connected = view && view.status !== "expired";
  return (
    <div className="flex flex-col gap-5">
      {left?.ok && !view ? <FormMessage state={left} /> : null}
      {blocked}
      {view?.status === "expired" ? (
        <Notice tone="danger" icon={<TriangleAlert />} title={`O ${label} precisa ser conectado de novo`}>
          {view.error} O que já foi gravado continua lá; os eventos novos esperam.
        </Notice>
      ) : null}
      {connected ? <Connected {...props} view={view} /> : blocked ? null : app ? <ConnectForm {...props} /> : <OAuthAppSetup {...setup} />}
      {view ? <DisconnectForm provider={provider} profileId={profileId} calendarName={props.calendarName} view={view} state={left} action={disconnect} /> : null}
      {app ? <OAuthAppDetails {...setup} app={app} /> : null}
    </div>
  );
}
