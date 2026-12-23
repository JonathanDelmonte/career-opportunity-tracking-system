import { Meter } from "@/components/ui/meter";
import type { AiProviderView } from "./provider-form";

const UNIT = { requests: "pedidos", neurons: "neurônios" };

/** Quando a cota volta, se ela acabou; senão, o uso da cota gratuita de hoje, contado pelas chamadas do Farol. */
export function QuotaUse({ view }: { view: AiProviderView }) {
  const { paused, quotaBack, today } = view.status!;
  if (paused) return null;
  if (quotaBack) return <p className="text-[13px] text-warning">A cota acabou. As tarefas voltam a usar este provedor em {quotaBack}.</p>;
  if (!today) return null;
  return (
    <div className="flex max-w-sm flex-col gap-1.5">
      <p className="text-xs text-fg-subtle">
        Hoje: <span className="num text-fg-muted">{today.used.toLocaleString("pt-BR")}</span> de cerca de {today.max.toLocaleString("pt-BR")} {UNIT[today.unit]} gratuitos
        {today.model ? ` do ${today.model}` : ""}
      </p>
      <Meter value={(today.used / today.max) * 100} label={`Uso da cota gratuita de hoje (${view.label})`} tone={today.used >= today.max * 0.9 ? "warning" : "accent"} />
    </div>
  );
}
