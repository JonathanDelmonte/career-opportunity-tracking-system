"use client";

import { useActionState, type ReactNode } from "react";
import { CircleCheck, KeyRound, Loader2, MailSearch, PowerOff, RefreshCw, TriangleAlert } from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { pluralize } from "@/lib/utils";
import type { FormState } from "@/lib/forms";
import type { OAuthAppView } from "@/modules/oauth/apps";
import type { OAuthProvider } from "@/modules/oauth/catalog";
import { connectOutlookMailAction, createReplyTokenAction, disconnectMailboxAction, readOutlookAction } from "@/modules/replies/actions";
import { REPLY_MANIFEST, replyScript } from "@/modules/replies/script";
import type { MailboxView } from "@/modules/replies/mailboxes";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { Disclosure } from "@/components/ui/disclosure";
import { Checkbox } from "@/components/ui/field";
import { ConfirmSubmit, errorsFor, FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";
import { OAuthAppDetails, OAuthAppSetup, Out, type OAuthAppProps } from "./oauth-app";
import { ScriptBox } from "./script-box";

/** Ligar a caixa de e-mail de um perfil para o Farol reconhecer as respostas das empresas. */

interface Props {
  profileId: string;
  view: MailboxView | null;
  consented: boolean;
  terms: string;
  /** Menor de idade sem a autorização do responsável registrada. */
  minorBlocked: boolean;
  now: Date;
}

function Consent({ label, terms, state }: { label: string; terms: string; state: FormState }) {
  return (
    <div className="rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
      <Checkbox name="consent" label={label} help={terms} aria-invalid={errorsFor(state, "consent") ? true : undefined} />
    </div>
  );
}

function Working({ busy, title, children }: { busy: boolean; title: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 [&_svg]:size-4" aria-hidden>
        {busy ? <Loader2 className="animate-spin text-accent" /> : <CircleCheck className="text-success" />}
      </span>
      <div className="min-w-0 text-[13px] leading-relaxed text-fg-muted">
        <p className="text-sm font-medium text-fg">{title}</p>
        <p>{children}</p>
      </div>
    </div>
  );
}

const counted = (v: MailboxView) => `${pluralize(v.checked, "mensagem conferida", "mensagens conferidas")}, ${pluralize(v.recognized, "resposta reconhecida", "respostas reconhecidas")}`;

function TurnOff({ provider, profileId, view, state, action }: { provider: OAuthProvider; profileId: string; view: MailboxView; state: FormState; action: (fd: FormData) => void }) {
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-line pt-5">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="provider" value={provider} />
      {view.pending ? (
        <Checkbox
          name="deletePending"
          label={view.pending === 1 ? "Apagar também a mensagem que ainda não conferi" : `Apagar também as ${view.pending} mensagens que ainda não conferi`}
          help="Sem marcar, elas continuam em Candidaturas. As que você já confirmou ficam no histórico delas."
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <ConfirmSubmit confirmLabel="Confirmar: desligar" variant="secondary" icon={<PowerOff aria-hidden />}>
          Desligar
        </ConfirmSubmit>
        {state && !state.ok ? <FormMessage state={state} /> : null}
      </div>
    </form>
  );
}

// ───────────────────────────── Gmail ─────────────────────────────

function InstallSteps({ script }: { script: string }) {
  return (
    <ol className="list-decimal space-y-3 pl-5 text-[13px] leading-relaxed text-fg-muted">
      <li>
        Com a conta do Gmail em que as empresas respondem, abra <Out href="https://script.google.com">script.google.com</Out> e clique em “Novo projeto”.
      </li>
      <li>
        <p className="mb-2">Apague o que está no editor e cole o script:</p>
        <ScriptBox script={script} rows={6} />
      </li>
      <li>Abra as configurações do projeto (a engrenagem à esquerda) e marque a opção que mostra o arquivo de manifesto “appsscript.json” no editor.</li>
      <li>
        <p className="mb-2">Volte ao editor, abra esse arquivo, apague o que está nele, cole o texto abaixo e salve tudo (Ctrl+S). É ele que limita o script a ler o Gmail, sem poder enviar, apagar ou mudar nada:</p>
        <ScriptBox script={REPLY_MANIFEST} file="appsscript.json" rows={6} />
      </li>
      <li>De volta ao arquivo do script, escolha a função “instalarFarol” no topo do editor e clique em Executar.</li>
      <li>
        O Google pede autorização. Como o script é seu e não passou pela verificação do Google, aparece o aviso “O Google não verificou este app”: clique em Avançado › Acessar (não seguro). As permissões
        são ler o Gmail, falar com o endereço deste Farol e rodar sozinho.
      </li>
      <li>Pronto. Ele roda a cada 15 minutos, e esta página mostra o primeiro contato.</li>
    </ol>
  );
}

export function GmailReplies({ profileId, appUrl, view, consented, terms, minorBlocked, now }: Props & { appUrl: string }) {
  const [created, create] = useActionState(createReplyTokenAction, undefined);
  // Fica aqui, e não no formulário, porque ele some quando a leitura é desligada.
  const [left, disconnect] = useActionState(disconnectMailboxAction, undefined);
  const token = created?.ok ? created.data?.token : undefined;
  const waiting = view?.status === "waiting";

  // O script recém-gerado fica na tela até o primeiro contato dele.
  if (token && waiting)
    return (
      <div className="flex flex-col gap-5">
        <TaskRefresher active intervalMs={10_000} />
        <Notice tone="success" icon={<KeyRound />} title="Script pronto">
          Copie agora: ele leva um token que não aparece de novo. Com o token dá para enviar mensagens a este perfil e ver os nomes das empresas e das vagas que o Farol procura, então não compartilhe o script.
        </Notice>
        <InstallSteps script={replyScript(appUrl, token)} />
      </div>
    );

  if (!view)
    return minorBlocked ? null : (
      <form action={create} className="flex flex-col gap-5" noValidate>
        <input type="hidden" name="_profileId" value={profileId} />
        <p className="text-[13px] leading-relaxed text-fg-muted">
          Quem lê é um script seu, dentro da sua conta do Google, só com permissão de leitura. O Farol não recebe acesso ao Gmail: diz ao script quais empresas procurar e recebe apenas as mensagens que combinam.
        </p>
        {consented ? null : <Consent label="Autorizo o reconhecimento das respostas no meu Gmail" terms={terms} state={created} />}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variant="accent" pendingLabel="Gerando…">
            <MailSearch aria-hidden /> Gerar o script
          </SubmitButton>
          <FormMessage state={created?.ok ? left : (created ?? left)} />
        </div>
      </form>
    );

  return (
    <div className="flex flex-col gap-5">
      <TaskRefresher active={waiting} intervalMs={10_000} />
      {waiting ? (
        <Notice tone="warning" icon={<TriangleAlert />} title="Falta instalar o script">
          Ele ainda não falou com este Farol. Se você não guardou o script, gere outro: o token anterior deixa de valer.
        </Notice>
      ) : view.status === "silent" ? (
        <Notice tone="danger" icon={<TriangleAlert />} title="O script parou de falar com o Farol">
          O último contato foi {formatRelative(view.lastSeenAt!, now)}. No projeto dele, em <Out href="https://script.google.com">script.google.com</Out>, veja se o acionador “lerRespostas” ainda está lá e se a última execução deu erro.
          Gerar um script novo também resolve.
        </Notice>
      ) : (
        <Working busy={false} title="O script está funcionando">
          Último contato {formatRelative(view.lastSeenAt!, now)}. {counted(view)}.
        </Working>
      )}
      <Disclosure icon={<KeyRound />} title="Script" summary={`Token terminado em …${view.tokenHint}, gerado em ${formatDateTime(view.connectedAt)}`}>
        <div className="flex flex-col gap-5">
          <form action={create} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="_profileId" value={profileId} />
            <ConfirmSubmit confirmLabel="Confirmar: o script atual deixa de valer" variant="secondary" icon={<RefreshCw aria-hidden />}>
              Gerar outro script
            </ConfirmSubmit>
            {created && !created.ok ? <FormMessage state={created} /> : null}
          </form>
          <p className="border-t border-line pt-5 text-[13px] text-fg-muted">Abaixo, o mesmo script sem o token: troque COLE_AQUI_O_TOKEN pelo que você guardou.</p>
          <InstallSteps script={replyScript(appUrl, null)} />
        </div>
      </Disclosure>
      <TurnOff provider="google" profileId={profileId} view={view} state={left} action={disconnect} />
    </div>
  );
}

// ───────────────────────────── Outlook ─────────────────────────────

export function OutlookReplies({ profileId, view, consented, terms, minorBlocked, now, app, returnUrl }: Props & { app: OAuthAppView | null; returnUrl: string }) {
  const [connected, connect] = useActionState(connectOutlookMailAction, undefined);
  const [readNow, read] = useActionState(readOutlookAction, undefined);
  const [left, disconnect] = useActionState(disconnectMailboxAction, undefined);
  const setup: OAuthAppProps = { provider: "microsoft", profileId, returnUrl, withoutAzure: "Sem isso, use o Gmail ou cole os e-mails na página de cada candidatura." };
  const live = view && view.status !== "expired" ? view : null;
  return (
    <div className="flex flex-col gap-5">
      <TaskRefresher active={Boolean(live?.working)} intervalMs={3000} />
      {left?.ok && !view ? <FormMessage state={left} /> : null}
      {view?.status === "expired" ? (
        <Notice tone="danger" icon={<TriangleAlert />} title="O Outlook precisa ser conectado de novo">
          {view.error} Ao conectar, o Farol volta até onde tinha parado.
        </Notice>
      ) : null}
      {live ? (
        <>
          <Working busy={live.working} title={live.working ? "Lendo as mensagens…" : "Conectado"}>
            {live.lastSeenAt ? `Última leitura ${formatRelative(live.lastSeenAt, now)}. ${counted(live)}.` : "A primeira leitura cobre os últimos 14 dias."}
          </Working>
          {live.status === "failing" ? (
            <Notice tone="warning" icon={<TriangleAlert />} title="A última leitura não terminou">
              {live.error} {live.nextReadAt ? `Próxima tentativa em ${formatDateTime(live.nextReadAt)}.` : ""}
            </Notice>
          ) : null}
          <form action={read} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="_profileId" value={profileId} />
            <SubmitButton variant="secondary" pendingLabel="Lendo…">
              <RefreshCw aria-hidden /> Ler agora
            </SubmitButton>
            <FormMessage state={readNow} />
          </form>
        </>
      ) : minorBlocked ? null : app ? (
        <form action={connect} className="flex flex-col gap-5" noValidate>
          <input type="hidden" name="_profileId" value={profileId} />
          <p className="text-[13px] leading-relaxed text-fg-muted">
            A Microsoft não oferece uma permissão menor: ela alcança a caixa inteira, só para leitura. O Farol vê quem enviou, o assunto e a data das mensagens novas e abre só as que parecem falar de um processo seletivo.
          </p>
          {consented ? null : <Consent label="Autorizo o reconhecimento das respostas no meu Outlook" terms={terms} state={connected} />}
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton variant="accent" pendingLabel="Abrindo a Microsoft…">
              <MailSearch aria-hidden /> {view ? "Conectar de novo" : "Conectar o Outlook"}
            </SubmitButton>
            <FormMessage state={connected} />
          </div>
        </form>
      ) : (
        <Disclosure icon={<KeyRound />} title="Cadastrar o aplicativo de login" summary="Cinco passos no site da Microsoft, com uma conta do Azure. O mesmo aplicativo serve para gravar na agenda do Outlook.">
          <OAuthAppSetup {...setup} />
        </Disclosure>
      )}
      {view ? <TurnOff provider="microsoft" profileId={profileId} view={view} state={left} action={disconnect} /> : null}
      {app ? <OAuthAppDetails {...setup} app={app} /> : null}
    </div>
  );
}
