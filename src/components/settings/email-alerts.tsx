"use client";

import { useActionState } from "react";
import { KeyRound, MailCheck, PowerOff, RefreshCw, ShieldAlert } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { createAlertTokenAction, revokeEmailAlertsAction } from "@/modules/alerts/actions";
import { alertScript } from "@/modules/alerts/script";
import type { AlertsStatus } from "@/modules/alerts/service";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { CopyButton } from "@/components/ui/copy-button";
import { Checkbox } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";
import { AlertsStatusBadge } from "./alerts-status-badge";
import { ScriptBox } from "./script-box";

export interface InboxView {
  status: AlertsStatus;
  hint: string;
  createdAt: string;
  lastReceivedAt: string | null;
  emailsReceived: number;
  jobsFound: number;
  emailsWithoutJobs: number;
}

const STEPS = [
  "Abra script.google.com com a conta do Gmail que recebe os alertas e clique em “Novo projeto”.",
  "Apague o conteúdo do editor, cole o script e salve (Ctrl+S).",
  "No topo do editor, escolha a função “instalarFarol” e clique em Executar.",
  "O Google pede autorização. Como o script é seu e não passou pela verificação do Google, aparece o aviso “O Google não verificou este app”: clique em Avançado › Acessar (não seguro) e permita. O script lê o Gmail dentro da sua conta, mas só envia ao Farol os e-mails dos REMETENTES da lista.",
  "Pronto: o script roda sozinho a cada 15 minutos. Os números nesta página mostram os alertas recebidos.",
];

/** Quem já tem o projeto só troca o conteúdo: o agendamento continua valendo. */
const REPLACE_STEP = "Já tem este script? Abra o projeto que você criou em script.google.com, troque todo o conteúdo pelo novo e salve. Ele continua rodando sozinho.";

function InstallSteps() {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-fg-muted">
      {STEPS.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  );
}

export function EmailAlertsSetup({
  profileId,
  appUrl,
  inbox,
  consented,
  terms,
  minorBlocked,
}: {
  profileId: string;
  appUrl: string;
  inbox: InboxView | null;
  consented: boolean;
  terms: string;
  minorBlocked: boolean;
}) {
  const [created, createAction] = useActionState(createAlertTokenAction, undefined);
  const [revoked, revokeAction] = useActionState(revokeEmailAlertsAction, undefined);
  const token = created?.ok ? created.data?.token : undefined;

  if (token)
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="success" icon={<KeyRound />} title="Token gerado">
          O script abaixo já está com o endereço deste Farol e o token deste perfil. Copie agora: por segurança, o token não aparece de novo (o Farol guarda só uma
          impressão dele). Se perder, gere outro.
        </Notice>
        <ScriptBox script={alertScript(appUrl, token)} />
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-fg">Como instalar</p>
          <InstallSteps />
          <p className="text-[13px] leading-relaxed text-fg-muted">{REPLACE_STEP}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={token} label="Copiar só o token" variant="secondary" />
        </div>
      </div>
    );

  if (inbox)
    return (
      <div className="flex flex-col gap-4">
        {inbox.status === "blocked" ? <GuardianNotice profileId={profileId}>Os alertas deste perfil estão parados. Eles voltam sozinhos depois dela (LGPD, art. 14).</GuardianNotice> : null}
        {inbox.status === "outdated" ? (
          <Notice tone="warning" icon={<ShieldAlert />} title="Troque o script na sua conta do Google">
            O que está instalado é de uma versão antiga: quando você responde ou encaminha um alerta, ele envia também essa mensagem ao Farol. O novo só envia os
            alertas. Clique em “Gerar novo token”, copie o script e, em script.google.com, abra o projeto que você já tem, troque todo o conteúdo e salve.
          </Notice>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <AlertsStatusBadge status={inbox.status} />
          <span className="text-[13px] text-fg-muted">
            Token terminado em <code className="text-fg">…{inbox.hint}</code>, gerado em {formatDateTime(new Date(inbox.createdAt))}
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "E-mails recebidos", value: inbox.emailsReceived },
            { label: "Vagas extraídas", value: inbox.jobsFound },
            { label: "E-mails sem vagas reconhecidas", value: inbox.emailsWithoutJobs },
            { label: "Último alerta", value: inbox.lastReceivedAt ? formatDateTime(new Date(inbox.lastReceivedAt)) : "Nenhum ainda" },
          ].map((s) => (
            <div key={s.label} className="rounded-lg border border-line px-3 py-2.5">
              <dt className="text-xs text-fg-subtle">{s.label}</dt>
              <dd className="mt-1 text-sm font-medium text-fg tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
        {inbox.emailsReceived > 0 && inbox.emailsWithoutJobs === inbox.emailsReceived ? (
          <Notice tone="warning" icon={<ShieldAlert />}>
            Nenhum dos e-mails recebidos trazia links de vagas reconhecidos. Confira se os REMETENTES do script são os que mandam os seus alertas e se os links levam a
            um dos sites listados abaixo.
          </Notice>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <form action={createAction}>
            <input type="hidden" name="_profileId" value={profileId} />
            <ConfirmSubmit confirmLabel="Confirmar: o token atual deixa de valer" icon={<RefreshCw aria-hidden />}>
              Gerar novo token
            </ConfirmSubmit>
          </form>
          <form action={revokeAction}>
            <input type="hidden" name="_profileId" value={profileId} />
            <ConfirmSubmit confirmLabel="Confirmar desativação" icon={<PowerOff aria-hidden />}>
              Desativar
            </ConfirmSubmit>
          </form>
        </div>
        <FormMessage state={created} />
        <FormMessage state={revoked} />
        <details className="group rounded-lg border border-line px-4 py-3">
          <summary className="cursor-pointer text-[13px] text-fg">Ver o script de novo (sem o token)</summary>
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-xs text-fg-subtle">
              Troque COLE_AQUI_O_TOKEN pelo token que você guardou. Se não tiver mais o token, gere um novo: o script já vem preenchido.
            </p>
            <ScriptBox script={alertScript(appUrl, null)} />
            <InstallSteps />
          </div>
        </details>
      </div>
    );

  if (minorBlocked)
    return (
      <GuardianNotice profileId={profileId}>Em perfis de menor de idade, os alertas por e-mail só ligam depois dela (LGPD, art. 14).</GuardianNotice>
    );

  return (
    <form action={createAction} className="flex flex-col gap-4">
      <input type="hidden" name="_profileId" value={profileId} />
      {consented ? (
        <p className="text-[13px] text-fg-muted">A autorização deste perfil já está registrada. Gere o token para montar o script.</p>
      ) : (
        <Checkbox name="consent" required label="Autorizo o recebimento dos meus alertas de vagas" help={terms} />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="sm" variant="accent" pendingLabel="Gerando…">
          <MailCheck aria-hidden /> Ativar e gerar o script
        </SubmitButton>
        <FormMessage state={created} />
      </div>
      <FormMessage state={revoked} />
    </form>
  );
}
