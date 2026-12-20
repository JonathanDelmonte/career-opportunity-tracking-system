"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Ajusta a página A4 (794 px) à largura disponível, mantendo a proporção. */
export function ScaledPaper({ children, max = 1 }: { children: ReactNode; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      // Largura zero: está numa aba escondida. Mantém a última escala em vez de encolher.
      const width = entry!.contentRect.width;
      if (width) setScale(Math.min(max, Math.max(0.3, width / 794)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [max]);
  return (
    <div ref={ref} className="w-full">
      {/* Até medir, fica invisível: aparecer já no tamanho certo é melhor do que pular de tamanho. */}
      <div style={{ zoom: scale ?? 0.5 }} className={scale ? "animate-fade-in" : "invisible"}>
        {children}
      </div>
    </div>
  );
}
