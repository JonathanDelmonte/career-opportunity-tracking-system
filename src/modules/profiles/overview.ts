import { nationalityName } from "@/lib/country-search";
import { languageName } from "@/lib/languages";
import type { ProfileAggregate } from "./aggregate";
import type { CompletenessItem } from "./completeness";
import { CONTRACT_TYPE_LABELS, EDUCATION_LEVEL_LABELS, WORK_MODE_LABELS } from "./labels";

/** "TypeScript, React, SQL e mais 4" */
export function listSome(names: readonly string[], max = 3): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} e mais ${names.length - max}`;
}

/** Itens da página de dados pessoais, para dizer o que falta quando falta um só. */
const PERSONAL_ITEMS: Record<string, string> = {
  birthDate: "a data de nascimento",
  location: "a cidade",
  contact: "o e-mail",
  phone: "o telefone",
  links: "um link",
  headline: "o título profissional",
  summary: "o resumo",
  guardian: "o responsável",
};

export interface SectionSummary {
  slug: string;
  /** O que já tem, em uma linha. Vazio: nada cadastrado. */
  detail: string;
  /** Falta completar algo, mesmo com dados. */
  incomplete?: boolean;
}

/** Uma linha por seção do perfil: o que já está lá (ou o que falta nos dados pessoais). */
export function sectionSummaries(p: ProfileAggregate, items: readonly CompletenessItem[]): SectionSummary[] {
  const missing = items.filter((i) => !i.done && i.key in PERSONAL_ITEMS).map((i) => PERSONAL_ITEMS[i.key]!);
  const pr = p.preferences;
  const goals = [...(pr?.desiredRoles ?? []), ...(pr?.desiredAreas ?? [])];
  const conditions = [...(pr?.workModes ?? []).map((m) => WORK_MODE_LABELS[m]), ...(pr?.contractTypes ?? []).map((c) => CONTRACT_TYPE_LABELS[c])];
  return [
    { slug: "dados", detail: missing.length > 1 ? `Faltam ${missing.length} itens` : missing.length ? `Falta ${missing[0]}` : "Tudo preenchido", incomplete: missing.length > 0 },
    { slug: "nacionalidades", detail: listSome(p.nationalities.map((n) => nationalityName(n.countryCode))) },
    { slug: "formacao", detail: listSome(p.educations.map((e) => `${e.course ?? EDUCATION_LEVEL_LABELS[e.level]} · ${e.institution}`), 1) },
    { slug: "experiencias", detail: listSome(p.experiences.map((e) => `${e.title} · ${e.organization}`), 1) },
    { slug: "projetos", detail: listSome(p.projects.map((x) => x.name), 2) },
    { slug: "certificacoes", detail: listSome(p.certifications.map((c) => c.name), 2) },
    { slug: "competencias", detail: listSome(p.skills.map((s) => s.name)) },
    { slug: "idiomas", detail: listSome(p.languages.map((l) => `${languageName(l.language)} (${l.level === "NATIVE" ? "nativo" : l.level})`)) },
    { slug: "preferencias", detail: listSome(goals.length ? goals : conditions) },
    { slug: "instrucoes", detail: listSome(p.instructions.map((i) => i.title), 2) },
  ];
}
