import type { Metadata } from "next";
import { BookOpenCheck, Globe2 } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { compareCountries } from "@/modules/market/comparison";
import { marketContext, profileRanking, type MarketContext } from "@/modules/market/context";
import { COUNTRY_OPTIONS } from "@/modules/market/countries";
import { MAX_COMPARED } from "@/modules/market/markets";
import { OCCUPATION_OPTIONS, occupationBySlug } from "@/modules/market/occupations";
import { one, type SearchParams } from "@/lib/search-params";
import { comparedCountries } from "@/modules/market/params";
import { marketReadiness } from "@/modules/market/readiness";
import { readyTable } from "@/modules/market/tables";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { ComparisonTable, TableSources } from "@/components/market/comparison-table";
import { CountryPicker } from "@/components/market/country-picker";
import { ParamSelect } from "@/components/market/param-select";
import { LinkTabs } from "@/components/market/parts";
import { RankingView } from "@/components/market/ranking-view";
import { ReadingState } from "@/components/market/reading-state";
import { CreateReport } from "@/components/market/report-forms";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Análise de países" };
export const maxDuration = 120;

async function Comparison({ params, context, now }: { params: SearchParams; context: MarketContext; now: Date }) {
  const codes = comparedCountries(one(params, "paises"));
  const occupation = occupationBySlug(one(params, "profissao")) ?? context.occupation;
  const table = readyTable(await compareCountries(codes, occupation, now), now);
  const paises = `paises=${codes.join(",")}`;
  return (
    <Panel
      title="Países lado a lado"
      description="O mesmo dado de cada país, com a data ou a amostra de cada número. Onde a fonte não tem o país, a célula fica sem dado."
      actions={<CreateReport profileId={context.profile.id} countries={codes} occupation={occupation.slug} />}
      bodyClassName="p-0"
    >
      <div className="grid grid-cols-1 items-start gap-4 border-b border-line px-5 py-4 md:grid-cols-[minmax(0,1fr)_16rem]">
        <CountryPicker codes={codes} options={COUNTRY_OPTIONS} max={MAX_COMPARED} base={`/inteligencia/paises?ver=comparar&profissao=${occupation.slug}`} />
        <ParamSelect
          label="Profissão dos salários"
          param="profissao"
          value={occupation.slug}
          options={OCCUPATION_OPTIONS}
          base={`/inteligencia/paises?ver=comparar&${paises}`}
          className="h-11"
        />
      </div>
      <ComparisonTable table={table} caption={`Comparação entre ${table.columns.map((c) => c.name).join(", ")}`} />
      <TableSources sources={table.sources} className="border-t border-line px-5 py-4" />
    </Panel>
  );
}

export default async function CountriesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const [activeId, params] = await Promise.all([resolveActiveProfileId(user.id, user.activeProfileId), searchParams]);
  const context = activeId ? await marketContext(user.id, activeId) : null;
  if (!context)
    return (
      <>
        <PageHeader eyebrow="Inteligência" title="Análise de países" />
        <div className="surface">
          <EmptyState
            icon={<Globe2 />}
            title="Primeiro, crie um perfil"
            description="O ranking usa os idiomas, a nacionalidade e o país de quem vai trabalhar."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const now = new Date();
  const comparing = one(params, "ver") === "comparar";
  const readiness = await marketReadiness(now);
  return (
    <>
      <PageHeader
        eyebrow={`Inteligência · ${context.profile.label}`}
        title="Análise de países"
        description="Onde vale mais a pena trabalhar com tecnologia. O maior salário nem sempre ganha: contam também imposto, custo de vida, demanda, idioma e direito de trabalho."
        actions={
          <ButtonLink href="/inteligencia/fontes" variant="ghost">
            <BookOpenCheck aria-hidden /> Fontes e método
          </ButtonLink>
        }
      />
      <ReadingState readiness={readiness} />
      {readiness.ready ? (
        <>
          <LinkTabs
            label="Forma de ver"
            className="mb-5"
            items={[
              { href: "/inteligencia/paises", label: "Ranking para o perfil", active: !comparing },
              { href: "/inteligencia/paises?ver=comparar", label: "Lado a lado", active: comparing },
            ]}
          />
          {comparing ? <Comparison params={params} context={context} now={now} /> : <RankingView ranking={await profileRanking(context, now)} context={context} all={one(params, "todos") === "1"} now={now} />}
        </>
      ) : null}
    </>
  );
}
