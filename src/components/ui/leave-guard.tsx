"use client";

import { useEffect, useEffectEvent } from "react";
import { Button } from "./button";

/**
 * Enquanto houver algo não salvo, clicar num link do site chama `onLeave` em vez de sair, e fechar a
 * aba pede a confirmação do próprio navegador.
 */
export function useLeaveGuard(active: boolean, onLeave: (href: string) => void) {
  const leave = useEffectEvent(onLeave);
  useEffect(() => {
    if (!active) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      // Âncora da própria página não perde nada; outra aba da mesma tela, sim.
      if (link.origin !== location.origin || (link.pathname === location.pathname && link.search === location.search)) return;
      e.preventDefault();
      e.stopPropagation();
      leave(link.pathname + link.search + link.hash);
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [active]);
}

/** A pergunta que aparece na barra de salvar quando a pessoa tenta sair. */
export function LeaveConfirm({ title, detail, leaveLabel, onLeave, onStay }: { title: string; detail: string; leaveLabel: string; onLeave: () => void; onStay: () => void }) {
  return (
    <div role="alertdialog" aria-label={title} className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-2.5">
      <p className="min-w-0 flex-1 basis-52 text-sm text-fg">
        {title} {detail}
      </p>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={onLeave}>
          {leaveLabel}
        </Button>
        <Button variant="primary" autoFocus onClick={onStay}>
          Continuar aqui
        </Button>
      </div>
    </div>
  );
}
