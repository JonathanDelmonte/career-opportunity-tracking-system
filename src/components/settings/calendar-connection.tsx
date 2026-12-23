"use client";

import { useActionState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarCheck2, CalendarPlus, CalendarX2, CircleCheck, ExternalLink, Info, KeyRound, Loader2, PowerOff, RefreshCw, TriangleAlert } from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { pluralize } from "@/lib/utils";
import { calendarOptionsAction, connectCalendarAction, disconnectCalendarAction, removeOAuthAppAction, saveOAuthAppAction, syncCalendarAction } from "@/modules/calendars/actions";
import { CALENDARS } from "@/modules/calendars/catalog";
import type { CalendarView } from "@/modules/calendars/service";
import type { OAuthAppView } from "@/modules/oauth/apps";
import type { OAuthProvider } from "@/modules/oauth/catalog";
import type { FormState } from "@/lib/forms";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { buttonClass } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { CopyButton } from "@/components/ui/copy-button";
import { Disclosure } from "@/components/ui/disclosure";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, errorsFor, FormMessage, pickBool, pickValue, SubmitButton } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";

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

function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
      {children}
    </a>
  );
}

const STEPS: Record<OAuthProvider, ReactNode[]> = {
  google: [
    <>
      Com a conta do Google onde fica a sua agenda, abra a <Out href="https://console.cloud.google.com/auth/overview/personal">criação do aplicativo no modo pessoal</Out> (Personal mode). Nele, só a sua conta consegue conectar, e o Google não exige verificação.
    </>,
    <>Em “Application type”, escolha “Web application”. Em “Authorized redirect URIs”, cole o endereço de retorno abaixo, sem mudar nada.</>,
    <>Aceite os termos e clique em “Continue”. Copie o “Client ID” e o “Client secret” antes de fechar a janela: o segredo não aparece de novo.</>,
    <>
      No mesmo projeto, <Out href="https://console.cloud.google.com/flows/enableapi?apiid=calendar-json.googleapis.com">ative a Google Calendar API</Out>. O uso é gratuito.
    </>,
  ],
  microsoft: [
    <>
      Entre no <Out href="https://entra.microsoft.com">Centro de administração do Microsoft Entra</Out> e abra “Registros do aplicativo” › “Novo registro”.
    </>,
    <>Em “Tipos de conta com suporte”, escolha “Qualquer locatário do Entra ID + contas pessoais da Microsoft” e clique em “Registrar”.</>,
    <>Em “Gerenciar” › “Autenticação” › “Adicionar URI de Redirecionamento”, escolha “Web”, cole o endereço de retorno abaixo e clique em “Configurar”.</>,
    <>Na página “Visão geral”, copie o “ID do aplicativo (cliente)”.</>,
    <>Em “Certificados e segredos” › “Segredos do cliente”, crie um “Novo segredo do cliente” e copie o valor na hora: ele não aparece de novo. Vale por até 24 meses; quando vencer, crie outro e troque aqui.</>,
  ],
};

function AppForm({ provider, profileId, clientId, saveLabel }: { provider: OAuthProvider; profileId: string; clientId: string; saveLabel: string }) {
  const [state, action] = useActionState(saveOAuthAppAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  const [idLabel, secretLabel] = provider === "google" ? ["ID do cliente (Client ID)", "Chave secreta (Client secret)"] : ["ID do aplicativo (cliente)", "Valor do segredo do cliente"];
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="provider" value={provider} />
      <Field label={idLabel} htmlFor="clientId" error={e("clientId")}>
        <Input
          id="clientId"
          name="clientId"
          autoComplete="off"
          spellCheck={false}
          maxLength={300}
          placeholder={provider === "google" ? "000000000000-abc….apps.googleusercontent.com" : "00000000-0000-0000-0000-000000000000"}
          defaultValue={pickValue(state, "clientId", clientId)}
          aria-invalid={e("clientId") ? true : undefined}
        />
      </Field>
      <Field label={secretLabel} htmlFor="clientSecret" error={e("clientSecret")} hint="Fica criptografada no Farol e nunca volta para a tela.">
        <Input id="clientSecret" name="clientSecret" type="password" autoComplete="off" spellCheck={false} maxLength={300} aria-invalid={e("clientSecret") ? true : undefined} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="accent" pendingLabel="Salvando…">
          <KeyRound aria-hidden /> {saveLabel}
        </SubmitButton>
        {/* Um erro de campo já aparece junto dele. */}
        {state?.ok || !state?.fieldErrors ? <FormMessage state={state} /> : null}
      </div>
    </form>
  );
}

/** Passo a passo do cadastro do aplicativo, com o endereço de retorno e o formulário. */
function AppSetup({ provider, profileId, returnUrl, clientId = "", saveLabel = "Salvar aplicativo" }: Pick<Props, "provider" | "profileId" | "returnUrl"> & { clientId?: string; saveLabel?: string }) {
  return (
    <div className="flex flex-col gap-5">
      {provider === "microsoft" ? (
        <Notice tone="warning" icon={<TriangleAlert />} title="Precisa de uma conta do Azure com assinatura ativa">
          A Microsoft só deixa registrar aplicativos num diretório do Azure: uma conta do Outlook.com sozinha não basta. Sem isso, use o{" "}
          <Link href="/eventos/calendario/configurar" className="text-accent hover:underline">
            endereço de assinatura
          </Link>
          : os eventos aparecem no Outlook do mesmo jeito, só que com mais demora.
        </Notice>
      ) : null}
      <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-fg-muted">
        {STEPS[provider].map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <Field label="Endereço de retorno" htmlFor="returnUrl">
        <div className="flex items-center gap-2">
          <Input id="returnUrl" readOnly value={returnUrl} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
          <CopyButton text={returnUrl} name="endereço de retorno" variant="secondary" size="md" className="shrink-0" />
        </div>
      </Field>
      <AppForm provider={provider} profileId={profileId} clientId={clientId} saveLabel={saveLabel} />
    </div>
  );
}

/** Aplicativo em uso, com a troca e a remoção recolhidas. */
function AppDetails({ provider, profileId, returnUrl, app }: Pick<Props, "provider" | "profileId" | "returnUrl"> & { app: OAuthAppView }) {
  const [removed, remove] = useActionState(removeOAuthAppAction, undefined);
  return (
    <Disclosure icon={<KeyRound />} title={app.own ? "Aplicativo de login" : "Usar um aplicativo seu"} summary={app.own ? <span className="break-all">{app.clientId}</span> : `Hoje, a conexão usa o aplicativo desta instalação.`}>
      <div className="flex flex-col gap-5">
        <AppSetup provider={provider} profileId={profileId} returnUrl={returnUrl} clientId={app.own ? app.clientId : ""} saveLabel={app.own ? "Trocar aplicativo" : "Salvar aplicativo"} />
        {app.own ? (
          <form action={remove} className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <input type="hidden" name="_profileId" value={profileId} />
            <input type="hidden" name="provider" value={provider} />
            <ConfirmSubmit confirmLabel="Confirmar: remover aplicativo">Remover aplicativo</ConfirmSubmit>
            <FormMessage state={removed} />
          </form>
        ) : null}
      </div>
    </Disclosure>
  );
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
      {connected ? <Connected {...props} view={view} /> : blocked ? null : app ? <ConnectForm {...props} /> : <AppSetup provider={provider} profileId={profileId} returnUrl={returnUrl} />}
      {view ? <DisconnectForm provider={provider} profileId={profileId} calendarName={props.calendarName} view={view} state={left} action={disconnect} /> : null}
      {app ? <AppDetails provider={provider} profileId={profileId} returnUrl={returnUrl} app={app} /> : null}
    </div>
  );
}

/** Como terminou a volta da página de login. */
export function ReturnMessage({ tone, children }: { tone: "success" | "warning"; children: ReactNode }) {
  return (
    <div role="status">
      <Notice tone={tone} icon={tone === "success" ? <CalendarCheck2 /> : <Info />}>
        {children}
      </Notice>
    </div>
  );
}
