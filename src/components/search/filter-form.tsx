"use client";

import { useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { withParams } from "@/lib/search-params";
import { buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

type Param = [name: string, value: string];

/** Um formulário que vira endereço. O que `href` já traz (a aba, a ordem) continua como está. */
function useAddressForm(href: string) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [path = "", query] = href.split("?");
  const kept: Param[] = [...new URLSearchParams(query)];
  return {
    path,
    kept,
    keptFields: kept.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />),
    pending,
    /** Troca só o que muda na tela, e recolhe os filtros se estavam abertos. */
    open: (form: HTMLFormElement, target: string, params: Param[]) => {
      form.closest("details")?.removeAttribute("open");
      start(() => router.push(withParams(target, new URLSearchParams([...kept, ...params]))));
    },
  };
}

/** Filtros de uma busca. Tudo vai para o endereço da página; sem JavaScript, o formulário também funciona. */
export function FilterForm({
  href,
  adjust,
  children,
}: {
  /** Onde a busca abre, com o que os filtros não mudam. */
  href: string;
  /** Último ajuste nos valores (campo → itens) antes de abrir. Pode devolver outro caminho. */
  adjust?: (groups: Map<string, string[]>) => string | void;
  children: ReactNode;
}) {
  const { path, kept, keptFields, pending, open } = useAddressForm(href);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const groups = new Map<string, string[]>();
    for (const [key, raw] of new FormData(e.currentTarget)) {
      if (kept.some(([name]) => name === key)) continue;
      const items = String(raw).split(/[;\n]/).map((v) => v.trim()).filter(Boolean);
      if (items.length) groups.set(key, [...(groups.get(key) ?? []), ...items.map((v) => (v === "on" ? "1" : v))]);
    }
    const target = adjust?.(groups) ?? path;
    open(e.currentTarget, target, [...groups].map(([k, v]) => [k, [...new Set(v)].join(";")]));
  };

  return (
    <form method="get" action={path} onSubmit={submit} className="@container">
      {keptFields}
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

/** Busca por texto dentro de uma lista. `href`: a mesma lista, com os outros filtros e sem o texto. */
export function QuickSearch({ href, name, label, defaultValue }: { href: string; name: string; label: string; defaultValue: string }) {
  const { path, keptFields, pending, open } = useAddressForm(href);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get(name) ?? "").trim();
    open(e.currentTarget, path, text ? [[name, text]] : []);
  };

  return (
    <form method="get" action={path} role="search" onSubmit={submit} className="flex items-center gap-2">
      {keptFields}
      <div className="relative min-w-0 flex-1 sm:w-72 sm:flex-none">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
        <Input
          // Ao tirar o filtro ou trocar de lista, o campo acompanha.
          key={defaultValue}
          name={name}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={80}
          defaultValue={defaultValue}
          placeholder={label}
          aria-label={label}
          className="pl-9"
        />
      </div>
      <button type="submit" disabled={pending} className={buttonClass("secondary", "md")}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        Buscar
      </button>
    </form>
  );
}
