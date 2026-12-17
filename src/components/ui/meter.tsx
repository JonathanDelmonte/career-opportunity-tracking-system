import { cn } from "@/lib/utils";

/**
 * Barra de progresso em SVG (sem atributos style — compatível com a CSP).
 * value: 0–100.
 */
export function Meter({
  value,
  label,
  tone = "accent",
  className,
}: {
  value: number;
  label: string;
  tone?: "accent" | "success" | "warning";
  className?: string;
}) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const fill = { accent: "fill-accent", success: "fill-success", warning: "fill-warning" }[tone];
  // O trilho é um passo mais claro da mesma cor: o estado se lê na barra inteira.
  const track = { accent: "fill-accent/15", success: "fill-success/15", warning: "fill-warning/15" }[tone];
  return (
    <svg
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      className={cn("block h-1.5 w-full overflow-hidden rounded-full", className)}
      preserveAspectRatio="none"
      viewBox="0 0 100 6"
    >
      <rect x="0" y="0" width="100" height="6" rx="3" className={track} />
      {v > 0 ? <rect x="0" y="0" width={v} height="6" rx="3" className={fill} /> : null}
    </svg>
  );
}
