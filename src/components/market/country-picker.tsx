"use client";

import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { SearchPicker, type PickOption } from "@/components/ui/combobox";
import { Flag } from "@/components/ui/flag";

const icon = (code: string) => <Flag code={code} />;

/** Países comparados, até o limite de colunas que ainda se lê. A escolha fica no endereço da página. */
export function CountryPicker({ codes, options, max, base }: { codes: string[]; options: PickOption[]; max: number; base: string }) {
  const router = useRouter();
  const go = (next: string[]) => {
    const [path, query] = base.split("?");
    const params = new URLSearchParams(query);
    params.set("paises", next.join(","));
    router.push(`${path}?${params}`, { scroll: false });
  };
  const toggle = (code: string) => {
    if (codes.includes(code)) {
      if (codes.length > 1) go(codes.filter((c) => c !== code));
    } else if (codes.length < max) go([...codes, code]);
  };
  const name = (code: string) => options.find((o) => o.value === code)?.label ?? code;
  const full = codes.length >= max;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <SearchPicker
        id="paises-comparados"
        title="Países para comparar"
        placeholder={full ? `Tire um país para incluir outro (até ${max})` : "Incluir outro país…"}
        options={options}
        icon={icon}
        selected={codes}
        onPick={toggle}
        disabled={full}
      />
      <span id="paises-comparados-msg" className="sr-only">
        Até {max} países.
      </span>
      <ul className="flex flex-wrap gap-1.5" aria-label="Países comparados">
        {codes.map((code) => (
          <li key={code} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-ink-850 pl-1.5 pr-1 text-[13px] text-fg">
            <Flag code={code} />
            {name(code)}
            {codes.length > 1 ? (
              <button
                type="button"
                onClick={() => toggle(code)}
                aria-label={`Tirar ${name(code)}`}
                className="inline-flex size-7 items-center justify-center rounded-full text-fg-subtle hover:bg-white/[0.08] hover:text-fg"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : (
              <span className="w-1.5" />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
