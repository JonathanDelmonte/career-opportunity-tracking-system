import { cache } from "react";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, Columns3, Radar } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { compareCountries } from "@/modules/market/comparison";
import { marketContext, profileRanking } from "@/modules/market/context";
import { inPlace, marketCountry, placeName } from "@/modules/market/countries";
import { SURVEY_MIN_ANSWERS } from "@/modules/market/datasets";
import { countryView, type CountryOccupationRow } from "@/modules/market/country-view";
import { formatCount, formatFact, formatNumber } from "@/modules/market/format";
import { OCCUPATION_OPTIONS, occupationBySlug } from "@/modules/market/occupations";
import { one, type SearchParams } from "@/modules/market/params";
import { periodLabel } from "@/modules/market/periods";
import { TRUST_LABELS } from "@/modules/market/reliability";
import { readyTable } from "@/modules/market/tables";
import { EU } from "@/modules/market/types";
import { relativeChange } from "@/modules/market/views";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { ComparisonTable, TableSources } from "@/components/market/comparison-table";
import { ForeignersPanel } from "@/components/market/foreigners";
import { LineMultiples } from "@/components/market/line-charts";
import { ParamSelect } from "@/components/market/param-select";
import { Change, SourceLine, TD, TH } from "@/components/market/parts";
import { ScoreParts } from "@/components/market/score";
import { Bar } from "@/components/ui/bar";
import { ButtonLink } from "@/components/ui/button";
import { Flag } from "@/components/ui/flag";
import { Panel } from "@/components/ui/layout";
import { cn } from "@/lib/utils";

type Props = { params: Promise<{ codigo: string }>; searchParams: Promise<SearchParams> };

const country = cache((code: string) => marketCountry(code)?.code ?? null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const code = country((await params).codigo);
  return { title: code ? placeName(code) : "País não encontrado" };
}

const PER: Record<string, string> = { "salary.year": "por ano", "salary.month": "por mês", "salary.hour": "por hora" };

function Occupations({ rows, code, now }: { rows: CountryOccupationRow[]; code: string; now: Date }) {
  const facts = rows.flatMap((r) => [r.official, r.survey].filter((f) => f !== null));
  const [official, survey] = [rows.some((r) => r.official), rows.some((r) => r.survey)];
  return (
    <Panel title={`Salário por profissão ${inPlace(code)}`} description="Valores brutos. Mediana: metade ganha mais, metade ganha menos." bodyClassName="p-0">
      <div className="scrollbar-thin overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className={TH}>Profissão</th>
              {official ? <th className={cn(TH, "text-right")}>Estatística oficial</th> : null}
              {survey ? <th className={cn(TH, "text-right")}>Declarado na pesquisa, por ano</th> : null}
              <th className={cn(TH, "text-right")}>Vagas lidas</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line">
            {rows.map((r) => (
              <tr key={r.occupation.slug}>
                <td className={TD}>
                  <Link href={`/inteligencia/profissoes/${r.occupation.slug}`} className="text-fg underline-offset-2 hover:underline">
                    {r.occupation.label}
                  </Link>
                </td>
                {official ? (
                  <td className={cn(TD, "text-right")}>
                    {r.official ? (
                      <>
                        <span className="num block">{formatFact(r.official, { per: false })}</span>
                        <span className="block text-xs text-fg-subtle">
                          {PER[r.official.indicator]}, {r.official.segment === "mean" ? "média" : "mediana"} de {r.official.period}
                        </span>
                      </>
                    ) : (
                      <span className="text-fg-subtle">–</span>
                    )}
                  </td>
                ) : null}
                {survey ? (
                  <td className={cn(TD, "text-right")}>
                    {r.survey ? (
                      <>
                        <span className="num block">{formatFact(r.survey, { per: false })}</span>
                        <span className="num block text-xs text-fg-subtle">{formatNumber(r.survey.sample ?? 0)} respostas</span>
                      </>
                    ) : (
                      <span className="text-fg-subtle">–</span>
                    )}
                  </td>
                ) : null}
                <td className={cn(TD, "num text-right text-fg-muted")}>{r.open ? formatNumber(r.open.value) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SourceLine className="border-t border-line px-5 py-3" facts={facts} now={now} note={survey ? `A pesquisa é em dólar, com o câmbio da época. Profissões com menos de ${SURVEY_MIN_ANSWERS} respostas ficam de fora.` : undefined} />
    </Panel>
  );
}

export default async function CountryPage({ params, searchParams }: Props) {
  const user = await requireUser();
  const [{ codigo }, query, activeId] = await Promise.all([params, searchParams, resolveActiveProfileId(user.id, user.activeProfileId)]);
  const code = country(codigo);
  if (!code) notFound();
  const context = activeId ? await marketContext(user.id, activeId) : null;
  if (!context) redirect("/inteligencia/paises");

  const now = new Date();
  const occupation = occupationBySlug(one(query, "profissao")) ?? context.occupation;
  const columns = code === "BR" ? ["BR", EU, "US"] : [code, "BR"];
  const [ranking, view, comparison] = await Promise.all([profileRanking(context, now), countryView(code, context, now), compareCountries(columns, occupation, now)]);
  const ranked = ranking.find((r) => r.code === code)!;
  const total = ranking.filter((r) => r.score !== null).length;
  const table = readyTable(comparison, now);
  const mostPeople = view.languages[0]?.fact.value ?? 1;
  const path = `/inteligencia/paises/${code.toLowerCase()}`;

  return (
    <>
      <header className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Link href="/inteligencia/paises" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> Análise de países
          </Link>
          <h1 className="flex items-center gap-3 text-[22px] font-semibold leading-tight tracking-tight text-fg">
            <Flag code={code} size="md" /> {placeName(code)}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-fg-muted">
            {ranked.position
              ? `${ranked.position}º de ${total} países para ${context.profile.label}, com nota ${ranked.score} de 100. ${TRUST_LABELS[ranked.trust?.level ?? "low"]} nos números de salário e demanda.`
              : `Sem nota no ranking. ${ranked.missing.join(". ")}.`}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {code === "BR" ? null : (
            <ButtonLink href={`/inteligencia/paises?ver=comparar&paises=${code},BR,US`} variant="ghost">
              <Columns3 aria-hidden /> Comparar com outros
            </ButtonLink>
          )}
          <ButtonLink href={`/operacoes/nova?pais=${code}`}>
            <Radar aria-hidden /> Buscar vagas {inPlace(code)}
          </ButtonLink>
        </div>
      </header>

      <div className="flex flex-col gap-6">
        <Panel title="De onde vem a nota" description="Cada parte vai de 0 a 100. Os pesos são os do seu ranking.">
          <ScoreParts parts={ranked.components} weights={context.weights} now={now} />
        </Panel>

        <ForeignersPanel code={code} info={view.foreigners} right={view.right} isMinor={context.isMinor} />

        <Panel
          title={code === "BR" ? "O Brasil ao lado da União Europeia e dos Estados Unidos" : `${placeName(code)} e Brasil lado a lado`}
          actions={
            <ParamSelect label="Profissão dos salários" param="profissao" value={occupation.slug} options={OCCUPATION_OPTIONS} base={path} className="w-56 max-sm:w-44" />
          }
          bodyClassName="p-0"
        >
          <ComparisonTable table={table} caption={`Comparação entre ${table.columns.map((c) => c.name).join(", ")}`} />
          <TableSources sources={table.sources} className="border-t border-line px-5 py-4" />
        </Panel>

        {view.employment.length > 2 || view.index.length ? (
          <div className={cn("grid grid-cols-1 gap-6", view.employment.length > 2 && view.index.length > 0 && "lg:grid-cols-2")}>
            {view.employment.length > 2 ? (
              <Panel title="Quem trabalha com tecnologia" description="Pessoas ocupadas como profissionais de tecnologia, por ano.">
                <div className="flex flex-col gap-4">
                  <LineMultiples
                    unit="count"
                    caption={`Profissionais de tecnologia ${inPlace(code)}, por ano`}
                    series={[{ key: "employment", label: "Profissionais", points: view.employment.map((f) => ({ period: f.period, value: f.value })) }]}
                  />
                  <SourceLine
                    facts={view.employment}
                    now={now}
                    note={view.employment.some((f) => f.flag === "break") ? `O país mudou o método em ${view.employment.filter((f) => f.flag === "break").map((f) => f.period).join(" e ")}: antes e depois não se comparam.` : undefined}
                  />
                </div>
              </Panel>
            ) : null}
            {view.index.length ? (
              <Panel title="Anúncios de vagas por área" description="100 é o nível de 1º de fevereiro de 2020.">
                <div className="flex flex-col gap-4">
                  <LineMultiples
                    unit="index"
                    baseline={100}
                    className="grid-cols-2"
                    caption={`Índice de anúncios de vagas ${inPlace(code)}, por área`}
                    series={view.index.map((s) => {
                      const change = relativeChange(s.latest);
                      return { key: s.key, label: s.label, points: s.series.map((f) => ({ period: f.period, value: f.value })), detail: change === null ? undefined : `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change).toFixed(0)}% em um ano` };
                    })}
                  />
                  <SourceLine facts={view.index.flatMap((s) => s.series)} now={now} />
                </div>
              </Panel>
            ) : null}
          </div>
        ) : null}

        <div className={cn("grid grid-cols-1 items-start gap-6", view.languages.length > 0 && "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]")}>
          <Occupations rows={view.occupations} code={code} now={now} />
          {view.languages.length ? (
            <Panel title="Linguagens mais usadas" description="Pessoas que enviaram código ao GitHub no trimestre." bodyClassName="p-0">
              <ul className="divide-y divide-line">
                {view.languages.map((l) => {
                  const change = relativeChange(l);
                  return (
                    <li key={l.fact.segment} className="grid grid-cols-[5.5rem_4.25rem_1fr_4rem] items-center gap-3 px-5 py-2 text-[13px]">
                      <span className="truncate text-fg">{l.fact.segment}</span>
                      <span className="num text-right text-fg">{formatCount(l.fact.value)}</span>
                      <Bar value={l.fact.value} max={mostPeople} label={`${formatCount(l.fact.value)} pessoas`} />
                      <span className="text-right">{change === null ? null : <Change value={change} />}</span>
                    </li>
                  );
                })}
              </ul>
              <SourceLine className="border-t border-line px-5 py-3" facts={view.languages.map((l) => l.fact)} now={now} note="A mudança é sobre um ano antes." />
            </Panel>
          ) : null}
        </div>

        {view.open ? (
          <p className="text-[13px] leading-relaxed text-fg-muted">
            O Farol leu <span className="num text-fg">{formatNumber(view.open.value)}</span> {view.open.value === 1 ? "vaga de tecnologia aberta" : "vagas de tecnologia abertas"} {inPlace(code)} até a {periodLabel(view.open.period)}, nas fontes que as suas operações usam.
          </p>
        ) : null}
      </div>
    </>
  );
}
