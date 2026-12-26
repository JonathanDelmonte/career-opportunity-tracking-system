import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { SearchParams } from "@/lib/search-params";
import { opportunityPage } from "@/modules/opportunities/filters";
import { OpportunityListPage } from "@/components/opportunities/list-page";

// "Candidatar-se" lê as perguntas do formulário logo depois da resposta, dentro deste limite.
export const maxDuration = 300;

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  return { title: opportunityPage((await params).slug)?.title ?? "Oportunidades" };
}

export default async function OpportunityCategoryPage({ params, searchParams }: Params) {
  const at = opportunityPage((await params).slug);
  if (!at) notFound();
  return <OpportunityListPage at={at} params={await searchParams} />;
}
