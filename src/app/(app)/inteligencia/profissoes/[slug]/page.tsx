import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { marketContext } from "@/modules/market/context";
import { countOf, formatChange, formatCount, formatFact, formatMoney, formatNumber, formatPercent } from "@/modules/market/format";
import { EDUCATION_LABELS, PACE_LABELS, occupationView, type OccupationPay } from "@/modules/market/occupation-views";
import { occupationBySlug, type Occupation } from "@/modules/market/occupations";
import { periodLabel } from "@/modules/market/periods";
import { placeName } from "@/modules/market/countries";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { LineMultiples } from "@/components/market/line-charts";
import { CreateReport } from "@/components/market/report-forms";
import { OccupationChoice } from "@/components/market/occupation-choice";
import { Change, Place, SourceLine } from "@/components/market/parts";
import { SalaryRanges } from "@/components/market/salary-ranges";
import { Badge } from "@/components/ui/badge";
import { Bar } from "@/components/ui/bar";
import { Panel } from "@/components/ui/layout";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: occupationBySlug((await params).slug)?.label ?? "Profissão não encontrada" };
}

const NOTE_PLACES = { US: "Estados Unidos", GB: "Reino Unido", CA: "Canadá", BR: "Brasil" } as const;
const TOP_PAY = 12;

function PayRows({ rows, max }: { rows: OccupationPay[]; max: number }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((p) => (
        <li key={p.country} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] items-center gap-x-4 px-5 py-2 text-[13px] sm:grid-cols-[minmax(0,11rem)_5rem_minmax(0,1fr)_minmax(0,13rem)]">
          <Place code={p.country} name={p.name} />
          <span className="num text-right text-fg max-sm:justify-self-end">{formatMoney(p.inBrazil, "BRL")}</span>
          <Bar value={p.inBrazil} max={max} label={`${formatMoney(p.inBrazil, "BRL")} por mês`} className="max-sm:hidden" />
          <span className="text-xs leading-snug text-fg-subtle max-sm:col-span-2">
            <span className="num">{formatFact(p.salary)}</span>, <span className="num">{formatNumber(p.salary.sample ?? 0)}</span> respostas
          </span>
        </li>
      ))}
    </ul>
  );
}

function Codes({ occupation }: { occupation: Occupation }) {
  const notes = Object.entries(occupation.notes ?? {}) as [keyof typeof NOTE_PLACES, string][];
  if (!notes.length) return null;
  return (
    <Panel title="Como cada país define a profissão">
      <dl className="flex flex-col gap-3 text-[13px] leading-relaxed">
        {notes.map(([code, note]) => (
          <div key={code} className="grid grid-cols-1 gap-x-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt className="text-fg">{NOTE_PLACES[code]}</dt>
            <dd className="text-fg-muted">{note}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

export default async function OccupationPage({ params }: Props) {
  const user = await requireUser();
  const [{ slug }, activeId] = await Promise.all([params, resolveActiveProfileId(user.id, user.activeProfileId)]);
  const occupation = occupationBySlug(slug);
  if (!occupation) notFound();
  const now = new Date();
  const [view, context] = await Promise.all([occupationView(occupation, now), activeId ? marketContext(user.id, activeId) : null]);
  const { outlook, canada } = view;
  const maxPay = view.pay[0]?.inBrazil ?? 1;
  const maxAsked = view.asked[0]?.value ?? 1;
  const hot = view.technologies.filter((t) => t.value === 2);
  const plain = view.technologies.filter((t) => t.value !== 2);

  return (
    <>
      <header className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Link href="/inteligencia/profissoes" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> Profissões em alta
          </Link>
          <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-fg">{occupation.label}</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-fg-muted">{occupation.about}</p>
        </div>
        {context ? (
          <div className="flex shrink-0 flex-wrap items-start gap-2">
            <OccupationChoice profileId={context.profile.id} slug={occupation.slug} chosen={context.occupation.slug === occupation.slug} />
            <CreateReport profileId={context.profile.id} occupation={occupation.slug} />
          </div>
        ) : null}
      </header>

      <div className="flex flex-col gap-6">
        {view.ranges.length ? (
          <Panel title="Faixa de salário" description="Estatística oficial de cada país, valores brutos.">
            <div className="flex flex-col gap-4">
              <SalaryRanges ranges={view.ranges} />
              <SourceLine
                facts={view.ranges.flatMap((r) => [...Object.values(r.facts), r.ppp])}
                now={now}
                note={`Salário por hora vira anual com 40 horas por semana.${view.ranges.some((r) => r.country === "BR") ? " No Brasil só há a mediana, de 2022, e o 13º fica de fora." : ""}`}
              />
            </div>
          </Panel>
        ) : null}

        {view.pay.length ? (
          <Panel
            title="Onde o salário compra mais"
            description="Salário líquido por mês, convertido para o que compra no Brasil. Parte da mediana declarada na pesquisa, menos o imposto do país."
            bodyClassName="p-0"
          >
            <PayRows rows={view.pay.slice(0, TOP_PAY)} max={maxPay} />
            {view.pay.length > TOP_PAY ? (
              <details className="border-t border-line">
                <summary className="cursor-pointer px-5 py-3 text-[13px] text-fg-muted hover:text-fg">Ver os outros {view.pay.length - TOP_PAY} países</summary>
                <div className="border-t border-line">
                  <PayRows rows={view.pay.slice(TOP_PAY)} max={maxPay} />
                </div>
              </details>
            ) : null}
            <SourceLine className="border-t border-line px-5 py-3" facts={view.pay.map((p) => p.salary)} now={now} note="Imposto da OCDE e do Eurostat; preços e câmbio do Banco Mundial. Moradia e planos de saúde pesam mais em alguns países do que a média mostra." />
          </Panel>
        ) : null}

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          {outlook ? (
            <Panel title="Perspectiva" description={`Projeção do governo dos Estados Unidos até ${outlook.growth.period}, a única por profissão que o Farol lê.`}>
              <div className="flex flex-col gap-4">
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <Change value={outlook.growth.value} className="text-2xl font-semibold text-fg [&_svg]:size-5" />
                  <span className="text-[13px] text-fg-muted">{PACE_LABELS[outlook.growth.segment] ?? "no emprego"}</span>
                </p>
                <dl className="flex flex-col gap-2 text-[13px]">
                  {outlook.employed && outlook.projected ? (
                    <div className="flex items-baseline justify-between gap-4">
                      <dt className="text-fg-muted">Pessoas empregadas</dt>
                      <dd className="num text-right text-fg">
                        {formatCount(outlook.employed.value)} em {outlook.employed.period}, {formatCount(outlook.projected.value)} em {outlook.projected.period}
                      </dd>
                    </div>
                  ) : null}
                  {outlook.openings ? (
                    <div className="flex items-baseline justify-between gap-4">
                      <dt className="text-fg-muted">Vagas por ano, em média</dt>
                      <dd className="num text-right text-fg">{formatCount(outlook.openings.value)}</dd>
                    </div>
                  ) : null}
                  {view.inBrazil ? (
                    <div className="flex items-baseline justify-between gap-4">
                      <dt className="text-fg-muted">No Brasil, em {view.inBrazil.period}</dt>
                      <dd className="num text-right text-fg">{countOf(view.inBrazil.value, "pessoas")}</dd>
                    </div>
                  ) : null}
                </dl>
                <SourceLine facts={[outlook.growth, ...[outlook.employed, outlook.projected, outlook.openings, view.inBrazil].filter((f) => f !== null)]} now={now} note="As vagas incluem a troca de quem sai da profissão." />
              </div>
            </Panel>
          ) : null}

          {view.education.length ? (
            <Panel title="Formação" description="O que quem trabalha na profissão nos Estados Unidos diz ser exigido para começar.">
              <div className="flex flex-col gap-4">
                <ul className="flex flex-col gap-3">
                  {view.education.map((e) => (
                    <li key={e.segment} className="flex flex-col gap-1.5">
                      <p className="flex items-baseline justify-between gap-3 text-[13px]">
                        <span className="text-fg">{EDUCATION_LABELS[e.segment] ?? e.segment}</span>
                        <span className="num text-fg">{formatPercent(e.value, 0)}</span>
                      </p>
                      <Bar value={e.value} max={100} label={`${EDUCATION_LABELS[e.segment] ?? e.segment}: ${formatPercent(e.value)}`} />
                    </li>
                  ))}
                </ul>
                <SourceLine facts={view.education} now={now} note={view.jobZone ? `Preparo ${view.jobZone.value} em uma escala de 1 (pouco) a 5 (muito).` : undefined} />
              </div>
            </Panel>
          ) : null}

          {view.technologies.length ? (
            <Panel title="Tecnologias da profissão" description="As que mais aparecem nas vagas dos Estados Unidos.">
              <div className="flex flex-col gap-4">
                <ul className="flex flex-wrap gap-1.5" aria-label="Tecnologias em alta">
                  {hot.map((t) => (
                    <li key={t.segment}>
                      <Badge tone="blue" className="text-xs">
                        {t.segment}
                      </Badge>
                    </li>
                  ))}
                  {plain.map((t) => (
                    <li key={t.segment}>
                      <Badge className="text-xs">{t.segment}</Badge>
                    </li>
                  ))}
                </ul>
                <SourceLine facts={view.technologies} now={now} note={hot.length && plain.length ? "Em azul, as que também crescem nos anúncios de todas as profissões." : undefined} />
              </div>
            </Panel>
          ) : null}

          {view.asked.length ? (
            <Panel title="O que as vagas lidas pedem" description={`Parte das ${formatNumber(view.open?.value ?? 0)} vagas da profissão que o Farol leu.`}>
              <div className="flex flex-col gap-4">
                <ul className="flex flex-col gap-2">
                  {view.asked.map((f) => (
                    <li key={f.segment} className="grid grid-cols-[7.5rem_2.5rem_1fr] items-center gap-3 text-[13px]">
                      <span className="truncate text-fg">{f.segment.slice(5)}</span>
                      <span className="num text-right text-fg">{formatPercent(f.value, 0)}</span>
                      <Bar value={f.value} max={maxAsked} label={`${formatPercent(f.value)} das vagas`} />
                    </li>
                  ))}
                </ul>
                <SourceLine facts={view.asked} now={now} note={view.places.length ? `Países com mais vagas lidas: ${view.places.slice(0, 4).map((p) => `${placeName(p.country)} (${formatNumber(p.value)})`).join(", ")}.` : undefined} />
              </div>
            </Panel>
          ) : null}

          {canada.openings.length > 2 ? (
            <Panel title="Vagas abertas no Canadá" description={canada.offered ? `Salário médio oferecido: ${formatFact(canada.offered)}, ${periodLabel(canada.offered.period)}.` : "Pesquisa oficial com empresas, por trimestre."}>
              <div className="flex flex-col gap-4">
                <LineMultiples unit="count" caption="Vagas abertas no Canadá, por trimestre" series={[{ key: "openings", label: "Vagas", points: canada.openings.map((f) => ({ period: f.period, value: f.value })) }]} />
                <SourceLine facts={canada.openings} now={now} />
              </div>
            </Panel>
          ) : null}

          <Codes occupation={occupation} />
        </div>
        {outlook ? <p className="sr-only">Crescimento projetado: {formatChange(outlook.growth.value)}</p> : null}
      </div>
    </>
  );
}
