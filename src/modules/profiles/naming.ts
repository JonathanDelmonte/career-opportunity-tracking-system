/** Nome com que o perfil aparece no menu e nas listas (seguro para uso no cliente). */
import { normalizeText } from "@/lib/utils";

export const LABEL_MAX = 60;

/** O apelido padrão é o próprio nome da pessoa, cortado em uma palavra inteira se for longo demais. */
export function labelFromName(fullName: string): string {
  const name = fullName.trim().replace(/\s+/g, " ");
  if (name.length <= LABEL_MAX) return name;
  const cut = name.slice(0, LABEL_MAX + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut.slice(0, LABEL_MAX)).trim();
}

/** Se os dois nomes podem ser da mesma pessoa: o primeiro nome de um aparece no outro. */
export function samePerson(a: string, b: string): boolean {
  const [x, y] = [a, b].map((name) => normalizeText(name).split(/\s+/)) as [string[], string[]];
  return y.includes(x[0]!) || x.includes(y[0]!);
}

/** Nome em destaque e, só quando for diferente, o apelido — para não repetir a mesma informação. */
export function profileNames(p: { label: string; fullName?: string | null }): { name: string; nickname: string | null } {
  const name = p.fullName?.trim() || p.label;
  return { name, nickname: p.label === name || p.label === labelFromName(name) ? null : p.label };
}
