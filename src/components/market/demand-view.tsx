import Link from "@/components/ui/link";
import { formatCount, formatPercent } from "@/modules/market/format";
import { POSTING_SECTORS, type PostingSector } from "@/modules/market/indicators";
import { periodLabel } from "@/modules/market/periods";
import { relativeChange, type DemandView as Demand, type YearChange } from "@/modules/market/views";
import { cn } from "@/lib/utils";
import { Bar } from "@/components/ui/bar";
import { buttonClass } from "@/components/ui/button";
import { Panel } from "@/components/ui/layout";
import { LineMultiples } from "./line-charts";
import { Change, LinkTabs, Place, SourceLine, TD, TH } from "./parts";

const TOP = 12;

const Yearly = ({ value, digits }: { value: YearChange | null; digits?: number }) => {
  const change = value && relativeChange(value);
  return change === null || change === undefined ? <span className="text-fg-subtle">–</span> : <Change value={change} digits={digits} />;
};

/** Vagas e demanda: anúncios ao longo do tempo, emprego, vagas abertas e trabalho remoto. */
export function DemandView({ view, sector, now }: { view: Demand; sector: PostingSector; now: Date }) {
  const mostPeople = view.employment[0]?.people.value ?? 1;
  const mostOpenings = view.openings[0]?.value.fact.value ?? 1;
  const latest = view.index[0]?.latest.fact.period;
  return (
    <div className="flex flex-col gap-6">
      {view.index.length ? (
        <Panel title="Anúncios de vagas desde 2020" description="100 é o nível de 1º de fevereiro de 2020. Acima da linha há mais anúncios que naquela data; abaixo, menos.">
          <div className="flex flex-col gap-5">
            <LinkTabs label="Área" className="-mx-1" items={Object.entries(POSTING_SECTORS).map(([key, label]) => ({ href: key === "software" ? "/inteligencia" : `/inteligencia?area=${key}`, label, active: key === sector }))} />
            <LineMultiples
              unit="index"
              baseline={100}
              caption={`Índice de anúncios de vagas em ${POSTING_SECTORS[sector].toLowerCase()} por país`}
              series={view.index.map((s) => {
                const change = relativeChange(s.latest);
                return {
                  key: s.country,
                  label: s.name,
                  flag: s.country,
                  points: s.series.map((f) => ({ period: f.period, value: f.value })),
                  detail: change === null ? undefined : `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change).toFixed(0)}% em um ano`,
                };
              })}
            />
            <SourceLine facts={view.index.flatMap((s) => s.series)} now={now} />
          </div>
        </Panel>
      ) : null}

      {view.sectors.some((s) => s.changes.some(Boolean)) ? (
        <Panel title="Áreas que crescem ou encolhem" description={`Mudança no número de anúncios em um ano, até ${latest ? periodLabel(latest) : "o último mês"}.`} bodyClassName="p-0">
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[620px]">
              <thead>
                <tr>
                  <th className={TH}>Área</th>
                  {view.index.map((s) => (
                    <th key={s.country} className={cn(TH, "text-right")}>
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line border-t border-line">
                {view.sectors.map((s) => (
                  <tr key={s.key}>
                    <td className={TD}>{s.label}</td>
                    {s.changes.map((c, i) => (
                      <td key={i} className={cn(TD, "text-right")}>
                        <Yearly value={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <SourceLine className="border-t border-line px-5 py-3" facts={view.sectors.flatMap((s) => s.changes.flatMap((c) => (c ? [c.fact] : [])))} now={now} />
        </Panel>
      ) : null}

      <Panel
        title="Onde trabalha mais gente em tecnologia"
        description="O tamanho do mercado mostra a demanda que já existe. O crescimento mostra para onde ela vai."
        actions={
          <Link href="/inteligencia/paises" className={buttonClass("secondary", "sm")}>
            Comparar países
          </Link>
        }
        bodyClassName="p-0"
      >
        <table className="w-full">
          <thead>
            <tr>
              <th className={TH}>País</th>
              <th className={cn(TH, "w-2/5 max-sm:hidden")}>Profissionais</th>
              <th className={cn(TH, "text-right sm:hidden")}>Profissionais</th>
              <th className={cn(TH, "text-right")}>
                <span className="max-sm:hidden">Parte dos empregos</span>
                <span className="sm:hidden">Dos empregos</span>
              </th>
              <th className={cn(TH, "text-right")}>Em 3 anos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line">
            {view.employment.slice(0, TOP).map((e) => (
              <tr key={e.country}>
                <td className={TD}>
                  <Place code={e.country} name={e.name} />
                </td>
                <td className={cn(TD, "max-sm:hidden")}>
                  <span className="grid grid-cols-[5.5rem_1fr] items-center gap-3">
                    <span className="num text-right">{formatCount(e.people.value)}</span>
                    <Bar value={e.people.value} max={mostPeople} label={`${formatCount(e.people.value)} profissionais`} />
                  </span>
                </td>
                <td className={cn(TD, "num text-right sm:hidden")}>{formatCount(e.people.value)}</td>
                <td className={cn(TD, "num text-right")}>{formatPercent(e.share)}</td>
                <td className={cn(TD, "text-right")}>{e.growth ? <Change value={e.growth.percent} /> : <span className="text-fg-subtle">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <SourceLine className="border-t border-line px-5 py-3" facts={view.employment.slice(0, TOP).flatMap((e) => [e.people, e.employed])} now={now} note="Japão, Coreia do Sul e Nova Zelândia não publicam esse recorte." />
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Países com mais vagas abertas" description="Vagas em aberto no setor de tecnologia, segundo pesquisas oficiais com empresas." bodyClassName="p-0">
          <table className="w-full">
            <thead>
              <tr>
                <th className={TH}>País</th>
                <th className={cn(TH, "w-2/5")}>Vagas</th>
                <th className={cn(TH, "text-right")}>Em um ano</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {view.openings.slice(0, 10).map((o) => (
                <tr key={o.country}>
                  <td className={TD}>
                    <Place code={o.country} name={o.name} />
                  </td>
                  <td className={TD}>
                    <span className="grid grid-cols-[3.75rem_1fr] items-center gap-2">
                      <span className="num text-right">{formatCount(o.value.fact.value)}</span>
                      <Bar value={o.value.fact.value} max={mostOpenings} label={`${formatCount(o.value.fact.value)} vagas`} />
                    </span>
                  </td>
                  <td className={cn(TD, "text-right")}>
                    <Yearly value={o.value} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <SourceLine
            className="border-t border-line px-5 py-3"
            facts={view.openings.slice(0, 10).map((o) => o.value.fact)}
            now={now}
            note="No Canadá, a soma das profissões de TI; nos outros, as vagas do setor. O Farol ainda não lê uma pesquisa desse tipo no Brasil nem nos Estados Unidos."
          />
        </Panel>

        <Panel title="Trabalho remoto e inteligência artificial" description="Parte dos anúncios do Indeed que cita cada um, em cada país." bodyClassName="p-0">
          <table className="w-full">
            <thead>
              <tr>
                <th className={TH}>País</th>
                <th className={cn(TH, "text-right")}>Remoto ou híbrido, em software</th>
                <th className={cn(TH, "text-right")}>Citam IA, em todas as áreas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {view.remote.map((r) => (
                <tr key={r.country}>
                  <td className={TD}>
                    <Place code={r.country} name={r.name} />
                  </td>
                  {[r.remote, r.ai].map((v, i) => (
                    <td key={i} className={cn(TD, "text-right")}>
                      {v ? (
                        <>
                          <span className="num">{formatPercent(v.fact.value, 0)}</span>
                          {v.before ? <Change className="ml-2 text-xs text-fg-subtle" value={v.fact.value - v.before.value} unit="p.p." /> : null}
                        </>
                      ) : (
                        <span className="text-fg-subtle">–</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <SourceLine
            className="border-t border-line px-5 py-3"
            facts={view.remote.flatMap((r) => (r.ai ? [r.remote.fact, r.ai.fact] : [r.remote.fact]))}
            now={now}
            note="A mudança, em pontos percentuais, é sobre um ano antes. Vaga remota pode exigir que a pessoa more no país: confira em cada uma."
          />
        </Panel>
      </div>
    </div>
  );
}
