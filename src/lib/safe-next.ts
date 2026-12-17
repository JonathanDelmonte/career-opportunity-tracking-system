/** Evita open redirect: aceita apenas caminhos internos absolutos. */
export function safeNext(value: string | null | undefined, fallback = "/painel"): string {
  if (!value) return fallback;
  return value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : fallback;
}
