"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Até onde a página se atualiza sozinha esperando uma tarefa de IA (depois, só recarregando). */
const MAX_WAIT_MS = 10 * 60_000;

/**
 * Atualiza a página enquanto houver tarefa de IA na fila ou rodando, para o resultado aparecer
 * sem recarregar. Para quando a aba fica oculta e depois de alguns minutos.
 */
export function TaskRefresher({ active, intervalMs = 4000 }: { active: boolean; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > MAX_WAIT_MS) return clearInterval(timer);
      if (document.visibilityState === "visible") router.refresh();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs, router]);
  return null;
}
