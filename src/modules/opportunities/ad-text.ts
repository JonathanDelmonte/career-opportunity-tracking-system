import { detectLanguage, detectRequiredLanguages, detectRestrictions, detectVisaSponsorship } from "@/modules/sources/classify";

/**
 * Texto do anúncio colado pela pessoa. Há fontes que mandam só o título ou um resumo, e então nem a elegibilidade nem a
 * IA conhecem os requisitos. O texto fica no resultado do perfil (OpportunityMatch.adText), nunca na vaga pública, que é
 * de todos, e vale no lugar da descrição.
 */

/** Fontes sem o texto do anúncio: um alerta traz só o título e um resumo, e o da ONU é montado pelo Farol. */
export const SOURCES_WITHOUT_AD = ["email", "un"];
/** Fontes que mandam só o começo do anúncio. */
const EXCERPT_SOURCES = ["adzuna", "jooble"];

/** Falta o anúncio completo, e vale a pena pedi-lo à pessoa. */
export function lacksAdText(o: { source: string; description: string | null }): boolean {
  return !o.description || SOURCES_WITHOUT_AD.includes(o.source) || EXCERPT_SOURCES.includes(o.source);
}

interface AdFacts {
  language: string | null;
  requiredLanguages: string[];
  restrictions: string[];
  visaSponsorship: boolean | null;
}

/** A vaga com o texto colado: ele troca a descrição e acrescenta os idiomas, as exigências e o visto que a fonte não trouxe. */
export function withAdText<T extends AdFacts>(posting: T, adText: string | null): T {
  if (!adText) return posting;
  const languages = new Map(posting.requiredLanguages.map((entry) => entry.split(":") as [string, string]));
  for (const { lang, demand } of detectRequiredLanguages(adText)) languages.set(lang, demand);
  return {
    ...posting,
    description: adText,
    language: detectLanguage(adText) ?? posting.language,
    requiredLanguages: [...languages].map((entry) => entry.join(":")),
    restrictions: [...new Set([...posting.restrictions, ...detectRestrictions(adText)])],
    visaSponsorship: posting.visaSponsorship ?? detectVisaSponsorship(adText),
  };
}
