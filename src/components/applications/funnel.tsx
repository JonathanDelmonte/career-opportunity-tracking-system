import type { ReactNode } from "react";
import type { ApplicationStats } from "@/modules/applications/stats";

const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** Do que foi encontrado até a aprovação, com a taxa de cada passo em relação ao anterior. */
export function Funnel({ stats }: { stats: ApplicationStats }) {
  const { found, analyzed, prepared, sent, responded, interviews, approved } = stats;
  const steps: { label: string; value: number; detail: ReactNode }[] = [
    { label: "Encontradas", value: found, detail: "vagas do perfil" },
    { label: "Analisadas", value: analyzed, detail: found ? `${percent(analyzed, found)} das encontradas` : "pela IA" },
    { label: "Em preparação", value: prepared, detail: stats.awaiting ? `${stats.awaiting} para aprovar` : "antes do envio" },
    { label: "Enviadas", value: sent, detail: "no total" },
    { label: "Respostas", value: responded, detail: sent ? `${percent(responded, sent)} das enviadas` : "da empresa" },
    { label: "Entrevistas", value: interviews, detail: sent ? `${percent(interviews, sent)} das enviadas` : "obtidas" },
    { label: "Aprovadas", value: approved, detail: interviews ? `${percent(approved, interviews)} das entrevistas` : "no total" },
  ];
  return (
    // No celular, uma faixa que rola de lado: o quadro fica logo abaixo.
    <dl aria-label="Funil das candidaturas" className="scrollbar-thin flex gap-px overflow-x-auto rounded-xl border border-line bg-line sm:grid sm:grid-cols-4 sm:overflow-hidden xl:grid-cols-7">
      {steps.map((s) => (
        <div key={s.label} className="flex min-w-0 flex-col gap-1 bg-ink-900 px-4 py-3 max-sm:w-36 max-sm:shrink-0 sm:last:col-span-2 xl:last:col-span-1">
          <dt className="truncate text-xs text-fg-subtle">{s.label}</dt>
          <dd className="text-xl font-semibold leading-none tracking-tight text-fg">{s.value.toLocaleString("pt-BR")}</dd>
          <dd className="truncate text-[11px] text-fg-subtle">{s.detail}</dd>
        </div>
      ))}
    </dl>
  );
}
