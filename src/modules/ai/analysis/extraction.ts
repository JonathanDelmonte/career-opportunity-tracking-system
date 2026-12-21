import { z } from "zod";

/**
 * O que a IA devolve na análise de uma vaga: só a leitura do anúncio e, para cada requisito, os
 * códigos dos itens do perfil que servem de evidência. A nota não vem da IA: o código calcula.
 */

export const REQUIREMENT_KINDS = ["skill", "experience", "education", "language", "certification", "other"] as const;
export const ASSESSMENTS = ["met", "partial", "learning", "missing"] as const;
export const SENIORITIES = ["intern", "apprentice", "trainee", "junior", "mid", "senior", "lead", "unspecified"] as const;
export const EDUCATION_LEVELS = ["none", "high_school", "technical", "technologist", "bachelor", "postgraduate", "master", "doctorate"] as const;
export const LANGUAGE_DEMANDS = ["basic", "intermediate", "advanced", "fluent", "native"] as const;

export const AnalysisExtraction = z.object({
  summary: z.string().describe("Resumo da vaga em 1 ou 2 frases, em português, sem avaliar a pessoa."),
  role: z.string().describe("Cargo normalizado, curto."),
  seniority: z.enum(SENIORITIES),
  minYearsExperience: z.number().int().describe("Anos mínimos de experiência pedidos; 0 se o anúncio não disser."),
  education: z.object({
    level: z.enum(EDUCATION_LEVELS),
    area: z.string().describe("Área de formação pedida; vazio se não houver."),
    required: z.boolean(),
  }),
  languages: z
    .array(
      z.object({
        code: z.string().describe("Código ISO 639-1 do idioma (en, de, es...)."),
        level: z.enum(LANGUAGE_DEMANDS),
        required: z.boolean(),
      }),
    )
    .describe("Idiomas que o anúncio pede ou valoriza."),
  requirements: z
    .array(
      z.object({
        text: z.string().describe("Requisito como está no anúncio, resumido (até 120 caracteres)."),
        kind: z.enum(REQUIREMENT_KINDS),
        importance: z.enum(["required", "preferred"]),
        terms: z.array(z.string()).describe("Tecnologias, ferramentas ou certificações citadas no requisito."),
        evidence: z.array(z.string()).describe("Códigos do perfil que comprovam o requisito, como S3 ou E1. Vazio se não houver."),
        assessment: z.enum(ASSESSMENTS),
        note: z.string().describe("Explicação curta em português (até 160 caracteres)."),
      }),
    )
    .describe("Até 15 requisitos, os mais importantes primeiro."),
  attention: z.array(z.string()).describe("Pontos de atenção do anúncio (viagens, plantões, exigências incomuns), em português; vazio se não houver."),
});

export type AnalysisExtraction = z.infer<typeof AnalysisExtraction>;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];
export type Assessment = (typeof ASSESSMENTS)[number];
export type Seniority = (typeof SENIORITIES)[number];
export type EducationDemand = (typeof EDUCATION_LEVELS)[number];
export type LanguageDemandLevel = (typeof LANGUAGE_DEMANDS)[number];

export const ANALYSIS_INSTRUCTIONS = [
  "Leia o anúncio e compare com o perfil.",
  "- Liste até 15 requisitos (obrigatórios e desejáveis), cada um com os códigos do perfil que o comprovam em evidence (ex.: S2, E1, P3). Use somente códigos que existem no perfil.",
  "- assessment: met = o perfil comprova; partial = comprova em parte (menos tempo, nível menor, tecnologia parecida); learning = a pessoa está estudando o assunto (competência em desenvolvimento); missing = o perfil não tem.",
  "- Nunca marque met sem evidência. Competência em desenvolvimento é no máximo learning.",
  "- Idiomas e formação: informe também nos campos languages e education; nesses requisitos use kind language ou education.",
  "- minYearsExperience: só o número que o anúncio pedir; 0 se não pedir.",
  "- Não avalie dados pessoais e não use cidadania como prova de idioma.",
].join("\n");
