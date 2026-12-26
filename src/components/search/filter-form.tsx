"use client";

import { useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

/** Uma coluna no celular, duas quando cabe. Classes para os campos de dentro. */
export const wideField = "@md:col-span-2";
export const fieldHeading = "text-[13px] font-semibold text-fg @md:col-span-2";

/** Filtros de uma busca. Tudo vai para o endereço da página; sem JavaScript, o formulário também funciona. */
export function FilterForm({
  path,
  adjust,
  children,
}: {
  path: string;
  /** Último ajuste nos valores (campo → itens) antes de abrir. Pode devolver outro caminho. */
  adjust?: (groups: Map<string, string[]>) => string | void;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const groups = new Map<string, string[]>();
    for (const [key, raw] of new FormData(form)) {
      const items = String(raw).split(/[;\n]/).map((v) => v.trim()).filter(Boolean);
      if (items.length) groups.set(key, [...(groups.get(key) ?? []), ...items.map((v) => (v === "on" ? "1" : v))]);
    }
    const target = adjust?.(groups) ?? path;
    const params = new URLSearchParams([...groups].map(([k, v]) => [k, [...new Set(v)].join(";")]));
    form.closest("details")?.removeAttribute("open");
    start(() => router.push(params.size ? `${target}?${params}` : target));
  };

  return (
    <form method="get" action={path} onSubmit={submit} className="@container">
      <div className="grid grid-cols-1 gap-x-4 gap-y-5 @md:grid-cols-2">{children}</div>
      <div className="mt-6 flex justify-end">
        <button type="submit" disabled={pending} className={buttonClass("accent", "md", "max-sm:h-11 max-sm:flex-1")}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Aplicar filtros
        </button>
      </div>
    </form>
  );
}
