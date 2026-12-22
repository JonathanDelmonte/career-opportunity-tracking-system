/** Evita open redirect: aceita apenas caminhos internos absolutos. O ";" vai codificado: solto, o Next corta o destino ali. */
export function safeNext(value: string | null | undefined, fallback = "/painel"): string {
  if (!value) return fallback;
  return value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value.replace(/;/g, "%3B") : fallback;
}
