import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type BadgeTone = "neutral" | "accent" | "blue" | "success" | "warning" | "danger";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-white/[0.05] text-fg-muted border-line-strong",
  accent: "bg-accent/10 text-accent border-accent/25",
  blue: "bg-blue/10 text-[#8fb0ff] border-blue/25",
  success: "bg-success/10 text-success border-success/25",
  warning: "bg-warning/10 text-warning border-warning/25",
  danger: "bg-danger/10 text-danger border-danger/25",
};

export function Badge({ tone = "neutral", className, children }: { tone?: BadgeTone; className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-px text-[11px] font-medium leading-4 whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
