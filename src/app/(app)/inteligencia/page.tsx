import type { Metadata } from "next";
import { BookOpenCheck } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { marketCountry } from "@/modules/market/countries";
import { POSTING_SECTORS, type PostingSector } from "@/modules/market/indicators";
import { occupationBySlug } from "@/modules/market/occupations";
import { marketReadiness } from "@/modules/market/readiness";
import { demandView, requirementsView, technologiesView } from "@/modules/market/views";
import { DemandView } from "@/components/market/demand-view";
import { LinkTabs } from "@/components/market/parts";
import { ReadingState } from "@/components/market/reading-state";
import { RequirementsView } from "@/components/market/requirements-view";
import { TechnologiesView } from "@/components/market/technologies-view";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Mercado de trabalho" };
// A primeira leitura das fontes continua depois da resposta, dentro deste limite.
export const maxDuration = 120;

const VIEWS = [
  { value: "demanda", label: "Vagas e demanda", href: "/inteligencia" },
  { value: "tecnologias", label: "Tecnologias", href: "/inteligencia?ver=tecnologias" },
  { value: "requisitos", label: "O que as vagas pedem", href: "/inteligencia?ver=requisitos" },
] as const;

const TECH_VIEWS = ["language", "framework", "database", "cloud"] as const;

export default async function MarketPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const view = VIEWS.find((v) => v.value === one("ver"))?.value ?? "demanda";
  const now = new Date();
  const readiness = await marketReadiness(now);

  const content = async () => {
    if (view === "tecnologias") {
      const group = TECH_VIEWS.find((g) => g === one("grupo")) ?? "language";
      const country = marketCountry(one("pais"))?.code ?? "BR";
      return <TechnologiesView view={await technologiesView(group, country, now)} group={group} country={country} now={now} />;
    }
    if (view === "requisitos") {
      const occupation = occupationBySlug(one("profissao"))?.slug ?? "";
      return <RequirementsView view={await requirementsView(occupation, now)} occupation={occupation} now={now} />;
    }
    const sector = (one("area") in POSTING_SECTORS ? one("area") : "software") as PostingSector;
    return <DemandView view={await demandView(sector, now)} sector={sector} now={now} />;
  };

  return (
    <>
      <PageHeader
        eyebrow="Inteligência"
        title="Mercado de trabalho"
        description="Onde há vagas de tecnologia, o que elas pedem e para onde o mercado vai. Todo quadro mostra a fonte, a data e o quanto dá para confiar."
        actions={
          <ButtonLink href="/inteligencia/fontes" variant="ghost">
            <BookOpenCheck aria-hidden /> Fontes e método
          </ButtonLink>
        }
      />
      <ReadingState readiness={readiness} />
      {readiness.ready ? (
        <>
          <LinkTabs label="Assunto" className="mb-5" items={VIEWS.map((v) => ({ href: v.href, label: v.label, active: v.value === view }))} />
          {await content()}
        </>
      ) : null}
    </>
  );
}
