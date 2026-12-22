"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpCircle, CircleCheck, Loader2, MonitorSmartphone, PlugZap, Puzzle, ShieldAlert, Unplug } from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { connectExtensionAction, disconnectExtensionAction } from "@/modules/applications/settings-actions";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { buttonClass } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { DownloadLink } from "@/components/ui/download-link";
import { Checkbox } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";

/**
 * Conversa com a extensão deste navegador (extension/connect.js), que só responde nesta página. A página
 * entrega o código de conexão; a extensão diz se está instalada, em que versão e em que perfil.
 */
type Installed = { version: string; connected: boolean; profile: string | null };
type Browser = { state: "checking" } | { state: "absent" } | ({ state: "present" } & Installed);
type Handshake = { ok: boolean; error: string | null } | null;

/** Quanto esperar a resposta antes de concluir que a extensão não está instalada. */
const ANSWER_MS = 1500;

function useExtension(token: string | undefined): { browser: Browser; handshake: Handshake } {
  const [browser, setBrowser] = useState<Browser>({ state: "checking" });
  const [handshake, setHandshake] = useState<Handshake>(null);
  const delivered = useRef<string>(undefined);

  useEffect(() => {
    const send = (message: Record<string, unknown>) => window.postMessage({ source: "farol", ...message }, location.origin);
    const listen = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== location.origin || event.data?.source !== "farol-extension") return;
      const { type, version, connected, profile, ok, error } = event.data as { type: string; version: string; connected?: boolean; profile?: string | null; ok?: boolean; error?: string | null };
      if (type === "status") setBrowser({ state: "present", version, connected: Boolean(connected), profile: profile ?? null });
      if (type === "connected") {
        setHandshake({ ok: Boolean(ok), error: error ?? null });
        if (ok) setBrowser({ state: "present", version, connected: true, profile: profile ?? null });
      }
    };
    window.addEventListener("message", listen);
    send({ type: "ping" });
    const timer = setTimeout(() => setBrowser((b) => (b.state === "checking" ? { state: "absent" } : b)), ANSWER_MS);
    return () => {
      window.removeEventListener("message", listen);
      clearTimeout(timer);
    };
  }, []);

  // O código novo vai direto para a extensão, uma vez só.
  useEffect(() => {
    if (!token || browser.state !== "present" || delivered.current === token) return;
    delivered.current = token;
    window.postMessage({ source: "farol", type: "connect", token }, location.origin);
  }, [token, browser.state]);

  return { browser, handshake };
}

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children?: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span
        aria-hidden
        className={`num mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs ${done ? "border-success/40 bg-success/10 text-success" : "border-line-strong text-fg-muted"}`}
      >
        {done ? <CircleCheck className="size-3.5" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-fg">{title}</p>
        {children ? <div className="mt-1.5 flex flex-col gap-3 text-[13px] leading-relaxed text-fg-muted">{children}</div> : null}
      </div>
    </li>
  );
}

export function ExtensionSetup({
  profileId,
  profileLabel,
  latestVersion,
  consented,
  terms,
  minorBlocked,
}: {
  profileId: string;
  profileLabel: string;
  latestVersion: string;
  consented: boolean;
  terms: string;
  /** Menor de idade sem a autorização do responsável registrada. */
  minorBlocked: boolean;
}) {
  const [state, connect] = useActionState(connectExtensionAction, undefined);
  const token = state?.ok ? state.data?.token : undefined;
  const { browser, handshake } = useExtension(token);
  const present = browser.state === "present";
  const connectedHere = present && browser.connected && browser.profile === profileLabel;
  const outdated = present && browser.version !== latestVersion;

  if (minorBlocked)
    return (
      <GuardianNotice profileId={profileId}>Em perfis de menor de idade, a extensão só se conecta depois dela.</GuardianNotice>
    );

  return (
    <div className="flex flex-col gap-5">
      <div role="status" aria-live="polite">
        {browser.state === "checking" ? (
          <p className="flex items-center gap-2 text-[13px] text-fg-muted">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Procurando a extensão neste navegador…
          </p>
        ) : connectedHere ? (
          <Notice tone="success" icon={<CircleCheck />} title={`Este navegador está conectado ao perfil ${profileLabel}`}>
            Abra uma candidatura, clique em “Abrir e preencher” e depois no ícone do Farol, ao lado da barra de endereço.
          </Notice>
        ) : present ? (
          <Notice tone="accent" icon={<Puzzle />} title="Extensão instalada neste navegador">
            {browser.connected ? `Ela está conectada ao perfil ${browser.profile}. Conectar aqui troca para ${profileLabel}.` : "Falta só conectar a este perfil."}
          </Notice>
        ) : (
          <Notice tone="neutral" icon={<MonitorSmartphone />} title="A extensão ainda não está neste navegador">
            Ela funciona no Chrome e no Edge para computador, a partir da versão 116. Já instalou? Recarregue esta página.
          </Notice>
        )}
      </div>

      {outdated ? (
        <Notice tone="warning" icon={<ArrowUpCircle />} title={`Há uma versão nova da extensão (${latestVersion})`}>
          <p>Baixe o pacote de novo, substitua a pasta e clique em Recarregar no cartão do Farol, na página de extensões do navegador.</p>
          <DownloadLink href="/api/v1/extensao/pacote" className={buttonClass("secondary", "sm", "mt-3")}>
            Baixar a versão {latestVersion}
          </DownloadLink>
        </Notice>
      ) : null}

      {browser.state === "absent" ? (
        <ol className="flex flex-col gap-5">
          <Step n={1} title="Baixe e extraia o pacote">
            <p>O arquivo vem com o endereço deste Farol. Extraia numa pasta que você não vai apagar: o navegador lê a extensão de lá.</p>
            <DownloadLink href="/api/v1/extensao/pacote" className={buttonClass("accent", "md", "self-start")}>
              Baixar a extensão
            </DownloadLink>
          </Step>
          <Step n={2} title="Abra a página de extensões do navegador">
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              Cole na barra de endereço: no Chrome, <code className="rounded bg-ink-800 px-1.5 py-0.5 text-fg">chrome://extensions</code>
              <CopyButton text="chrome://extensions" name="endereço no Chrome" />
              no Edge, <code className="rounded bg-ink-800 px-1.5 py-0.5 text-fg">edge://extensions</code>
              <CopyButton text="edge://extensions" name="endereço no Edge" />
            </p>
            <p>Ligue o “Modo do desenvolvedor”: a extensão do Farol é sua e não está na loja.</p>
          </Step>
          <Step n={3} title="Carregue a pasta">
            <p>
              Clique em “Carregar sem compactação” e escolha a pasta <code className="rounded bg-ink-800 px-1.5 py-0.5 text-fg">farol-extensao</code>. O Farol abre esta
              página numa aba nova, pronta para conectar.
            </p>
          </Step>
        </ol>
      ) : null}

      {present && !connectedHere ? (
        <form action={connect} className="flex flex-col gap-4">
          <input type="hidden" name="_profileId" value={profileId} />
          {consented ? null : (
            <div className="rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
              <Checkbox name="consent" label={`Autorizo a extensão no perfil ${profileLabel}`} help={terms} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton variant="accent" pendingLabel="Conectando…">
              <PlugZap aria-hidden /> Conectar este navegador
            </SubmitButton>
            {state && !state.ok ? <FormMessage state={state} /> : null}
          </div>
        </form>
      ) : null}

      {handshake && !handshake.ok ? (
        <Notice tone="danger" icon={<ShieldAlert />} title="A extensão não conseguiu se conectar">
          {handshake.error ?? "Recarregue a página e tente de novo."}
        </Notice>
      ) : null}

      {!connectedHere && browser.state === "absent" ? <ManualCode state={state} connect={connect} profileId={profileId} consented={consented} terms={terms} token={token} /> : null}
    </div>
  );
}

/** A página não achou a extensão, mas ela está instalada: o código vai à mão para o painel. */
function ManualCode({
  state,
  connect,
  profileId,
  consented,
  terms,
  token,
}: {
  state: Awaited<ReturnType<typeof connectExtensionAction>>;
  connect: (fd: FormData) => void;
  profileId: string;
  consented: boolean;
  terms: string;
  token: string | undefined;
}) {
  return (
    <details open={token ? true : undefined} className="group rounded-xl border border-line px-4 py-3">
      <summary className="cursor-pointer text-[13px] text-fg-muted hover:text-fg">Já instalei e esta página não reconhece</summary>
      <div className="mt-3 flex flex-col gap-3 text-[13px] leading-relaxed text-fg-muted">
        <p>Gere um código, abra o painel do Farol no navegador em que ela está e cole em “Tenho um código de conexão”.</p>
        {token ? (
          <>
            <p className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-ink-800 px-2 py-1 text-fg">{token}</code>
              <CopyButton text={token} label="Copiar código" variant="secondary" />
            </p>
            <p className="text-fg-subtle">Ele aparece só agora e vale para um navegador. Não mande para ninguém.</p>
          </>
        ) : (
          <form action={connect} className="flex flex-col gap-3">
            <input type="hidden" name="_profileId" value={profileId} />
            {consented ? null : <Checkbox name="consent" label="Autorizo a extensão neste perfil" help={terms} />}
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton size="sm" variant="secondary" pendingLabel="Gerando…">
                Gerar código
              </SubmitButton>
              {state && !state.ok ? <FormMessage state={state} /> : null}
            </div>
          </form>
        )}
      </div>
    </details>
  );
}

export interface ConnectionView {
  id: string;
  label: string;
  tokenHint: string;
  version: string | null;
  createdAt: Date;
  lastSeenAt: Date | null;
}

function Connection({ connection: c, now }: { connection: ConnectionView; now: Date }) {
  const [state, action] = useActionState(disconnectExtensionAction, undefined);
  return (
    <li className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-fg">
          {c.label} <span className="font-normal text-fg-subtle">· código …{c.tokenHint}</span>
        </p>
        <p className="mt-0.5 text-xs text-fg-subtle">
          Conectado em {formatDateTime(c.createdAt)} · {c.lastSeenAt ? `usado ${formatRelative(c.lastSeenAt, now)}` : "ainda não usado"}
          {c.version ? ` · versão ${c.version}` : ""}
        </p>
      </div>
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="_connectionId" value={c.id} />
        <ConfirmSubmit confirmLabel="Confirmar: o código deixa de valer" icon={<Unplug aria-hidden />}>
          Desconectar
        </ConfirmSubmit>
        {state && !state.ok ? <FormMessage state={state} /> : null}
      </form>
    </li>
  );
}

export function Connections({ connections, now }: { connections: ConnectionView[]; now: Date }) {
  return (
    <ul className="divide-y divide-line">
      {connections.map((c) => (
        <Connection key={c.id} connection={c} now={now} />
      ))}
    </ul>
  );
}
