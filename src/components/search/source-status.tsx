"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronDown, CircleDashed, Clock3, Loader2, MinusCircle, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";

export interface SourceView {
  source: string;
  label: string;
  site: string | null;
  license: { label: string; url: string } | null;
  /** `partial`: só uma parte da busca foi consultada. */
  status: "ok" | "partial" | "error" | "waiting" | "skipped";
  message: string;
}

/** De quanto em quanto tempo a página confere se as leituras terminaram. */
const POLL_MS = 3000;
/** Leituras seguidas numa visita: uma busca por muitas cidades é coberta aos poucos. */
const MAX_ROUNDS = 3;
const MAX_WAIT_MS = 90_000;

const ICONS = { ok: CheckCircle2, partial: CircleDashed, error: AlertTriangle, waiting: Clock3, skipped: MinusCircle };
const TONES = { ok: "text-success", partial: "text-warning", error: "text-warning", waiting: "text-fg-subtle", skipped: "text-fg-subtle" };

const names = (list: SourceView[]) => list.map((s) => s.label).join(", ");

/**
 * Situação das fontes de uma busca. Se alguma já passou do intervalo dela, a leitura começa sozinha, em
 * segundo plano, e a página vai mostrando o que chega.
 */
export function SourceStatus({
  refresh,
  sources,
  due,
  reading,
  more = false,
  arriving,
}: {
  /** Começa a consulta das fontes da busca na tela. `more`: também o que só sai a pedido. */
  refresh: (more: boolean) => Promise<unknown>;
  sources: SourceView[];
  /** Alguma fonte já pode ser lida de novo. */
  due: boolean;
  reading: boolean;
  /** Há consultas que só saem a pedido da pessoa. */
  more?: boolean;
  /** "os eventos novos entram na lista" */
  arriving: string;
}) {
  const router = useRouter();
  const latest = useRef({ due, reading, refresh });
  const [job, setJob] = useState<{ more: boolean } | null>(due || reading ? { more: false } : null);

  useEffect(() => {
    latest.current = { due, reading, refresh };
  }, [due, reading, refresh]);

  // Cada busca aberta começa do zero; quem usa recria o componente quando a busca muda.
  useEffect(() => {
    if (!job) return;
    const began = Date.now();
    let asked = job.more;
    let rounds = 0;
    let startedAt = 0;
    let stopped = false;
    const step = () => {
      const now = latest.current;
      const settling = Date.now() - startedAt < POLL_MS * 2;
      const wanted = asked || now.due;
      if (Date.now() - began > MAX_WAIT_MS || (!now.reading && !settling && (!wanted || rounds >= MAX_ROUNDS))) {
        stopped = true;
        clearInterval(timer);
        setJob(null);
        return;
      }
      if (wanted && !now.reading && !settling) {
        rounds++;
        startedAt = Date.now();
        void now.refresh(asked).catch(() => {});
        asked = false;
      }
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(() => !stopped && step(), POLL_MS);
    const first = setTimeout(step);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [job, router]);

  const of = (status: SourceView["status"]) => sources.filter((s) => s.status === status);
  const [complete, partial, failing] = [of("ok"), of("partial"), of("error")];
  const summary = [
    complete.length ? `Fontes desta busca: ${names(complete)}` : null,
    partial.length ? `${complete.length ? "Em parte" : "Consultadas em parte"}: ${names(partial)}` : null,
    failing.length ? `${complete.length || partial.length ? "Com falha" : "Nenhuma fonte respondeu"}: ${names(failing)}` : null,
  ].filter(Boolean);
  const Overall = job ? Loader2 : failing.length ? AlertTriangle : partial.length ? CircleDashed : CheckCircle2;
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <details className="group/src w-full text-[13px]">
        <summary className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg text-fg-subtle hover:text-fg-muted">
          <Overall className={cn("size-4 shrink-0", job ? "animate-spin text-accent" : failing.length || partial.length ? "text-warning" : "text-success")} aria-hidden />
          <span role="status" aria-live="polite" className="min-w-0">
            {job ? `Consultando as fontes… ${arriving}.` : summary.length ? summary.join(". ") : "Nenhuma fonte cobre esta busca"}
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
          {due && !job ? (
            <li>
              <button type="button" onClick={() => setJob({ more: false })} className={buttonClass("secondary", "sm")}>
                <RefreshCw aria-hidden /> Consultar as que faltam
              </button>
            </li>
          ) : null}
        </ul>
      </details>
      {more && !due && !job ? (
        <button type="button" onClick={() => setJob({ more: true })} className={buttonClass("secondary", "sm")}>
          <RefreshCw aria-hidden /> Consultar mais
        </button>
      ) : null}
    </div>
  );
}
