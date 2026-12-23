"use client";

import { useActionState } from "react";
import { Bot, CircleCheck, ExternalLink, Link2, MessageCircle, PowerOff, Send, TriangleAlert } from "lucide-react";
import { formatRelative } from "@/lib/dates";
import { confirmTelegramAction, connectTelegramAction, disconnectChannelAction, newTelegramLinkAction, testChannelAction } from "@/modules/notifications/settings-actions";
import { buttonClass } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, pickBool } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";

export interface TelegramView {
  botUsername: string;
  status: "pending" | "ok" | "error";
  lastError: string | null;
  lastSentAt: Date | null;
}

const external = { target: "_blank", rel: "noopener noreferrer" } as const;

export function TurnOffChannel({ channel, confirmLabel }: { channel: "push" | "email" | "telegram"; confirmLabel: string }) {
  const [state, action] = useActionState(disconnectChannelAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="channel" value={channel} />
      <ConfirmSubmit confirmLabel={confirmLabel} icon={<PowerOff aria-hidden />}>
        Desligar
      </ConfirmSubmit>
      {state && !state.ok ? <FormMessage state={state} /> : null}
    </form>
  );
}

export function TestChannel({ channel }: { channel: "email" | "telegram" }) {
  const [state, action] = useActionState(testChannelAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="channel" value={channel} />
      <SubmitButton size="sm" variant="secondary" pendingLabel="Enviando…">
        <Send aria-hidden /> Mandar um teste
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function TelegramNotices({ telegram, consented, terms, now }: { telegram: TelegramView | null; consented: boolean; terms: string; now: Date }) {
  const [connected, connect] = useActionState(connectTelegramAction, undefined);
  const [renewed, renew] = useActionState(newTelegramLinkAction, undefined);
  const [confirmed, confirm] = useActionState(confirmTelegramAction, undefined);

  if (telegram?.status === "ok")
    return (
      <div className="flex flex-col gap-4">
        <p className="flex items-start gap-2 text-[13px] text-fg-muted">
          <CircleCheck className="mt-px size-4 shrink-0 text-success" aria-hidden />
          <span>
            Conversa com <span className="text-fg">@{telegram.botUsername}</span>. {telegram.lastSentAt ? `Último aviso ${formatRelative(telegram.lastSentAt, now)}.` : "Nenhum aviso ainda."}
          </span>
        </p>
        {telegram.lastError ? <p className="text-[13px] text-warning">{telegram.lastError}</p> : null}
        <div className="flex flex-wrap items-start gap-2">
          <TestChannel channel="telegram" />
          <TurnOffChannel channel="telegram" confirmLabel="Confirmar: apaga o token e a conversa" />
        </div>
      </div>
    );

  // O link só existe na resposta: no banco fica apenas a conferência do código.
  const link = (renewed?.ok ? renewed.data?.link : undefined) ?? (connected?.ok ? connected.data?.link : undefined);
  if (telegram?.status === "pending")
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[13px] leading-relaxed text-fg-muted">
          {link ? (
            <>
              Abra a conversa com <span className="text-fg">@{telegram.botUsername}</span> por este botão, toque em Iniciar e volte aqui para confirmar. O link vale por 30 minutos.
            </>
          ) : (
            <>
              Falta iniciar a conversa com <span className="text-fg">@{telegram.botUsername}</span>. Gere um link novo para continuar.
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {link ? (
            <>
              <a href={link} {...external} className={buttonClass("accent")}>
                <MessageCircle aria-hidden /> Abrir a conversa <ExternalLink aria-hidden />
              </a>
              <form action={confirm}>
                <SubmitButton variant="secondary" pendingLabel="Conferindo…">
                  Já toquei em Iniciar
                </SubmitButton>
              </form>
            </>
          ) : (
            <form action={renew}>
              <SubmitButton variant="accent" pendingLabel="Gerando…">
                <Link2 aria-hidden /> Gerar o link
              </SubmitButton>
            </form>
          )}
          <TurnOffChannel channel="telegram" confirmLabel="Confirmar: apaga o token" />
        </div>
        {confirmed && !confirmed.ok ? <FormMessage state={confirmed} /> : null}
        {renewed && !renewed.ok ? <FormMessage state={renewed} /> : null}
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      {telegram ? (
        <Notice tone="danger" icon={<TriangleAlert />} title={`A conversa com @${telegram.botUsername} parou`}>
          {telegram.lastError ?? "O Telegram recusou o envio."} Cole o token de novo para ligar outra vez.
        </Notice>
      ) : null}
      <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-fg-muted">
        <li>
          No Telegram, abra o{" "}
          <a href="https://t.me/BotFather" {...external} className="text-accent hover:underline">
            BotFather
          </a>
          , o bot oficial que cria outros bots, e mande <code className="text-fg">/newbot</code>.
        </li>
        <li>Escolha um nome, como “Avisos do Farol”, e um usuário que termine em “bot”.</li>
        <li>Ele responde com o token do bot. Copie e cole aqui. Use este bot só para o Farol.</li>
      </ol>
      <form action={connect} className="flex flex-col gap-4" noValidate>
        <Field label="Token do bot" htmlFor="telegram-token" hint="Quem tem o token controla o bot. O Farol guarda criptografado e não mostra de novo.">
          <Input id="telegram-token" name="token" type="password" autoComplete="off" spellCheck={false} maxLength={120} placeholder="123456789:AAE…" />
        </Field>
        {consented ? null : (
          <div className="rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
            <Checkbox name="consent" label="Autorizo os avisos no Telegram" help={terms} defaultChecked={pickBool(connected, "consent", false)} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variant="accent" pendingLabel="Conferindo…">
            <Bot aria-hidden /> Conectar o bot
          </SubmitButton>
          {connected && !connected.ok ? <FormMessage state={connected} /> : null}
          {telegram ? <TurnOffChannel channel="telegram" confirmLabel="Confirmar: apaga o token" /> : null}
        </div>
      </form>
    </div>
  );
}
