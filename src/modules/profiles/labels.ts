// Rótulos em português para enums (seguro para uso no cliente).

export const RELATION_LABELS = { SELF: "Meu perfil", FAMILY: "Familiar", OTHER: "Outra pessoa" } as const;

export const EDUCATION_LEVEL_LABELS = {
  FUNDAMENTAL: "Ensino fundamental",
  MEDIO: "Ensino médio",
  TECNICO: "Curso técnico",
  TECNOLOGO: "Tecnólogo",
  GRADUACAO: "Graduação",
  POS_GRADUACAO: "Pós-graduação / especialização",
  MESTRADO: "Mestrado",
  DOUTORADO: "Doutorado",
  CURSO_LIVRE: "Curso livre",
  OUTRO: "Outro",
} as const;

export const EDUCATION_STATUS_LABELS = {
  IN_PROGRESS: "Em andamento",
  COMPLETED: "Concluído",
  INTERRUPTED: "Trancado / interrompido",
  PLANNED: "Planejado",
} as const;

export const SHIFT_LABELS = {
  MORNING: "Manhã",
  AFTERNOON: "Tarde",
  EVENING: "Noite",
  FULL_DAY: "Integral",
  FLEXIBLE: "Flexível / EAD",
} as const;

export const EXPERIENCE_TYPE_LABELS = {
  EMPLOYMENT: "Emprego",
  INTERNSHIP: "Estágio",
  APPRENTICESHIP: "Jovem Aprendiz",
  FREELANCE: "Freelance / autônomo",
  VOLUNTEER: "Voluntariado",
  EXTRACURRICULAR: "Atividade (hackathon, evento, programa)",
  EXTENSION: "Projeto de extensão universitária",
  RESEARCH: "Pesquisa / iniciação científica",
  OTHER: "Outro",
} as const;

export const WORK_MODE_LABELS = { ONSITE: "Presencial", HYBRID: "Híbrido", REMOTE: "Remoto" } as const;
export const WORK_MODES = Object.keys(WORK_MODE_LABELS) as ["ONSITE", "HYBRID", "REMOTE"];

export const SKILL_CATEGORY_LABELS = {
  TECHNICAL: "Conhecimento técnico",
  TECHNOLOGY: "Tecnologia / linguagem",
  TOOL: "Ferramenta",
  SOFT: "Competência comportamental",
  DOMAIN: "Conhecimento de área",
  OTHER: "Outro",
} as const;

export const SKILL_STATUS_LABELS = { PROVEN: "Comprovada", PRACTICED: "Praticada", LEARNING: "Em desenvolvimento" } as const;

export const SKILL_STATUS_HELP = {
  PROVEN: "Tenho como provar: certificado, projeto publicado ou experiência profissional.",
  PRACTICED: "Já usei em projetos ou atividades reais, sem comprovação formal.",
  LEARNING: "Ainda estou estudando. Nunca aparece como domínio nos currículos.",
} as const;

export const SKILL_LEVEL_LABELS = { BASIC: "Básico", INTERMEDIATE: "Intermediário", ADVANCED: "Avançado", EXPERT: "Especialista" } as const;

export const LANGUAGE_LEVEL_LABELS = {
  A1: "A1 — Iniciante",
  A2: "A2 — Básico",
  B1: "B1 — Intermediário",
  B2: "B2 — Intermediário superior",
  C1: "C1 — Avançado",
  C2: "C2 — Proficiente",
  NATIVE: "Nativo",
} as const;

/** O que a pessoa consegue fazer em cada nível do Quadro Europeu (CEFR), em linguagem comum. */
export const LANGUAGE_LEVEL_HELP = {
  A1: "Entende e usa frases bem simples do dia a dia.",
  A2: "Conversa sobre assuntos conhecidos, com frases curtas.",
  B1: "Se vira em viagens e fala de trabalho e interesses.",
  B2: "Conversa com fluidez e participa de reuniões.",
  C1: "Usa o idioma com facilidade no trabalho e nos estudos.",
  C2: "Entende e escreve praticamente tudo, com precisão.",
  NATIVE: "Língua materna ou domínio equivalente.",
} as const;

export const PROJECT_KIND_LABELS = {
  PERSONAL: "Pessoal",
  ACADEMIC: "Acadêmico",
  PROFESSIONAL: "Profissional",
  OPEN_SOURCE: "Código aberto",
  VOLUNTEER: "Voluntário",
  COMPETITION: "Competição / hackathon",
} as const;

export const CERTIFICATION_KIND_LABELS = {
  CERTIFICATION: "Certificação",
  COURSE: "Curso complementar",
  AWARD: "Prêmio / reconhecimento",
  COMPETITION: "Competição / olimpíada",
} as const;

export const INSTRUCTION_SCOPE_LABELS = {
  ALL: "Todas as candidaturas",
  RESUME: "Currículos",
  COVER_LETTER: "Cartas de apresentação",
  APPLICATION_ANSWERS: "Respostas em formulários",
  SEARCH: "Pesquisa de oportunidades",
} as const;

export const WORK_AUTH_BASIS_LABELS = {
  PERMANENT_RESIDENCE: "Residência permanente",
  TEMPORARY_RESIDENCE: "Residência temporária",
  WORK_VISA: "Visto de trabalho",
  STUDENT_VISA: "Visto de estudante",
  WORKING_HOLIDAY: "Férias e trabalho (working holiday)",
  OTHER: "Outra autorização",
} as const;

export const CONTRACT_TYPE_LABELS = {
  CLT: "CLT",
  PJ: "PJ",
  INTERNSHIP: "Estágio",
  APPRENTICESHIP: "Jovem Aprendiz",
  TRAINEE: "Trainee",
  TEMPORARY: "Temporário",
  FREELANCE: "Freelance",
  VOLUNTEER: "Voluntariado",
  FIXED_TERM: "Prazo determinado (exterior)",
  PERMANENT: "Efetivo / permanente (exterior)",
} as const;

export const CONTRACT_TYPES = Object.keys(CONTRACT_TYPE_LABELS) as [keyof typeof CONTRACT_TYPE_LABELS, ...(keyof typeof CONTRACT_TYPE_LABELS)[]];

export const SALARY_PERIOD_LABELS = { HOUR: "por hora", MONTH: "por mês", YEAR: "por ano" } as const;

/** "Bacharelado em Design", "Design" ou, sem curso, o grau ou o nível. */
export function educationTitle(e: { course?: string | null; degree?: string | null; level: string }): string {
  return e.course ? (e.degree ? `${e.degree} em ${e.course}` : e.course) : e.degree || e.level;
}

export function options<T extends Record<string, string>>(labels: T) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}
