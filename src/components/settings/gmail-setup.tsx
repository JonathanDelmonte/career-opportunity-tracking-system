"use client";

import { useActionState } from "react";
import { CircleCheck, KeyRound, MailCheck, PowerOff, RefreshCw, Send, TriangleAlert } from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { connectEmailSenderAction, createEmailSenderAction, removeEmailSenderAction, testEmailSenderAction } from "@/modules/applications/settings-actions";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, pickValue } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";
import { ScriptBox } from "./script-box";

/** Situação da conexão, sem o segredo do script. */
export interface SenderView {
  status: "pending" | "ok" | "error";
  lastError: string | null;
  verifiedAt: Date | null;
  remainingQuota: number | null;
  sentCount: number;
  lastSentAt: Date | null;
}

const STEPS = [
  "Abra script.google.com com a conta do Gmail que vai enviar e clique em “Novo projeto”.",
  "Apague o que estiver no editor, cole o script e salve (Ctrl+S).",
  "Clique em Implantar › Nova implantação. Na engrenagem, escolha “App da Web”.",
  "Em “Executar como”, deixe “Eu”. Em “Quem pode acessar”, escolha “Qualquer pessoa” (não a opção com Conta do Google). Clique em Implantar.",
  "O Google pede autorização. Como o script é seu e não passou pela verificação do Google, aparece “O Google não verificou este app”: clique em Avançado › Acessar (não seguro) e permita. A única permissão é enviar e-mails como você.",
  "Copie o “URL do app da Web”, que termina em /exec, e cole abaixo.",
];

function InstallSteps() {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-fg-muted">
      {STEPS.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  );
}

function UrlForm({ profileId }: { profileId: string }) {
  const [state, action] = useActionState(connectEmailSenderAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <Field label="Endereço do App da Web" htmlFor="script-url" hint="O Farol chama o endereço e confere se é o script deste perfil.">
        <Input
          id="script-url"
          name="url"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          maxLength={300}
          placeholder="https://script.google.com/macros/s/…/exec"
          defaultValue={pickValue(state, "url", "")}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="accent" pendingLabel="Conferindo…">
          <MailCheck aria-hidden /> Conectar
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function GmailSetup({
  profileId,
  sender,
  consented,
  terms,
  minorBlocked,
  now,
}: {
  profileId: string;
  sender: SenderView | null;
  consented: boolean;
  terms: string;
  /** Menor de idade sem a autorização do responsável registrada. */
  minorBlocked: boolean;
  now: Date;
}) {
  const [created, create] = useActionState(createEmailSenderAction, undefined);
  const [tested, test] = useActionState(testEmailSenderAction, undefined);
  const [removed, remove] = useActionState(removeEmailSenderAction, undefined);
  const script = created?.ok ? created.data?.script : undefined;

  if (minorBlocked)
    return (
      <GuardianNotice profileId={profileId}>Em perfis de menor de idade, o envio pelo Gmail só liga depois dela.</GuardianNotice>
    );

  // O script recém-gerado fica na tela até o endereço dele ser aceito.
  if (script && sender?.status !== "ok")
    return (
      <div className="flex flex-col gap-5">
        <Notice tone="success" icon={<KeyRound />} title="Script pronto">
          Copie agora: por segurança, ele não aparece de novo. Dentro dele vai um segredo que só o script e este Farol têm; não compartilhe.
        </Notice>
        <ScriptBox script={script} />
        <InstallSteps />
        <UrlForm profileId={profileId} />
      </div>
    );

  const regenerate = (label: string) => (
    <form action={create}>
      <input type="hidden" name="_profileId" value={profileId} />
      <ConfirmSubmit confirmLabel="Confirmar: o script atual deixa de valer" icon={<RefreshCw aria-hidden />}>
        {label}
      </ConfirmSubmit>
    </form>
  );
  const turnOff = (
    <form action={remove}>
      <input type="hidden" name="_profileId" value={profileId} />
      <ConfirmSubmit confirmLabel="Confirmar: cancela os e-mails na fila" icon={<PowerOff aria-hidden />}>
        Desligar
      </ConfirmSubmit>
    </form>
  );

  if (sender?.status === "ok")
    return (
      <div className="flex flex-col gap-5">
        <Notice tone="success" icon={<CircleCheck />} title="Conectado">
          As candidaturas por e-mail que você aprovar saem da sua conta do Gmail, uma a uma, dentro dos seus limites.
        </Notice>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3">
          {[
            { label: "Enviados pelo Farol", value: String(sender.sentCount) },
            { label: "Último envio", value: sender.lastSentAt ? formatRelative(sender.lastSentAt, now) : "Nenhum ainda" },
            { label: "Conferido", value: sender.verifiedAt ? formatDateTime(sender.verifiedAt) : "Ainda não" },
          ].map((f) => (
            <div key={f.label} className="bg-ink-900 px-4 py-3 last:odd:col-span-2 sm:last:odd:col-span-1">
              <dt className="text-xs text-fg-subtle">{f.label}</dt>
              <dd className="num mt-1 text-sm font-medium text-fg">{f.value}</dd>
            </div>
          ))}
        </dl>
        {sender.remainingQuota === 0 ? (
          <Notice tone="warning" icon={<TriangleAlert />}>
            A cota diária de envio da sua conta do Google acabou. Os e-mails aprovados saem quando o Google liberar de novo.
          </Notice>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <form action={test}>
            <input type="hidden" name="_profileId" value={profileId} />
            <SubmitButton size="sm" variant="secondary" pendingLabel="Enviando…">
              <Send aria-hidden /> Mandar um teste para mim
            </SubmitButton>
          </form>
          {regenerate("Gerar outro script")}
          {turnOff}
        </div>
        <FormMessage state={tested} />
        <FormMessage state={removed} />
        {created && !created.ok ? <FormMessage state={created} /> : null}
      </div>
    );

  if (sender)
    return (
      <div className="flex flex-col gap-5">
        {sender.lastError ? (
          <Notice tone="danger" icon={<TriangleAlert />} title="O script não respondeu como esperado">
            {sender.lastError}
          </Notice>
        ) : (
          <Notice tone="warning" icon={<KeyRound />} title="Falta colar o endereço do script">
            Você já gerou o script deste perfil. Se perdeu o texto antes de instalar, gere outro.
          </Notice>
        )}
        <UrlForm profileId={profileId} />
        <details className="group rounded-xl border border-line px-4 py-3">
          <summary className="cursor-pointer text-[13px] text-fg-muted hover:text-fg">Ver o passo a passo de novo</summary>
          <div className="mt-3">
            <InstallSteps />
          </div>
        </details>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          {regenerate("Gerar outro script")}
          {turnOff}
        </div>
        {created && !created.ok ? <FormMessage state={created} /> : null}
        <FormMessage state={removed} />
      </div>
    );

  return (
    <form action={create} className="flex flex-col gap-4">
      <input type="hidden" name="_profileId" value={profileId} />
      <p className="text-[13px] leading-relaxed text-fg-muted">
        O Farol gera um script pequeno, você cola na sua conta do Google e pronto: leva uns cinco minutos, é gratuito e não pede a sua senha. Enquanto não conectar, a
        candidatura abre o e-mail já escrito no seu Gmail, e você anexa o currículo.
      </p>
      {consented ? null : (
        <div className="rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
          <Checkbox name="consent" label="Autorizo o envio de candidaturas pelo meu Gmail" help={terms} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="accent" pendingLabel="Gerando…">
          <KeyRound aria-hidden /> Gerar o script
        </SubmitButton>
        {created && !created.ok ? <FormMessage state={created} /> : null}
        <FormMessage state={removed} />
      </div>
    </form>
  );
}
