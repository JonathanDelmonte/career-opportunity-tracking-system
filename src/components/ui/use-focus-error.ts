"use client";

import { useEffect, useRef } from "react";
import type { FormState } from "@/lib/forms";

/** Depois de um envio recusado, leva a pessoa ao primeiro campo com problema. Use o ref no <form>. */
export function useFocusError(state: FormState) {
  const ref = useRef<HTMLFormElement>(null);
  const nonce = state && !state.ok && state.fieldErrors ? state.nonce : undefined;
  useEffect(() => {
    if (!nonce) return;
    const field = ref.current?.querySelector('[data-invalid="true"]');
    // Um campo dentro de "Mais opções" fechado não pode receber foco.
    field?.closest("details")?.setAttribute("open", "");
    const control = field?.querySelector<HTMLElement>("input:not([type=hidden]), textarea, select, button");
    control?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [nonce]);
  return ref;
}
