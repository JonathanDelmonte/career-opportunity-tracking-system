import type { Metadata } from "next";
import type { SearchParams } from "@/modules/events/params";
import { EventSearchPage } from "@/components/events/search-page";

export const metadata: Metadata = { title: "Descobrir eventos" };
// A leitura das fontes e das páginas da web continua depois da resposta, dentro deste limite.
export const maxDuration = 300;

export default async function DiscoverEventsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <EventSearchPage
      params={await searchParams}
      description="Escreva o que procura, ou use os filtros. O Farol consulta listas e agendas públicas de eventos e junta tudo aqui, com a origem e a data da última conferência."
    />
  );
}
