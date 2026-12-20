import { cn } from "@/lib/utils";

const LOOK: Record<string, { label: string; className: string }> = {
  pdf: { label: "PDF", className: "bg-danger/15 text-danger" },
  docx: { label: "Word", className: "bg-blue/15 text-[#8fb0ff]" },
  png: { label: "PNG", className: "bg-success/15 text-success" },
  jpg: { label: "JPG", className: "bg-success/15 text-success" },
  jpeg: { label: "JPG", className: "bg-success/15 text-success" },
};

/** Folha com o tipo do arquivo: dá para achar o PDF ou a foto antes de ler o nome. */
export function FileTile({ name, className }: { name: string; className?: string }) {
  const look = LOOK[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? { label: "Arq.", className: "bg-white/[0.08] text-fg-muted" };
  return (
    <span
      aria-hidden
      className={cn("flex h-12 w-10 shrink-0 items-end justify-center rounded-md rounded-tr-[14px] pb-1.5 text-[11px] font-semibold", look.className, className)}
    >
      {look.label}
    </span>
  );
}
