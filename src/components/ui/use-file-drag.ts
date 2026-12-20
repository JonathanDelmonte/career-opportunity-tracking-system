"use client";

import { useEffect, useEffectEvent, useState } from "react";

/**
 * Deixa soltar arquivos em qualquer lugar da página. Também evita o padrão do navegador, que abriria o
 * arquivo no lugar do site. Devolve se há um arquivo sendo arrastado sobre a janela.
 */
export function useFileDrag(onDrop: (files: FileList) => void): boolean {
  const [over, setOver] = useState(false);
  const deliver = useEffectEvent(onDrop);
  useEffect(() => {
    // Passar de um elemento para outro dispara entrada e saída: só o saldo diz se ainda está na janela.
    let depth = 0;
    const count = (by: 1 | -1) => (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      depth = Math.max(0, depth + by);
      setOver(depth > 0);
    };
    const allow = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
    const drop = (e: DragEvent) => {
      depth = 0;
      setOver(false);
      // Uma área própria (FileDrop) já recebeu o arquivo.
      if (e.defaultPrevented || !e.dataTransfer?.files.length) return;
      e.preventDefault();
      deliver(e.dataTransfer.files);
    };
    const events = { dragenter: count(1), dragleave: count(-1), dragover: allow, drop } as const;
    for (const [name, handler] of Object.entries(events)) window.addEventListener(name, handler as EventListener);
    return () => {
      for (const [name, handler] of Object.entries(events)) window.removeEventListener(name, handler as EventListener);
    };
  }, []);
  return over;
}
