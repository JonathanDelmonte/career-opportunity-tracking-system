"use client";

import { useActionState, useState } from "react";
import { Check, Copy, Download, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { changePasswordAction, confirmTotpAction, disableTotpAction, startTotpAction } from "@/modules/auth/actions";
import { PASSWORD_HINT, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/modules/auth/policy";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/layout";

export function ChangePasswordForm() {
  const [state, action] = useActionState(changePasswordAction, undefined);
  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      <Field label="Senha atual" htmlFor="pw-current" error={errorsFor(state, "current")}>
        <Input id="pw-current" name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field
        label="Nova senha"
        htmlFor="pw-next"
        error={errorsFor(state, "next")}
        hint={PASSWORD_HINT}
      >
        <Input id="pw-next" name="next" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} required />
      </Field>
      <Field label="Confirmar nova senha" htmlFor="pw-confirm" error={errorsFor(state, "confirm")}>
        <Input id="pw-confirm" name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} required />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingLabel="Alterando…">
          <KeyRound aria-hidden /> Alterar senha
        </SubmitButton>
        <FormMessage state={state} />
      </div>
      <p className="text-xs text-fg-subtle">Ao alterar a senha, todas as outras sessões são encerradas.</p>
    </form>
  );
}

/**
 * Verificação em duas etapas. Fica montado nos dois estados (ativa e desativada): ao confirmar a
 * ativação, a página é revalidada e passa a mostrar a verificação como ativa, mas os códigos de
 * recuperação — exibidos uma única vez — continuam na tela até a pessoa confirmar que os guardou.
 */
export function TwoFactorSection({ enabledSince, remainingCodes }: { enabledSince: string | null; remainingCodes: number }) {
  const [shownFor, setShownFor] = useState(enabledSince);
  const [generation, setGeneration] = useState(0);
  if (shownFor !== enabledSince) {
    setShownFor(enabledSince);
    // Desativada: recomeça a configuração do zero (descarta segredo e códigos antigos da memória).
    if (!enabledSince) setGeneration((g) => g + 1);
  }
  return <TwoFactorFlow key={generation} enabledSince={enabledSince} remainingCodes={remainingCodes} />;
}

function TwoFactorFlow({ enabledSince, remainingCodes }: { enabledSince: string | null; remainingCodes: number }) {
  const [start, startAction] = useActionState(startTotpAction, undefined);
  const [confirm, confirmAction] = useActionState(confirmTotpAction, undefined);
  const [codesSaved, setCodesSaved] = useState(false);
  const codes = confirm?.ok ? confirm.data?.recoveryCodes : undefined;

  if (codes && !codesSaved) return <RecoveryCodes codes={codes} onDone={() => setCodesSaved(true)} />;

  if (enabledSince) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[13px] text-fg-muted">
          Ativa desde {enabledSince}. Códigos de recuperação restantes: <span className="num text-fg">{remainingCodes}</span>.
        </p>
        <DisableTwoFactorForm />
      </div>
    );
  }

  if (start?.ok && start.data) {
    return (
      <div className="flex flex-col gap-4">
        <ol className="list-decimal space-y-1 pl-5 text-[13px] text-fg-muted">
          <li>Abra um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, 1Password, Aegis…).</li>
          <li>Escaneie o QR code ou digite a chave manualmente.</li>
          <li>Informe o código de 6 dígitos para confirmar.</li>
        </ol>
        <div className="flex flex-wrap items-start gap-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- QR gerado no servidor como data URL */}
          <img src={start.data.qrDataUrl} alt="QR code para o aplicativo autenticador" width={180} height={180} className="rounded-lg bg-white p-2" />
          <div className="flex min-w-0 flex-col gap-3">
            <div>
              <p className="text-xs text-fg-subtle">Chave para digitação manual</p>
              <code className="mt-1 block break-all rounded-md bg-ink-950/60 px-2 py-1 font-mono text-[13px] text-fg">{start.data.secret}</code>
            </div>
            <form action={confirmAction} className="flex flex-col gap-3">
              <Field label="Código de 6 dígitos" htmlFor="totp-code">
                <Input id="totp-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required className="max-w-40 font-mono tracking-widest" />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <SubmitButton size="sm" pendingLabel="Verificando…">
                  Confirmar e ativar
                </SubmitButton>
                <FormMessage state={confirm} />
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form action={startAction} className="flex flex-col gap-3">
      <p className="text-[13px] text-fg-muted">
        Além da senha, o login passa a pedir um código do aplicativo autenticador do celular. Recomendado — especialmente se a conta guarda dados
        de um menor de idade.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="sm" pendingLabel="Gerando…">
          <ShieldCheck aria-hidden /> Configurar verificação em duas etapas
        </SubmitButton>
        <FormMessage state={start} />
      </div>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `Farol — códigos de recuperação\nCada código pode ser usado uma única vez.\n\n${codes.join("\n")}\n`;
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="success" icon={<ShieldCheck />} title="Verificação em duas etapas ativada">
        Guarde os códigos de recuperação abaixo em um lugar seguro. Eles não serão mostrados novamente e permitem entrar se você perder o celular.
      </Notice>
      <ul aria-label="Códigos de recuperação" className="grid max-w-md grid-cols-2 gap-2 rounded-lg border border-line bg-ink-950/60 p-4 font-mono text-sm text-fg">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          }}
        >
          <Copy aria-hidden /> {copied ? "Copiados" : "Copiar"}
        </Button>
        <a
          className="inline-flex h-8 items-center gap-2 rounded-lg border border-line-strong px-3 text-[13px] text-fg hover:bg-white/[0.04]"
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}
          download="farol-codigos-de-recuperacao.txt"
        >
          <Download className="size-4" aria-hidden /> Baixar .txt
        </a>
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>
          <Check aria-hidden /> Já guardei os códigos
        </Button>
      </div>
    </div>
  );
}

export function DisableTwoFactorForm() {
  const [state, action] = useActionState(disableTotpAction, undefined);
  return (
    <form action={action} className="flex max-w-md flex-col gap-3">
      <Field label="Confirme com sua senha para desativar" htmlFor="totp-off-pw">
        <Input id="totp-off-pw" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="danger" size="sm" pendingLabel="Desativando…">
          <ShieldOff aria-hidden /> Desativar
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
