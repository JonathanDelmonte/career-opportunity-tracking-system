import Link from "@/components/ui/link";
import { ArrowRight, ChevronDown, SlidersHorizontal } from "lucide-react";
import type { MarketContext } from "@/modules/market/context";
import { COMPONENT_KEYS, COMPONENTS, DEFAULT_WEIGHTS, MAX_WEIGHT, type RankedCountry } from "@/modules/market/ranking";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Flag } from "@/components/ui/flag";
import { Notice, Panel } from "@/components/ui/layout";
import { ScoreBar, ScoreParts } from "./score";
import { WeightsForm } from "./weights-form";

const TOP = 10;
const COLUMNS = "xl:grid-cols-[1.75rem_minmax(0,12rem)_repeat(5,minmax(0,1fr))_2.5rem_1rem]";

/** Ranking de países para o perfil: cada linha abre a conta inteira da nota. */
export function RankingView({ ranking, context, all, now }: { ranking: RankedCountry[]; context: MarketContext; all: boolean; now: Date }) {
  const { profile, weights } = context;
  const scored = ranking.filter((r) => r.score !== null);
  const rest = ranking.filter((r) => r.score === null);
  const top = scored.slice(0, all ? undefined : TOP);
  // Quem mora fora dos primeiros ainda aparece, para comparar com onde está hoje.
  const home = scored.find((r) => r.home);
  const shown = home && !top.includes(home) ? [...top, home] : top;
  const missing = [
    ...(context.ranking.languages.length ? [] : [{ label: "os idiomas", href: `/perfis/${profile.id}/idiomas` }]),
    ...(context.ranking.rights ? [] : [{ label: "a nacionalidade", href: `/perfis/${profile.id}/nacionalidades` }]),
  ];
  return (
    <div className="flex flex-col gap-5">
      {context.isMinor ? (
        <Notice tone="accent">Perfil de menor de idade: use estes números para planejar estudo e idioma. As regras de visto e de trabalho abaixo são para adultos.</Notice>
      ) : null}
      {missing.length ? (
        <Notice tone="warning">
          Registre{" "}
          {missing.map((m, i) => (
            <span key={m.href}>
              {i ? " e " : ""}
              <Link href={m.href} className="text-fg underline decoration-line-strong underline-offset-2">
                {m.label}
              </Link>
            </span>
          ))}{" "}
          no perfil. Sem isso, a nota só mede a economia de cada país.
        </Notice>
      ) : null}

      <Disclosure
        icon={<SlidersHorizontal />}
        title={context.customWeights ? "O que pesa na nota (pesos seus)" : "O que pesa na nota"}
        summary={COMPONENT_KEYS.map((k) => `${COMPONENTS[k].label} ${weights[k]}`).join(" · ")}
        className="bg-ink-900"
      >
        <WeightsForm
          key={JSON.stringify(weights)}
          profileId={profile.id}
          max={MAX_WEIGHT}
          fields={COMPONENT_KEYS.map((key) => ({ key, label: COMPONENTS[key].label, question: COMPONENTS[key].question, value: weights[key], standard: DEFAULT_WEIGHTS[key] }))}
        />
      </Disclosure>

      <Panel
        title={`Países para ${profile.label}`}
        description={`Nota de 0 a 100 entre ${scored.length} países com dados suficientes. Abra um país para ver a conta e as fontes.`}
        actions={
          scored.length > TOP ? (
            <Link href={all ? "/inteligencia/paises" : "/inteligencia/paises?todos=1"} scroll={false} className={buttonClass("secondary", "sm")}>
              {all ? "Só os primeiros" : `Ver os ${scored.length}`}
            </Link>
          ) : undefined
        }
        bodyClassName="p-0"
      >
        <div aria-hidden className={`hidden gap-4 px-5 py-2 text-xs font-medium text-fg-subtle xl:grid ${COLUMNS}`}>
          <span />
          <span>País</span>
          {COMPONENT_KEYS.map((k) => (
            <span key={k}>{COMPONENTS[k].label}</span>
          ))}
          <span className="text-right">Nota</span>
          <span />
        </div>
        <ol className="divide-y divide-line border-line xl:border-t">
          {shown.map((r) => (
            <li key={r.code}>
              <details className="group">
                <summary className={`grid cursor-pointer grid-cols-[1.5rem_minmax(0,1fr)_2.5rem_1rem] items-center gap-x-3 gap-y-1 px-5 py-3 hover:bg-white/[0.02] xl:gap-4 ${COLUMNS}`}>
                  <span className="num text-[13px] text-fg-subtle">{r.position}</span>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Flag code={r.code} />
                    <span className="min-w-0 truncate text-sm font-medium text-fg">{r.name}</span>
                    {r.home ? <Badge>Você mora aqui</Badge> : null}
                  </span>
                  {r.components.map((p) => (
                    <ScoreBar key={p.key} part={p} className="hidden xl:flex" />
                  ))}
                  <span className="num text-right text-lg font-semibold leading-none text-fg">
                    {r.score}
                    <span className="sr-only"> de 100</span>
                  </span>
                  <ChevronDown aria-hidden className="size-4 text-fg-subtle transition-transform group-open:rotate-180" />
                  <span className="col-start-2 col-end-4 text-xs leading-relaxed text-fg-subtle xl:hidden">
                    {r.components
                      .filter((p) => p.key !== "competition" && p.key !== "demand")
                      .map((p) => (p.key === "pay" ? p.headline : p.short))
                      .join(" · ")}
                  </span>
                </summary>
                <div className="flex flex-col gap-5 border-t border-line bg-white/[0.012] px-5 py-5">
                  <ScoreParts parts={r.components} weights={weights} now={now} />
                  <Link href={`/inteligencia/paises/${r.code.toLowerCase()}`} className={buttonClass("secondary", "sm", "self-start")}>
                    Salários, vagas e regras de visto <ArrowRight aria-hidden />
                  </Link>
                </div>
              </details>
            </li>
          ))}
        </ol>
      </Panel>

      {rest.length ? (
        <Disclosure title={`${rest.length} países sem nota`} summary="Falta algum dado que mudaria a comparação. O que existe está na página de cada um." className="bg-ink-900">
          <ul className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
            {rest.map((r) => (
              <li key={r.code} className="flex gap-2.5 text-[13px] leading-relaxed">
                <Flag code={r.code} className="mt-px" />
                <span className="min-w-0">
                  <Link href={`/inteligencia/paises/${r.code.toLowerCase()}`} className="font-medium text-fg underline-offset-2 hover:underline">
                    {r.name}
                  </Link>
                  <span className="block text-fg-subtle">{r.missing.join(". ")}.</span>
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}
