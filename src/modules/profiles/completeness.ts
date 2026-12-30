import type { ProfileAggregate } from "./aggregate";

export interface CompletenessItem {
  key: string;
  /** Seção do perfil onde se resolve (parte final do endereço). */
  section: string;
  /** O que fazer, em forma de ação. */
  label: string;
  /** Por que vale a pena. */
  why: string;
  done: boolean;
  weight: number;
  /** Sem isto, partes do Farol ficam paradas neste perfil: vem antes de tudo. */
  urgent?: boolean;
  href: string;
}

const SKILLS_GOAL = 5;

/** Quanto do perfil está pronto para gerar currículos, e o que falta. */
export function profileCompleteness(p: ProfileAggregate): { score: number; items: CompletenessItem[] } {
  const per = p.personal;
  const items: Omit<CompletenessItem, "href">[] = [
    {
      key: "birthDate",
      section: "dados",
      label: "Informar a data de nascimento",
      why: "A idade define as regras de estágio e contratação.",
      done: Boolean(per?.birthDate),
      weight: 8,
    },
    {
      key: "location",
      section: "dados",
      label: "Informar cidade e país",
      why: "Aparece no topo do currículo.",
      done: Boolean(per?.city && per?.countryOfResidence),
      weight: 5,
    },
    { key: "contact", section: "dados", label: "Adicionar um e-mail de contato", why: "É por ele que a empresa responde.", done: Boolean(per?.contactEmail), weight: 8 },
    { key: "phone", section: "dados", label: "Adicionar um telefone", why: "Muitos recrutadores preferem ligar ou chamar no WhatsApp.", done: Boolean(per?.phone), weight: 4 },
    {
      key: "links",
      section: "dados",
      label: "Adicionar LinkedIn, GitHub ou portfólio",
      why: "Mostra mais do que cabe no currículo.",
      done: Boolean(per?.linkedinUrl || per?.githubUrl || per?.portfolioUrl || per?.websiteUrl),
      weight: 5,
    },
    { key: "headline", section: "dados", label: "Escrever um título profissional", why: "É a linha logo abaixo do nome no currículo.", done: Boolean(per?.headline), weight: 5 },
    {
      key: "summary",
      section: "dados",
      label: "Escrever o resumo profissional",
      why: "Abre o currículo. Três a cinco frases bastam.",
      done: Boolean(per?.summary && per.summary.length >= 80),
      weight: 8,
    },
    { key: "nationality", section: "nacionalidades", label: "Informar a nacionalidade", why: "Mostra onde dá para trabalhar sem visto.", done: p.nationalities.length > 0, weight: 5 },
    { key: "education", section: "formacao", label: "Adicionar a formação", why: "Base do currículo e das regras de estágio.", done: p.educations.length > 0, weight: 10 },
    {
      key: "experience",
      section: "experiencias",
      label: "Adicionar uma experiência ou projeto",
      why: "É o que mais conta no currículo. Vale voluntariado, extensão e hackathon.",
      done: p.experiences.length + p.projects.length > 0,
      weight: 12,
    },
    {
      key: "skills",
      section: "competencias",
      label: p.skills.length ? `Adicionar mais competências (${p.skills.length} de ${SKILLS_GOAL})` : "Adicionar competências",
      why: "Com cinco ou mais, o currículo já mostra o que você sabe fazer.",
      done: p.skills.length >= SKILLS_GOAL,
      weight: 10,
    },
    { key: "languages", section: "idiomas", label: "Adicionar os idiomas", why: "Pesam em vagas no exterior e em empresas globais.", done: p.languages.length > 0, weight: 6 },
    {
      key: "preferences",
      section: "preferencias",
      label: "Contar o que você procura",
      why: "Cargos, áreas e o jeito de trabalhar que interessa.",
      done: Boolean(p.preferences && (p.preferences.desiredAreas.length || p.preferences.desiredRoles.length)),
      weight: 6,
    },
    { key: "instructions", section: "instrucoes", label: "Deixar uma instrução para a IA", why: "O que ela deve considerar quando escrever por você.", done: p.instructions.length > 0, weight: 4 },
  ];
  if (p.isMinor) {
    items.push({
      key: "guardian",
      section: "dados#responsavel",
      label: "Registrar a autorização do responsável",
      why: "Sem ela, a IA, as buscas automáticas, os avisos e os envios deste perfil ficam parados.",
      done: Boolean(per?.guardianName && per?.guardianConsentAt),
      weight: 6,
      urgent: true,
    });
  }
  const total = items.reduce((s, i) => s + i.weight, 0);
  const got = items.filter((i) => i.done).reduce((s, i) => s + i.weight, 0);
  return { score: Math.round((got / total) * 100), items: items.map((i) => ({ ...i, href: `/perfis/${p.id}/${i.section}` })) };
}

/** Pendências: primeiro o que deixa algo parado; depois, da mais importante para a menos importante. */
export function nextSteps(items: CompletenessItem[]): CompletenessItem[] {
  return items.filter((i) => !i.done).sort((a, b) => Number(b.urgent ?? false) - Number(a.urgent ?? false) || b.weight - a.weight);
}
