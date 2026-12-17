import { z } from "zod";

// Configuração de apresentação de um currículo. O conteúdo vem sempre do perfil (fonte única de
// verdade); o currículo guarda apenas escolhas de exibição — ordem, visibilidade e textos próprios.

export const RESUME_SECTIONS = [
  "summary",
  "experience",
  "education",
  "projects",
  "skills",
  "languages",
  "certifications",
  "awards",
  "activities",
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
  activities: "Atividades extracurriculares",
  volunteering: "Voluntariado",
};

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

export const resumeConfigSchema = z.object({
  sections: z.array(sectionEntry).max(RESUME_SECTIONS.length * 2),
  hiddenItems: z.array(z.string().max(40)).max(500),
  itemOrder: z.record(z.string(), z.array(z.string().max(40)).max(200)),
  headline: z.string().trim().max(160).nullable(),
  summary: z.string().trim().max(2500).nullable(),
  contact: z.record(z.string(), z.boolean()),
  skills: z.object({
    includeLearning: z.boolean(),
    groupBy: z.enum(["category", "status", "none"]),
    showLevels: z.boolean(),
  }),
});

export type ResumeConfig = {
  sections: { key: ResumeSection; visible: boolean }[];
  hiddenItems: string[];
  itemOrder: Partial<Record<ResumeSection, string[]>>;
  headline: string | null;
  summary: string | null;
  contact: Record<ContactField, boolean>;
  skills: { includeLearning: boolean; groupBy: "category" | "status" | "none"; showLevels: boolean };
};

export function defaultResumeConfig(): ResumeConfig {
  return {
    sections: RESUME_SECTIONS.map((key) => ({ key, visible: true })),
    hiddenItems: [],
    itemOrder: {},
    headline: null,
    summary: null,
    contact: { ...DEFAULT_CONTACT },
    skills: { includeLearning: true, groupBy: "category", showLevels: false },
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

  return {
    sections,
    hiddenItems: [...new Set(strArray(r.hiddenItems, 500))],
    itemOrder,
    headline: text(r.headline, 160),
    summary: text(r.summary, 2500),
    contact,
    skills: {
      includeLearning: typeof sk.includeLearning === "boolean" ? sk.includeLearning : base.skills.includeLearning,
      groupBy: sk.groupBy === "status" || sk.groupBy === "none" || sk.groupBy === "category" ? sk.groupBy : base.skills.groupBy,
      showLevels: typeof sk.showLevels === "boolean" ? sk.showLevels : base.skills.showLevels,
    },
  };
}
