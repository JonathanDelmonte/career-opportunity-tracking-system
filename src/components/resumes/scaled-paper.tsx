"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Ajusta a página A4 (794 px) à largura disponível, mantendo a proporção. */
export function ScaledPaper({ children, max = 1 }: { children: ReactNode; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry?.contentRect.width ?? 794;
      setScale(Math.min(max, Math.max(0.3, w / 794)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [max]);
  return (
    <div ref={ref} className="w-full">
      <div style={{ zoom: scale }}>{children}</div>
    </div>
  );
}
