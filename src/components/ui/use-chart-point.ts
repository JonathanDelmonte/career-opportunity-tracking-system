"use client";

import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react";

/**
 * O ponto em destaque de um gráfico (ou de um grupo deles). O mouse mostra enquanto está em cima. No
 * celular, o toque deixa o valor à vista até a pessoa tocar fora, e rolar a página com o dedo sobre o
 * gráfico não muda nada. `area` vai no elemento que envolve o gráfico.
 */
export function useChartPoint<T extends string | number>() {
  const ref = useRef<HTMLDivElement>(null);
  const beforeTouch = useRef<T | null>(null);
  const [active, setActive] = useState<T | null>(null);
  const shown = active !== null;

  // Um toque fora termina em pointerup. A rolagem da página termina em pointercancel: o valor fica.
  useEffect(() => {
    if (!shown) return;
    const onPointerUp = (e: globalThis.PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener("pointerup", onPointerUp);
    return () => document.removeEventListener("pointerup", onPointerUp);
  }, [shown]);

  const area = {
    ref,
    onPointerDown: () => {
      beforeTouch.current = active;
    },
    onPointerCancel: () => setActive(beforeTouch.current),
    onPointerLeave: (e: PointerEvent) => {
      if (e.pointerType === "mouse") setActive(null);
    },
    onBlur: (e: FocusEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setActive(null);
    },
  };
  return { active, setActive, area };
}
