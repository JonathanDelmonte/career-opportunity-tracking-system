"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";

/** Aviso curto de que deu certo. Some sozinho e é anunciado a leitores de tela. */
export function useToast() {
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  const show = useCallback((text: string) => setToast((t) => ({ text, key: (t?.key ?? 0) + 1 })), []);
  const view = (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
      {toast ? (
        <p key={toast.key} className="flex animate-rise items-center gap-2.5 rounded-full border border-line-strong bg-ink-700 py-2.5 pl-3.5 pr-5 text-sm text-fg shadow-2xl shadow-black/60">
          <CheckCircle2 className="size-[18px] text-success" aria-hidden />
          {toast.text}
        </p>
      ) : null}
    </div>
  );
  return { show, view };
}
