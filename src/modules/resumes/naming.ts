import { RESUME_LOCALES } from "@/lib/languages";

/** Nome do currículo que nasce com o perfil e serve de base para os outros. */
export const MAIN_RESUME_TITLE = "Currículo principal";
export const RESUME_TITLE_MAX = 100;

/** Idioma de um currículo em texto corrido: "português", "inglês". */
export function resumeLanguageName(language: string): string {
  const label = RESUME_LOCALES.find((l) => l.value === language)?.label ?? RESUME_LOCALES[0].label;
  return label.replace(/ \(.*/, "").toLowerCase();
}

/** Nome de um currículo criado sem nome: "Currículo em inglês · Front-end". */
export function suggestedTitle(language: string, targetArea?: string | null): string {
  const title = `Currículo em ${resumeLanguageName(language)}`;
  const area = targetArea?.trim();
  return (area ? `${title} · ${area}` : title).slice(0, RESUME_TITLE_MAX);
}

/** Acrescenta um número quando já existe outro com o mesmo nome: "Currículo em inglês 2". */
export function freeTitle(title: string, taken: readonly string[]): string {
  let free = title.slice(0, RESUME_TITLE_MAX);
  for (let n = 2; taken.includes(free); n++) free = `${title.slice(0, RESUME_TITLE_MAX - 4)} ${n}`;
  return free;
}
