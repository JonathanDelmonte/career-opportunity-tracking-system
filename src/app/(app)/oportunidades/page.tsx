import type { Metadata } from "next";
import type { SearchParams } from "@/lib/search-params";
import { ALL_TITLE } from "@/modules/opportunities/filters";
import { OpportunityListPage } from "@/components/opportunities/list-page";

export const metadata: Metadata = { title: ALL_TITLE };
// "Candidatar-se" lê as perguntas do formulário logo depois da resposta, dentro deste limite.
export const maxDuration = 300;

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <OpportunityListPage params={await searchParams} />;
}
