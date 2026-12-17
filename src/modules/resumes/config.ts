import { z } from "zod";

// Configuração de apresentação de um currículo. O conteúdo vem sempre do perfil (fonte única de
// verdade); o currículo guarda apenas escolhas de exibição — ordem, visibilidade e textos próprios.

// Ordem padrão pensada para início de carreira em tecnologia: competências antes da experiência,
// atividades antes da formação (a mesma estrutura de um currículo técnico de uma página).
export const RESUME_SECTIONS = [
  "summary",
  "skills",
  "experience",
  "projects",
  "activities",
  "education",
  "certifications",
  "languages",
  "awards",
  "volunteering",
] as const;
export type ResumeSection = (typeof RESUME_SECTIONS)[number];

export const SECTION_LABELS_PT: Record<ResumeSection, string> = {
  summary: "Resumo",
  experience: "Experiência profissional",
  education: "Formação",
  projects: "Projetos",
  skills: "Competências",
  languages: "Idiomas",
  certifications: "Certificações e cursos",
  awards: "Prêmios e competições",
  activities: "Atividades e diferenciais",
  volunteering: "Voluntariado",
};

export const RESUME_TEMPLATES = ["PROFESSIONAL", "CLASSIC", "MODERN"] as const;
export type ResumeTemplateKey = (typeof RESUME_TEMPLATES)[number];
export const TEMPLATE_INFO: Record<ResumeTemplateKey, { label: string; description: string }> = {
  PROFESSIONAL: { label: "Profissional", description: "Nome em destaque, títulos com linha, links curtos à direita — uma página" },
  CLASSIC: { label: "Clássico", description: "Cabeçalho centralizado, URLs por extenso, máxima compatibilidade com ATS" },
  MODERN: { label: "Moderno", description: "Destaques em cor, mesma estrutura legível" },
};
export function asTemplate(v: unknown): ResumeTemplateKey {
  return (RESUME_TEMPLATES as readonly unknown[]).includes(v) ? (v as ResumeTemplateKey) : "PROFESSIONAL";
}

export const CONTACT_FIELDS = [
  "email",
  "phone",
  "location",
  "linkedin",
  "github",
  "portfolio",
  "website",
  "age",
  "birthDate",
  "nationality",
  "workAuthorization",
] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

export const CONTACT_LABELS: Record<ContactField, string> = {
  email: "E-mail",
  phone: "Telefone",
  location: "Cidade e país",
  linkedin: "LinkedIn",
  github: "GitHub",
  portfolio: "Portfólio",
  website: "Site pessoal",
  age: "Idade",
  birthDate: "Data de nascimento",
  nationality: "Nacionalidade",
  workAuthorization: "Autorização de trabalho (ex.: cidadania UE)",
};

/** Dados sensíveis ou desnecessários ficam desligados por padrão (minimização — LGPD art. 6º, III). */
const DEFAULT_CONTACT: Record<ContactField, boolean> = {
  email: true,
  phone: true,
  location: true,
  linkedin: true,
  github: true,
  portfolio: true,
  website: true,
  age: false,
  birthDate: false,
  nationality: false,
  workAuthorization: false,
};

const sectionEntry = z.object({ key: z.enum(RESUME_SECTIONS), visible: z.boolean() });

export const SKILL_GROUPINGS = ["group", "category", "status", "none"] as const;
export type SkillGrouping = (typeof SKILL_GROUPINGS)[number];
export const DATE_STYLES = ["month", "year"] as const;
export type DateStyle = (typeof DATE_STYLES)[number];
export const SECTION_TITLE_MAX = 80;

export const resumeConfigSchema = z.object({
  sections: z.array(sectionEntry).max(RESUME_SECTIONS.length * 2),
  hiddenItems: z.array(z.string().max(40)).max(500),
  itemOrder: z.record(z.string(), z.array(z.string().max(40)).max(200)),
  headline: z.string().trim().max(160).nullable(),
  summary: z.string().trim().max(2500).nullable(),
  contact: z.record(z.string(), z.boolean()),
  skills: z.object({
    includeLearning: z.boolean(),
    groupBy: z.enum(SKILL_GROUPINGS),
    showLevels: z.boolean(),
  }),
  titles: z.record(z.string(), z.string().max(SECTION_TITLE_MAX)),
  layout: z.object({ dateStyle: z.enum(DATE_STYLES), mergeLanguages: z.boolean() }),
});

export type ResumeConfig = {
  sections: { key: ResumeSection; visible: boolean }[];
  hiddenItems: string[];
  itemOrder: Partial<Record<ResumeSection, string[]>>;
  headline: string | null;
  summary: string | null;
  contact: Record<ContactField, boolean>;
  skills: { includeLearning: boolean; groupBy: SkillGrouping; showLevels: boolean };
  /** Títulos personalizados por seção (vazio = título padrão do idioma). */
  titles: Partial<Record<ResumeSection, string>>;
  layout: {
    /** "year" mostra só o ano nos períodos (2024 – presente). */
    dateStyle: DateStyle;
    /** Idiomas como uma linha dentro de "Certificações" (seção "Certificações & idiomas"). */
    mergeLanguages: boolean;
  };
};

export function defaultResumeConfig(): ResumeConfig {
  return {
    sections: RESUME_SECTIONS.map((key) => ({ key, visible: true })),
    hiddenItems: [],
    itemOrder: {},
    headline: null,
    summary: null,
    contact: { ...DEFAULT_CONTACT },
    skills: { includeLearning: true, groupBy: "group", showLevels: false },
    titles: {},
    layout: { dateStyle: "month", mergeLanguages: true },
  };
}

/**
 * Normaliza qualquer JSON armazenado para uma configuração completa e válida: preenche padrões,
 * remove seções desconhecidas/duplicadas e acrescenta seções novas ao final (compatibilidade futura).
 */
export function normalizeResumeConfig(raw: unknown): ResumeConfig {
  const base = defaultResumeConfig();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;

  const seen = new Set<ResumeSection>();
  const sections: ResumeConfig["sections"] = [];
  if (Array.isArray(r.sections)) {
    for (const s of r.sections) {
      const parsed = sectionEntry.safeParse(s);
      if (parsed.success && !seen.has(parsed.data.key)) {
        seen.add(parsed.data.key);
        sections.push(parsed.data);
      }
    }
  }
  for (const key of RESUME_SECTIONS) if (!seen.has(key)) sections.push({ key, visible: true });

  const strArray = (v: unknown, max: number) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length <= 40).slice(0, max) : [];

  const itemOrder: ResumeConfig["itemOrder"] = {};
  if (r.itemOrder && typeof r.itemOrder === "object") {
    for (const [k, v] of Object.entries(r.itemOrder as Record<string, unknown>)) {
      if ((RESUME_SECTIONS as readonly string[]).includes(k)) itemOrder[k as ResumeSection] = [...new Set(strArray(v, 200))];
    }
  }

  const contact = { ...base.contact };
  if (r.contact && typeof r.contact === "object") {
    for (const f of CONTACT_FIELDS) {
      const v = (r.contact as Record<string, unknown>)[f];
      if (typeof v === "boolean") contact[f] = v;
    }
  }

  const sk = (r.skills ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

  const titles: ResumeConfig["titles"] = {};
  if (r.titles && typeof r.titles === "object") {
    for (const [k, v] of Object.entries(r.titles as Record<string, unknown>)) {
      const t = text(v, SECTION_TITLE_MAX);
      if (t && (RESUME_SECTIONS as readonly string[]).includes(k)) titles[k as ResumeSection] = t;
    }
  }
  const lay = (r.layout ?? {}) as Record<string, unknown>;

  return {
    sections,
    hiddenItems: [...new Set(strArray(r.hiddenItems, 500))],
    itemOrder,
    headline: text(r.headline, 160),
    summary: text(r.summary, 2500),
    contact,
    skills: {
      includeLearning: typeof sk.includeLearning === "boolean" ? sk.includeLearning : base.skills.includeLearning,
      groupBy: (SKILL_GROUPINGS as readonly unknown[]).includes(sk.groupBy) ? (sk.groupBy as SkillGrouping) : base.skills.groupBy,
      showLevels: typeof sk.showLevels === "boolean" ? sk.showLevels : base.skills.showLevels,
    },
    titles,
    layout: {
      dateStyle: (DATE_STYLES as readonly unknown[]).includes(lay.dateStyle) ? (lay.dateStyle as DateStyle) : base.layout.dateStyle,
      mergeLanguages: typeof lay.mergeLanguages === "boolean" ? lay.mergeLanguages : base.layout.mergeLanguages,
    },
  };
}
