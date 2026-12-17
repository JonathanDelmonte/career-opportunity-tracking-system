import type { ProfileAggregate } from "./aggregate";

export interface CompletenessItem {
  key: string;
  label: string;
  done: boolean;
  weight: number;
  href: string;
}

/** Prontidão do perfil para gerar currículos e avaliar compatibilidade (pesos somam 100). */
export function profileCompleteness(p: ProfileAggregate): { score: number; items: CompletenessItem[] } {
  const base = `/perfis/${p.id}`;
  const per = p.personal;
  const items: CompletenessItem[] = [
    { key: "birthDate", label: "Data de nascimento", done: Boolean(per?.birthDate), weight: 8, href: `${base}/dados` },
    { key: "location", label: "Cidade e país de residência", done: Boolean(per?.city && per?.countryOfResidence), weight: 5, href: `${base}/dados` },
    { key: "contact", label: "E-mail de contato", done: Boolean(per?.contactEmail), weight: 8, href: `${base}/dados` },
    { key: "phone", label: "Telefone", done: Boolean(per?.phone), weight: 4, href: `${base}/dados` },
    {
      key: "links",
      label: "LinkedIn, GitHub ou portfólio",
      done: Boolean(per?.linkedinUrl || per?.githubUrl || per?.portfolioUrl || per?.websiteUrl),
      weight: 5,
      href: `${base}/dados`,
    },
    { key: "headline", label: "Título profissional", done: Boolean(per?.headline), weight: 5, href: `${base}/dados` },
    { key: "summary", label: "Resumo profissional", done: Boolean(per?.summary && per.summary.length >= 80), weight: 8, href: `${base}/dados` },
    { key: "nationality", label: "Nacionalidade", done: p.nationalities.length > 0, weight: 5, href: `${base}/nacionalidades` },
    { key: "education", label: "Formação acadêmica", done: p.educations.length > 0, weight: 10, href: `${base}/formacao` },
    {
      key: "experience",
      label: "Experiências ou projetos",
      done: p.experiences.length + p.projects.length > 0,
      weight: 12,
      href: `${base}/experiencias`,
    },
    { key: "skills", label: "Ao menos 5 competências", done: p.skills.length >= 5, weight: 10, href: `${base}/competencias` },
    { key: "languages", label: "Idiomas", done: p.languages.length > 0, weight: 6, href: `${base}/idiomas` },
    {
      key: "preferences",
      label: "Preferências de oportunidades",
      done: Boolean(p.preferences && (p.preferences.desiredAreas.length || p.preferences.desiredRoles.length)),
      weight: 6,
      href: `${base}/preferencias`,
    },
    { key: "instructions", label: "Instruções permanentes", done: p.instructions.length > 0, weight: 4, href: `${base}/instrucoes` },
  ];
  if (p.isMinor) {
    items.push({
      key: "guardian",
      label: "Responsável legal e autorização",
      done: Boolean(per?.guardianName && per?.guardianConsentAt),
      weight: 6,
      href: `${base}/dados#responsavel`,
    });
  }
  const total = items.reduce((s, i) => s + i.weight, 0);
  const got = items.filter((i) => i.done).reduce((s, i) => s + i.weight, 0);
  return { score: Math.round((got / total) * 100), items };
}
