import { cn, initials } from "@/lib/utils";

/** Uma pessoa da conta, como aparece nas listas e nas escolhas. */
export interface Person {
  id: string;
  name: string;
  accent: string;
}

/** Cor de identificação do perfil: iniciais sobre um tom suave da própria cor. */
const TINT: Record<string, string> = {
  cyan: "bg-[#12333a] text-accent",
  violet: "bg-[#2a2446] text-[#c0adff]",
  amber: "bg-[#3a2d16] text-warning",
  emerald: "bg-[#15362a] text-success",
  rose: "bg-[#3c1e28] text-[#ff8fa5]",
  sky: "bg-[#1c2a4a] text-[#8fb0ff]",
};

const SIZES = { sm: "size-7 rounded-lg text-[11px]", md: "size-9 rounded-[10px] text-[13px]", lg: "size-16 rounded-2xl text-xl" } as const;

/** Opção de "De quem?" para o ChoiceGroup. */
export const personChoice = (p: Person) => ({ value: p.id, label: p.name, icon: <ProfileAvatar name={p.name} accent={p.accent} size="sm" className="-ml-1.5" /> });

export function ProfileAvatar({ name, accent, size = "md", className }: { name: string; accent: string; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 select-none items-center justify-center font-semibold tracking-tight", TINT[accent] ?? TINT.cyan, SIZES[size], className)}>
      {initials(name)}
    </span>
  );
}
