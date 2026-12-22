/**
 * Páginas e calendários de mentira para os testes de eventos: endereço → conteúdo, ou o código de erro que
 * o site devolveria. As regras de endereço (só públicos, sem portas estranhas) continuam as de verdade.
 */
export const pages = new Map<string, string | number>();
/** Endereços abertos, na ordem. O robots.txt não entra na conta. */
export const visits: string[] = [];

export function resetPages(): void {
  pages.clear();
  visits.length = 0;
}

export function fakeSafeFetch(real: typeof import("@/lib/safe-fetch")): typeof import("@/lib/safe-fetch") {
  const read = (raw: string, gone: string) => {
    const url = real.checkPublicUrl(raw).toString();
    visits.push(url);
    const answer = pages.get(url);
    if (answer === undefined || answer === 404) throw new real.SafeFetchError(gone, "gone");
    if (typeof answer === "number") throw new real.SafeFetchError(`O site respondeu com erro (${answer}).`, "http");
    return { url, text: answer };
  };
  return {
    ...real,
    safeFetchHtml: async (raw) => {
      const { url, text } = read(raw, "A página não existe mais.");
      return { url, html: text };
    },
    safeFetchCalendar: async (raw) => read(raw.trim().replace(/^webcals?:\/\//i, "https://"), "O calendário não existe mais nesse endereço."),
    safeFetchRobots: async (origin) => {
      const robots = pages.get(new URL("/robots.txt", origin).toString());
      return typeof robots === "string" ? robots : null;
    },
  };
}
