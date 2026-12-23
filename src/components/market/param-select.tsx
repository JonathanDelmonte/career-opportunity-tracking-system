"use client";

import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { Select } from "@/components/ui/field";

/** Escolha que muda a página pelo endereço, para o link poder ser guardado e compartilhado. */
export function ParamSelect({ label, param, value, options, base, className }: { label: string; param: string; value: string; options: { value: string; label: string }[]; base: string; className?: string }) {
  const router = useRouter();
  const go = (next: string) => {
    const [path, query] = base.split("?");
    const params = new URLSearchParams(query);
    if (next) params.set(param, next);
    const qs = params.toString();
    router.push(qs ? `${path}?${qs}` : path!, { scroll: false });
  };
  return (
    <Select aria-label={label} value={value} onChange={(e) => go(e.target.value)} className={cn("shrink-0", className)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}
