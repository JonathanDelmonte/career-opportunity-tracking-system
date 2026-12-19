"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Combobox, type PickOption } from "@/components/ui/combobox";
import { Flag } from "@/components/ui/flag";
import { searchCountries } from "@/lib/country-search";
import { cn } from "@/lib/utils";

/** País das regras mostradas: escolher já recalcula, sem botão. */
export function CountrySwitch({ value, options }: { value: string; options: PickOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  return (
    <div className={cn("w-full transition-opacity sm:w-56", pending && "opacity-60")}>
      <label htmlFor="pais" className="sr-only">
        País da vaga
      </label>
      <Combobox
        id="pais"
        name="pais"
        title="País da vaga"
        options={options}
        icon={(code) => <Flag code={code} />}
        search={searchCountries}
        searchPlaceholder="Buscar país…"
        defaultValue={value}
        onChange={(code) => startTransition(() => router.replace(`${pathname}?pais=${code}`, { scroll: false }))}
      />
    </div>
  );
}
