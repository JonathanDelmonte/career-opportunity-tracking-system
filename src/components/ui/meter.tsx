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
  const fill = { accent: "stroke-accent", success: "stroke-success", warning: "stroke-warning" }[tone];
  // O trilho é um passo mais claro da mesma cor: o estado se lê na barra inteira.
  const track = { accent: "bg-accent/15", success: "bg-success/15", warning: "bg-warning/15" }[tone];
  return (
    <svg
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      className={cn("block h-1.5 w-full overflow-hidden rounded-full", track, className)}
      preserveAspectRatio="none"
      viewBox="0 0 100 6"
    >
      {/* Um traço, e não um retângulo: a ponta fica redonda em qualquer largura. */}
      {v > 0 ? <line x1="0" y1="3" x2={v} y2="3" strokeWidth="6" strokeLinecap="round" vectorEffect="non-scaling-stroke" className={fill} /> : null}
    </svg>
  );
}
