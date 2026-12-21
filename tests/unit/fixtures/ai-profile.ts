import type { DigestRef } from "@/modules/ai/digest";
import type { ScoringPosting, ScoringProfile } from "@/modules/ai/analysis/scoring";
import type { AnalysisExtraction } from "@/modules/ai/analysis/extraction";
import type { FidelityItem, FidelityProfile } from "@/modules/ai/verifier";

/**
 * Perfil fictício para os testes da IA: estudante de computação com um estágio em front-end, uma
 * monitoria e um projeto pessoal. Python e Docker estão marcados como "em desenvolvimento".
 */

export const ITEMS: FidelityItem[] = [
  {
    id: "e1",
    kind: "experience",
    title: "Estagiário de Desenvolvimento",
    text: "Estagiário de Desenvolvimento\nEmpresa Alfa\nCriei telas em React e TypeScript\nReduzi o tempo de carregamento em 40%\nReact\nTypeScript\n2024",
  },
  { id: "e2", kind: "experience", title: "Monitor de Informática", text: "Monitor de Informática\nEscola Beta\nAjudei alunos com Excel e Python\n2023" },
  { id: "p1", kind: "project", title: "Farolete", text: "Farolete\nAplicativo em Node.js com PostgreSQL\nNode.js\nPostgreSQL\nDocker\n2025" },
  {
    id: "f1",
    kind: "education",
    title: "Bacharelado em Ciência da Computação",
    text: "Bacharelado em Ciência da Computação\nUniversidade Gama\n2023 2027",
    educationLevel: "GRADUACAO",
  },
];

export const SKILLS = [
  { id: "s1", name: "React", status: "PRACTICED" },
  { id: "s2", name: "TypeScript", status: "PROVEN" },
  { id: "s3", name: "Python", status: "LEARNING" },
  { id: "s4", name: "Comunicação", status: "PRACTICED" },
  { id: "s5", name: "Docker", status: "LEARNING" },
];

export const FIDELITY: FidelityProfile = {
  items: new Map(ITEMS.map((i) => [i.id, i])),
  text: ["Desenvolvedor front-end em formação", ...ITEMS.map((i) => i.text), ...SKILLS.map((s) => s.name)].join("\n"),
  skills: SKILLS.map((s) => ({ name: s.name, status: s.status })),
  languages: [
    { code: "en", level: "B1" },
    { code: "es", level: "A2" },
  ],
  nativeLanguage: "pt-BR",
  seniorityText: "Desenvolvedor front-end em formação\nEstagiário de Desenvolvimento\nMonitor de Informática",
  extraNumbers: ["1", "18", "1", "2", "2", "2"],
};

const ref = (alias: string, kind: DigestRef["kind"], id: string, label: string, code?: string): [string, DigestRef] => [
  alias,
  { alias, kind, id, label, ...(code ? { code } : {}) },
];

export const REFS = new Map<string, DigestRef>([
  ...SKILLS.map((s, i) => ref(`S${i + 1}`, "skill", s.id, s.name)),
  ref("E1", "experience", "e1", "Estagiário de Desenvolvimento — Empresa Alfa"),
  ref("E2", "experience", "e2", "Monitor de Informática — Escola Beta"),
  ref("P1", "project", "p1", "Farolete"),
  ref("F1", "education", "f1", "Bacharelado em Ciência da Computação — Universidade Gama"),
  ref("L1", "language", "l1", "Inglês", "en"),
  ref("L2", "language", "l2", "Espanhol", "es"),
]);

export function scoringProfile(over: Partial<ScoringProfile> = {}): ScoringProfile {
  return {
    refs: REFS,
    skills: SKILLS,
    experienceMonths: 18,
    educations: [{ id: "f1", level: "GRADUACAO", status: "IN_PROGRESS" }],
    languages: { pt: "NATIVE", en: "B1", es: "A2" },
    preferences: {
      workModes: ["REMOTE", "HYBRID"],
      contractTypes: ["INTERNSHIP", "CLT"],
      salaryMin: null,
      salaryCurrency: null,
      salaryPeriod: null,
      openToRelocation: false,
      relocationCountries: [],
    },
    residence: "BR",
    fidelity: FIDELITY,
    ...over,
  };
}

export function posting(over: Partial<ScoringPosting> = {}): ScoringPosting {
  return {
    workMode: "REMOTE",
    contractType: "INTERNSHIP",
    category: "INTERNSHIP",
    seniority: "INTERN",
    countryCodes: ["BR"],
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    language: "pt",
    requiredLanguages: [],
    eligibilityStatus: "ELIGIBLE",
    eligibilitySummary: null,
    text: "Estágio em desenvolvimento front-end com React e TypeScript. Desejável: Kubernetes e 2 anos de inglês. Inglês intermediário.",
    ...over,
  };
}

export type Requirement = AnalysisExtraction["requirements"][number];

export function requirement(over: Partial<Requirement>): Requirement {
  return { text: "", kind: "skill", importance: "required", terms: [], evidence: [], assessment: "met", note: "", ...over };
}

export function extraction(requirements: Requirement[], over: Partial<AnalysisExtraction> = {}): AnalysisExtraction {
  return {
    summary: "Estágio em front-end.",
    role: "Estagiário de front-end",
    seniority: "intern",
    minYearsExperience: 0,
    education: { level: "none", area: "", required: false },
    languages: [],
    requirements,
    attention: [],
    ...over,
  };
}
