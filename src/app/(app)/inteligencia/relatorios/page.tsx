import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ChevronRight, FileChartColumn, Globe2 } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { marketContext } from "@/modules/market/context";
import { COUNTRY_OPTIONS } from "@/modules/market/countries";
import { MAX_COMPARED } from "@/modules/market/markets";
import { OCCUPATION_OPTIONS, occupationBySlug } from "@/modules/market/occupations";
import { one, type SearchParams } from "@/lib/search-params";
import { comparedCountries } from "@/modules/market/params";
import { marketReadiness } from "@/modules/market/readiness";
import { listReports, REPORTS_MAX } from "@/modules/market/reports/service";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { CountryPicker } from "@/components/market/country-picker";
import { ParamSelect } from "@/components/market/param-select";
import { ReadingState } from "@/components/market/reading-state";
import { CreateReport } from "@/components/market/report-forms";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Relatórios de mercado" };
export const maxDuration = 120;

const PAGE = "/inteligencia/relatorios";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const [activeId, params] = await Promise.all([resolveActiveProfileId(user.id, user.activeProfileId), searchParams]);
  const context = activeId ? await marketContext(user.id, activeId) : null;
  if (!context)
    return (
      <>
        <PageHeader eyebrow="Inteligência" title="Relatórios" />
        <div className="surface">
          <EmptyState
            icon={<Globe2 />}
            title="Primeiro, crie um perfil"
            description="Os relatórios ficam guardados no perfil de quem vai trabalhar."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const [readiness, reports] = await Promise.all([marketReadiness(), listReports(context.profile.id)]);
  const codes = comparedCountries(one(params, "paises"));
  const salary = occupationBySlug(one(params, "profissao")) ?? context.occupation;
  const studied = occupationBySlug(one(params, "estudar")) ?? context.occupation;
  // Cada escolha fica no endereço, e mudar uma não desfaz as outras.
  const base = (skip: "paises" | "profissao" | "estudar") => {
    const all = { paises: codes.join(","), profissao: salary.slug, estudar: studied.slug };
    const kept = Object.entries(all).filter(([k]) => k !== skip);
    return `${PAGE}?${new URLSearchParams(kept)}`;
  };

  return (
    <>
      <PageHeader
        eyebrow={`Inteligência · ${context.profile.label}`}
        title="Relatórios"
        description="Uma cópia dos quadros de mercado com os números do dia e a fonte de cada um, para guardar, baixar ou comparar mais tarde."
      />
      <ReadingState readiness={readiness} />
      <div className="flex flex-col gap-6">
        {readiness.ready ? (
          <Panel title="Novo relatório" bodyClassName="grid grid-cols-1 divide-y divide-line lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:divide-x lg:divide-y-0">
            <section aria-labelledby="comparar" className="flex flex-col gap-4 p-5">
              <div>
                <h3 id="comparar" className="text-sm font-medium text-fg">
                  Comparar países
                </h3>
                <p className="mt-0.5 text-[13px] leading-relaxed text-fg-subtle">Demanda, salários, imposto, custo de vida, idioma, visto e a nota de cada país para o perfil.</p>
              </div>
              <CountryPicker codes={codes} options={COUNTRY_OPTIONS} max={MAX_COMPARED} base={base("paises")} />
              <ParamSelect label="Profissão dos salários" param="profissao" value={salary.slug} options={OCCUPATION_OPTIONS} base={base("profissao")} className="h-11" />
              <CreateReport profileId={context.profile.id} countries={codes} occupation={salary.slug} variant="accent" />
            </section>
            <section aria-labelledby="estudar" className="flex flex-col gap-4 p-5">
              <div>
                <h3 id="estudar" className="text-sm font-medium text-fg">
                  Estudar uma profissão
                </h3>
                <p className="mt-0.5 text-[13px] leading-relaxed text-fg-subtle">Faixa de salário por país, perspectiva, formação, tecnologias e o que as vagas pedem.</p>
              </div>
              <ParamSelect label="Profissão do relatório" param="estudar" value={studied.slug} options={OCCUPATION_OPTIONS} base={base("estudar")} className="h-11" />
              <CreateReport profileId={context.profile.id} occupation={studied.slug} variant="accent" />
            </section>
          </Panel>
        ) : null}

        <Panel title="Relatórios guardados" description={reports.length >= REPORTS_MAX ? `Limite de ${REPORTS_MAX} relatórios por perfil. Exclua um para criar outro.` : undefined} bodyClassName="p-0">
          {reports.length ? (
            <ul className="divide-y divide-line">
              {reports.map((r) => (
                <li key={r.id}>
                  <Link href={`${PAGE}/${r.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-white/[0.03]">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-fg">{r.title}</span>
                      <span className="mt-0.5 block text-xs text-fg-subtle">
                        {[r.kind === "COUNTRIES" ? "Comparação de países" : "Profissão", formatDateTime(r.createdAt), r.read ? "com leitura por IA" : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<FileChartColumn />} title="Nenhum relatório ainda" description="Os números das telas mudam quando as fontes publicam. O relatório guarda como estavam no dia em que você olhou." />
          )}
        </Panel>
      </div>
    </>
  );
}
