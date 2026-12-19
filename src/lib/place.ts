import { findBrazilState } from "./brazil";
import { countryName } from "./countries";

/** "Juiz de Fora, MG" no Brasil; "Lisboa, Portugal" fora dele. Vazio se nada foi informado. */
export function placeText(p: { city?: string | null; state?: string | null; country?: string | null } | null | undefined): string {
  if (!p) return "";
  const brazil = !p.country || p.country === "BR";
  const region = brazil ? (findBrazilState(p.state ?? "")?.code ?? p.state) : p.state;
  const local = [p.city, region].filter(Boolean);
  if (p.country && (!brazil || !local.length)) local.push(countryName(p.country));
  return local.join(", ");
}
