import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { categoryFromSlug, categoryLabel, type EventCategory } from "@/modules/events/categories";
import type { SearchParams } from "@/modules/events/params";
import { EventSearchPage } from "@/components/events/search-page";

// A leitura das fontes e das páginas da web continua depois da resposta, dentro deste limite.
export const maxDuration = 300;

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

const DESCRIPTIONS: Partial<Record<EventCategory, string>> = {
  WORKSHOP: "Oficinas, minicursos e aulas práticas de qualquer assunto.",
  CONFERENCE: "Congressos, conferências, simpósios, seminários e fóruns de qualquer assunto.",
  ENTREPRENEURSHIP: "Encontros, feiras e programas para quem tem ou quer abrir um negócio.",
  TECHNOLOGY: "Conferências, encontros e oficinas de tecnologia no Brasil e no mundo.",
};

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const category = categoryFromSlug((await params).slug);
  return { title: category ? categoryLabel(category) : "Eventos" };
}

export default async function EventCategoryPage({ params, searchParams }: Params) {
  const category = categoryFromSlug((await params).slug);
  if (!category) notFound();
  return <EventSearchPage fixedCategory={category} params={await searchParams} description={DESCRIPTIONS[category] ?? `Eventos da categoria ${categoryLabel(category)}, no Brasil e no mundo.`} />;
}
