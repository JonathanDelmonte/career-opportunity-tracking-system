"use client";

import { useActionState, useCallback, useEffect, useState, useTransition } from "react";
import { BellRing, Loader2, Send, Smartphone, TriangleAlert } from "lucide-react";
import { formatRelative } from "@/lib/dates";
import type { FormState } from "@/lib/forms";
import { deviceLabel, isAppleMobile } from "@/modules/notifications/push/device-label";
import { addPushDeviceAction, removePushDeviceAction, testPushDeviceAction } from "@/modules/notifications/settings-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";

export interface DeviceView {
  id: string;
  label: string;
  endpointHash: string;
  lastSentAt: Date | null;
  lastError: string | null;
}

/** O que este navegador permite agora. Só se descobre no próprio aparelho. */
type Here =
  | { state: "checking" }
  | { state: "unsupported" }
  /** iPhone ou iPad fora da Tela de Início. */
  | { state: "install" }
  | { state: "blocked" }
  | { state: "ready"; endpointHash: string | null };

const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const touch = () => navigator.maxTouchPoints > 1;

async function hashOf(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function inspect(): Promise<Here> {
  const apple = isAppleMobile(navigator.userAgent, touch());
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return { state: apple && !installed() ? "install" : "unsupported" };
  if (Notification.permission === "denied") return { state: "blocked" };
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  return { state: "ready", endpointHash: subscription ? await hashOf(subscription.endpoint) : null };
}

const keyBytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function subscribe(publicKey: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) };
  try {
    return await pushManager.subscribe(options);
  } catch (err) {
    // Uma inscrição de outra instalação do Farol neste endereço: a chave é outra e a antiga não serve.
    const old = await pushManager.getSubscription();
    if (!old) throw err;
    await old.unsubscribe();
    return pushManager.subscribe(options);
  }
}

const problem = (message: string): FormState => ({ ok: false, message, nonce: Date.now() });

function PlatformHelp({ state }: { state: "unsupported" | "install" | "blocked" }) {
  if (state === "install")
    return (
      <Notice icon={<Smartphone />} title="No iPhone e no iPad, instale o Farol primeiro">
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”.</li>
          <li>Abra o Farol pelo ícone novo e entre na sua conta.</li>
          <li>Volte a esta tela por lá e ligue os avisos. Precisa do iOS 16.4 ou mais novo.</li>
        </ol>
      </Notice>
    );
  if (state === "blocked")
    return (
      <Notice tone="warning" icon={<TriangleAlert />} title="Os avisos do Farol estão bloqueados neste navegador">
        Libere as notificações nas permissões do site (o ícone ao lado do endereço) e recarregue a página.
      </Notice>
    );
  return (
    <Notice icon={<TriangleAlert />} title="Este navegador não recebe avisos de sites">
      Abra o Farol no Chrome, no Edge, no Firefox ou no Safari atualizados. Janelas anônimas também não servem.
    </Notice>
  );
}

export function PushDevices({ devices, publicKey, consented, terms, now }: { devices: DeviceView[]; publicKey: string; consented: boolean; terms: string; now: Date }) {
  const [here, setHere] = useState<Here>({ state: "checking" });
  const [result, setResult] = useState<FormState>(undefined);
  const [accepted, setAccepted] = useState(false);
  const [busy, start] = useTransition();
  const [tested, test] = useActionState(testPushDeviceAction, undefined);
  const [removed, remove] = useActionState(removePushDeviceAction, undefined);

  const look = useCallback(async () => setHere(await inspect().catch((): Here => ({ state: "unsupported" }))), []);
  useEffect(() => {
    void inspect()
      .catch((): Here => ({ state: "unsupported" }))
      .then(setHere);
  }, []);

  const mine = here.state === "ready" && here.endpointHash ? devices.find((d) => d.endpointHash === here.endpointHash) : undefined;

  const turnOn = () =>
    start(async () => {
      setResult(undefined);
      // Antes de qualquer espera: os navegadores só mostram o pedido durante o clique.
      const permission = await Notification.requestPermission();
      if (permission === "denied") return setHere({ state: "blocked" });
      if (permission !== "granted") return setResult(problem("O navegador ainda não tem a sua permissão. Toque de novo e escolha Permitir."));
      let subscription: PushSubscription;
      try {
        subscription = await subscribe(publicKey);
      } catch {
        return setResult(problem("O navegador não conseguiu ligar os avisos. No Brave, libere os serviços do Google para mensagens push nas configurações de privacidade; nos outros, tente fora da janela anônima."));
      }
      const { endpoint, keys } = subscription.toJSON();
      const fd = new FormData();
      fd.set("endpoint", endpoint ?? "");
      fd.set("p256dh", keys?.p256dh ?? "");
      fd.set("auth", keys?.auth ?? "");
      fd.set("label", deviceLabel(navigator.userAgent, { touch: touch(), installed: installed() }));
      if (accepted) fd.set("consent", "on");
      const saved = await addPushDeviceAction(fd);
      if (!saved?.ok) await subscription.unsubscribe().catch(() => false);
      setResult(saved);
      await look();
    });

  /** Tirar este aparelho também desfaz a inscrição guardada no navegador. */
  const takeOut = async (fd: FormData) => {
    if (mine && fd.get("id") === mine.id) {
      const registration = await navigator.serviceWorker.getRegistration("/");
      await (await registration?.pushManager.getSubscription())?.unsubscribe().catch(() => false);
      await look();
    }
    setResult(undefined);
    remove(fd);
  };

  return (
    <div className="flex flex-col gap-4">
      {devices.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {devices.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <span className="min-w-0 flex-1 basis-48">
                <span className="flex flex-wrap items-center gap-2 text-sm text-fg">
                  {d.label} {d.id === mine?.id ? <Badge tone="accent">Este aparelho</Badge> : null}
                </span>
                <span className="block text-xs text-fg-subtle">
                  {d.lastError ? <span className="text-warning">{d.lastError}</span> : d.lastSentAt ? `Último aviso ${formatRelative(d.lastSentAt, now)}` : "Nenhum aviso ainda"}
                </span>
              </span>
              <span className="flex gap-1">
                <form action={test}>
                  <input type="hidden" name="id" value={d.id} />
                  <SubmitButton size="sm" variant="secondary" pendingLabel="Enviando…" aria-label={`Testar em ${d.label}`}>
                    <Send aria-hidden /> Testar
                  </SubmitButton>
                </form>
                <form action={takeOut}>
                  <input type="hidden" name="id" value={d.id} />
                  <SubmitButton size="sm" variant="ghost" pendingLabel="Desligando…" aria-label={`Desligar em ${d.label}`}>
                    Desligar
                  </SubmitButton>
                </form>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <FormMessage state={tested} />
      <FormMessage state={removed} />

      {here.state === "checking" ? (
        <p className="text-[13px] text-fg-subtle">Verificando este navegador…</p>
      ) : here.state !== "ready" ? (
        <PlatformHelp state={here.state} />
      ) : mine ? null : (
        <div className="flex flex-col gap-3">
          {consented ? null : (
            <div className="rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
              <Checkbox label="Autorizo os avisos nos aparelhos que eu ligar" help={terms} checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="accent" onClick={turnOn} disabled={busy || !(consented || accepted)}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <BellRing aria-hidden />} {busy ? "Ligando…" : "Ligar neste aparelho"}
            </Button>
          </div>
        </div>
      )}
      <FormMessage state={result} />
    </div>
  );
}
