import { formatCount, formatPercent } from "@/modules/market/format";
import { TECH_GROUPS, type TechGroup } from "@/modules/market/indicators";
import { inPlace } from "@/modules/market/countries";
import { relativeChange, type TechnologiesView as Technologies } from "@/modules/market/views";
import { cn } from "@/lib/utils";
import { Bar } from "@/components/ui/bar";
import { Panel } from "@/components/ui/layout";
import { ParamSelect } from "./param-select";
import { Change, LinkTabs, SourceLine, TD, TH } from "./parts";

const GROUPS = ["language", "framework", "database", "cloud"] as const satisfies readonly TechGroup[];

export function TechnologiesView({ view, group, country, now }: { view: Technologies; group: (typeof GROUPS)[number]; country: string; now: Date }) {
  const mostUsed = view.usage[0]?.usage.value ?? 1;
  const mostAsked = view.asked[0]?.value ?? 1;
  const mostPeople = view.languages[0]?.fact.value ?? 1;
  const href = (g: string) => `/inteligencia?ver=tecnologias${g === "language" ? "" : `&grupo=${g}`}${country === "BR" ? "" : `&pais=${country}`}`;
  return (
    <div className="flex flex-col gap-6">
      <Panel title="O que quem programa usa" description="Parte dos desenvolvedores que usou cada tecnologia no último ano, no mundo todo." bodyClassName="p-0">
        <div className="px-4 pt-4">
          <LinkTabs label="Grupo de tecnologias" items={GROUPS.map((g) => ({ href: href(g), label: TECH_GROUPS[g], active: g === group }))} />
        </div>
        <table className="mt-2 w-full">
          <thead>
            <tr>
              <th className={TH}>{TECH_GROUPS[group]}</th>
              <th className={cn(TH, "w-2/5")}>Usam</th>
              <th className={cn(TH, "text-right")}>Desde 2021</th>
              <th className={cn(TH, "text-right")}>
                <span className="max-sm:hidden">Nas vagas lidas pelo Farol</span>
                <span className="sm:hidden">Nas vagas</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line">
            {view.usage.map((t) => (
              <tr key={t.name}>
                <td className={TD}>{t.name}</td>
                <td className={TD}>
                  <span className="grid grid-cols-[2.5rem_1fr] items-center gap-2">
                    <span className="num text-right">{formatPercent(t.usage.value, 0)}</span>
                    <Bar value={t.usage.value} max={mostUsed} label={`${formatPercent(t.usage.value)} usam`} />
                  </span>
                </td>
                <td className={cn(TD, "text-right")}>{t.first ? <Change value={t.usage.value - t.first.value} unit="p.p." /> : <span className="text-fg-subtle">–</span>}</td>
                <td className={cn(TD, "num text-right")}>{t.ads ? formatPercent(t.ads.value, 0) : <span className="text-fg-subtle">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <SourceLine
          className="border-t border-line px-5 py-3"
          facts={view.usage.flatMap((t) => (t.ads ? [t.usage, t.ads] : [t.usage]))}
          now={now}
          note="A mudança é em pontos percentuais. Sem número em 2021, a tecnologia ainda não estava na pesquisa."
        />
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {view.asked.length ? (
          <Panel title="O que as vagas mais pedem" description="Parte das vagas de tecnologia lidas pelo Farol que cita cada tecnologia." bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {view.asked.map((f) => (
                <li key={f.segment} className="grid grid-cols-[8.5rem_2.5rem_1fr] items-center gap-3 px-5 py-2 text-[13px]">
                  <span className="truncate text-fg">{f.segment.slice(5)}</span>
                  <span className="num text-right text-fg">{formatPercent(f.value, 0)}</span>
                  <Bar value={f.value} max={mostAsked} label={`${formatPercent(f.value)} das vagas`} />
                </li>
              ))}
            </ul>
            <SourceLine className="border-t border-line px-5 py-3" facts={view.asked} now={now} />
          </Panel>
        ) : null}

        {view.languages.length ? (
          <Panel
            title={`Linguagens usadas ${inPlace(country)}`}
            description="Pessoas que enviaram código em cada linguagem ao GitHub no trimestre."
            actions={
              <ParamSelect
                label="País"
                param="pais"
                value={country}
                options={view.languageCountries.map((c) => ({ value: c.code, label: c.name }))}
                base={`/inteligencia?ver=tecnologias${group === "language" ? "" : `&grupo=${group}`}`}
                className="w-44"
              />
            }
            bodyClassName="p-0"
          >
            <ul className="divide-y divide-line">
              {view.languages.map((l) => {
                const change = relativeChange(l);
                return (
                  <li key={l.fact.segment} className="grid grid-cols-[6rem_4.25rem_1fr_4rem] items-center gap-3 px-5 py-2 text-[13px]">
                    <span className="truncate text-fg">{l.fact.segment}</span>
                    <span className="num text-right text-fg">{formatCount(l.fact.value)}</span>
                    <Bar value={l.fact.value} max={mostPeople} label={`${formatCount(l.fact.value)} pessoas`} />
                    <span className="text-right">{change === null ? null : <Change value={change} />}</span>
                  </li>
                );
              })}
            </ul>
            <SourceLine className="border-t border-line px-5 py-3" facts={view.languages.map((l) => l.fact)} now={now} note="A mudança é sobre o mesmo trimestre do ano anterior. Uma pessoa pode contar em várias linguagens." />
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
