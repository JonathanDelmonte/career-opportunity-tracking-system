"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronDown, Clock3, Loader2, MinusCircle, RefreshCw } from "lucide-react";
import { refreshEventSourcesAction } from "@/modules/events/actions";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";

export interface SourceView {
  source: string;
  label: string;
  site: string | null;
  license: { label: string; url: string } | null;
  status: "ok" | "error" | "waiting" | "skipped";
  message: string;
}

/** De quanto em quanto tempo a página confere se as leituras terminaram. */
const POLL_MS = 3000;
/** Leituras seguidas numa visita: uma busca por muitas cidades é coberta aos poucos. */
const MAX_ROUNDS = 3;
const MAX_WAIT_MS = 90_000;

const ICONS = { ok: CheckCircle2, error: AlertTriangle, waiting: Clock3, skipped: MinusCircle };
const TONES = { ok: "text-success", error: "text-warning", waiting: "text-fg-subtle", skipped: "text-fg-subtle" };

/**
 * Situação das fontes de uma busca. Se alguma já passou do intervalo dela, a leitura começa sozinha, em
 * segundo plano, e a página vai mostrando o que chega.
 */
export function SourceStatus({
  profileId,
  href,
  sources,
  due,
  reading,
}: {
  profileId: string;
  /** Endereço da busca na tela, com todos os filtros em vigor. */
  href: string;
  sources: SourceView[];
  /** Alguma fonte já pode ser lida de novo. */
  due: boolean;
  reading: boolean;
}) {
  const router = useRouter();
  const latest = useRef({ due, reading });
  const [busy, setBusy] = useState(due || reading);

  useEffect(() => {
    latest.current = { due, reading };
  }, [due, reading]);

  // Cada busca aberta começa do zero; o componente é recriado quando `href` muda.
  useEffect(() => {
    if (!busy) return;
    const began = Date.now();
    let rounds = 0;
    let startedAt = 0;
    let stopped = false;
    const step = () => {
      const now = latest.current;
      const settling = Date.now() - startedAt < POLL_MS * 2;
      if (Date.now() - began > MAX_WAIT_MS || (!now.reading && !settling && (!now.due || rounds >= MAX_ROUNDS))) {
        stopped = true;
        clearInterval(timer);
        setBusy(false);
        return;
      }
      if (now.due && !now.reading && !settling) {
        rounds++;
        startedAt = Date.now();
        void refreshEventSourcesAction(profileId, href).catch(() => {});
      }
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(() => !stopped && step(), POLL_MS);
    const first = setTimeout(step);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [busy, href, profileId, router]);

  const consulted = sources.filter((s) => s.status === "ok").map((s) => s.label);
  const failing = sources.filter((s) => s.status === "error");
  return (
    <details className="group/src text-[13px]">
      <summary className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg text-fg-subtle hover:text-fg-muted">
        {busy ? <Loader2 className="size-4 shrink-0 animate-spin text-accent" aria-hidden /> : failing.length ? <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden /> : <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />}
        <span role="status" aria-live="polite" className="min-w-0">
          {busy
            ? "Consultando as fontes… os eventos novos entram na lista."
            : consulted.length
              ? `Fontes desta busca: ${consulted.join(", ")}${failing.length ? `. Com falha: ${failing.map((s) => s.label).join(", ")}` : ""}`
              : failing.length
                ? `Nenhuma fonte respondeu: ${failing.map((s) => s.label).join(", ")}`
                : "Nenhuma fonte cobre esta busca"}
        </span>
        <ChevronDown className="size-4 shrink-0 transition-transform group-open/src:rotate-180" aria-hidden />
      </summary>
      <ul className="mt-2 flex flex-col gap-2.5 rounded-xl border border-line px-4 py-3">
        {sources.map((s) => {
          const Icon = ICONS[s.status];
          return (
            <li key={s.source} className="flex items-start gap-2.5">
              <Icon className={cn("mt-0.5 size-4 shrink-0", TONES[s.status])} aria-hidden />
              <span className="min-w-0 leading-snug text-fg-subtle">
                {s.site ? (
                  <a href={s.site} target="_blank" rel="noopener noreferrer" className="font-medium text-fg-muted hover:text-accent">
                    {s.label}
                  </a>
                ) : (
                  <span className="font-medium text-fg-muted">{s.label}</span>
                )}
                {s.license ? (
                  <>
                    {" "}
                    (
                    <a href={s.license.url} target="_blank" rel="noopener noreferrer license" className="hover:text-fg hover:underline">
                      {s.license.label}
                    </a>
                    )
                  </>
                ) : null}
                : {s.message}
              </span>
            </li>
          );
        })}
        {due && !busy ? (
          <li>
            <button type="button" onClick={() => setBusy(true)} className={buttonClass("secondary", "sm")}>
              <RefreshCw aria-hidden /> Consultar as que faltam
            </button>
          </li>
        ) : null}
      </ul>
    </details>
  );
}
