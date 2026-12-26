/**
 * Sites cujos termos proíbem leitura e uso automatizados (ou que exigem login): o servidor não abre as
 * páginas deles e a extensão do navegador não toca nelas (só mostra os textos para copiar).
 */
const NO_FETCH: { pattern: RegExp; name: string }[] = [
  { pattern: /(^|\.)linkedin\.com$/, name: "LinkedIn" },
  { pattern: /(^|\.)indeed\.[a-z.]+$/, name: "Indeed" },
  { pattern: /(^|\.)glassdoor\.[a-z.]+$/, name: "Glassdoor" },
  { pattern: /(^|\.)(wellfound\.com|angel\.co)$/, name: "Wellfound" },
  { pattern: /(^|\.)(welcometothejungle|otta)\.com$/, name: "Welcome to the Jungle" },
  { pattern: /(^|\.)(facebook|instagram)\.com$/, name: "Meta" },
  { pattern: /(^|\.)(x|twitter)\.com$/, name: "X" },
];

export function noFetchSite(host: string): string | null {
  const h = host.toLowerCase();
  return NO_FETCH.find((s) => s.pattern.test(h))?.name ?? null;
}
