import { z } from "zod";
import "@/lib/forms"; // aplica locale pt-BR do Zod
import { parseDateInput, parseMonthInput } from "@/lib/dates";
import { isCountryCode } from "@/lib/countries";
import { LANGUAGE_CODES, TRANSLATION_LANGS } from "@/lib/languages";
import type { CollectionKind } from "./fields";
import { LABEL_MAX, labelFromName } from "./naming";

const REQUIRED = "Preencha este campo";
const text = (max: number) => z.string({ error: REQUIRED }).trim().max(max, `Máximo de ${max} caracteres`);
const required = (max = 200) => text(max).min(1, REQUIRED);
const optional = (max = 200) =>
  text(max)
    .nullable()
    .optional()
    .transform((v) => (v && v.length ? v : null));

const url = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    const withProto = /^https?:\/\//i.test(v) ? v : `https://${v}`;
    try {
      const u = new URL(withProto);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
      return u.toString();
    } catch {
      ctx.addIssue({ code: "custom", message: "URL inválida" });
      return z.NEVER;
    }
  });

const month = (requiredField = false) =>
  z
    .string()
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (!v) {
        if (requiredField) ctx.addIssue({ code: "custom", message: "Informe mês e ano" });
        return null;
      }
      const d = parseMonthInput(v);
      if (!d) {
        ctx.addIssue({ code: "custom", message: "Data inválida" });
        return z.NEVER;
      }
      return d;
    });

const date = () =>
  z
    .string()
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const d = parseDateInput(v);
      if (!d) {
        ctx.addIssue({ code: "custom", message: "Data inválida" });
        return z.NEVER;
      }
      return d;
    });

/** Data de nascimento: no passado e plausível. A idade nunca é digitada — é sempre calculada. */
const birthDate = () =>
  date().superRefine((d, ctx) => {
    if (!d) return;
    const now = new Date();
    if (d > now) ctx.addIssue({ code: "custom", message: "A data de nascimento não pode estar no futuro" });
    else if (d.getUTCFullYear() < now.getUTCFullYear() - 110) ctx.addIssue({ code: "custom", message: "Data de nascimento inválida" });
  });

const country = (requiredField = false) =>
  z
    .string()
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (!v) {
        if (requiredField) ctx.addIssue({ code: "custom", message: "Selecione o país" });
        return null;
      }
      if (!isCountryCode(v)) {
        ctx.addIssue({ code: "custom", message: "País inválido" });
        return z.NEVER;
      }
      return v.toUpperCase();
    });

const lines = z.array(z.string().max(500, "Cada linha pode ter até 500 caracteres")).max(25, "Máximo de 25 linhas");
const list = z.array(z.string().trim().min(1).max(60, "Cada item pode ter até 60 caracteres")).max(30, "Máximo de 30 itens");
const ids = z.array(z.string().max(40)).max(80);
const enumOf = <T extends string>(values: readonly [T, ...T[]]) => z.enum(values, { error: "Selecione uma opção" });
const optionalEnum = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .enum(values)
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const notBefore = (endKey: string, startKey: string, message: string) =>
  (v: Record<string, unknown>, ctx: z.RefinementCtx) => {
    const s = v[startKey] as Date | null;
    const e = v[endKey] as Date | null;
    if (s && e && e < s) ctx.addIssue({ code: "custom", path: [endKey], message });
  };

/** Traduções: { en: { title: "...", highlights: ["..."] } } */
export function translationsSchema(allowed: string[]) {
  const value = z.union([z.string().trim().max(4000), z.array(z.string().trim().max(500)).max(25)]);
  return z
    .record(z.string(), z.record(z.string(), value))
    .nullable()
    .optional()
    .transform((obj) => {
      if (!obj) return null;
      const out: Record<string, Record<string, string | string[]>> = {};
      for (const [lang, fields] of Object.entries(obj)) {
        if (!(TRANSLATION_LANGS as readonly string[]).includes(lang)) continue;
        const clean: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(fields)) {
          if (!allowed.includes(k)) continue;
          if (Array.isArray(v) ? v.filter(Boolean).length : v.length) clean[k] = Array.isArray(v) ? v.filter(Boolean) : v;
        }
        if (Object.keys(clean).length) out[lang] = clean;
      }
      return Object.keys(out).length ? out : null;
    });
}

export const collectionSchemas = {
  education: z
    .object({
      level: enumOf(["FUNDAMENTAL", "MEDIO", "TECNICO", "TECNOLOGO", "GRADUACAO", "POS_GRADUACAO", "MESTRADO", "DOUTORADO", "CURSO_LIVRE", "OUTRO"]),
      status: enumOf(["IN_PROGRESS", "COMPLETED", "INTERRUPTED", "PLANNED"]),
      institution: required(160),
      degree: optional(80),
      course: optional(160),
      currentPeriod: optional(60),
      startDate: month(),
      endDate: month(),
      shift: optionalEnum(["MORNING", "AFTERNOON", "EVENING", "FULL_DAY", "FLEXIBLE"]),
      city: optional(100),
      state: optional(60),
      countryCode: country(),
      description: optional(3000),
      highlights: lines,
      translations: translationsSchema(["degree", "course", "description", "highlights"]),
    })
    .superRefine(notBefore("endDate", "startDate", "A conclusão deve ser posterior ao início")),

  experience: z
    .object({
      type: enumOf(["EMPLOYMENT", "INTERNSHIP", "APPRENTICESHIP", "FREELANCE", "VOLUNTEER", "EXTRACURRICULAR", "EXTENSION", "RESEARCH", "OTHER"]),
      workMode: optionalEnum(["ONSITE", "HYBRID", "REMOTE"]),
      title: required(150),
      organization: required(150),
      projectName: optional(150),
      client: optional(150),
      location: optional(120),
      startDate: month(true),
      endDate: month(),
      isCurrent: z.boolean(),
      description: optional(4000),
      highlights: lines,
      technologies: list,
      url,
      repositoryUrl: url,
      skillIds: ids,
      translations: translationsSchema(["title", "description", "highlights"]),
    })
    .superRefine(notBefore("endDate", "startDate", "O término deve ser posterior ao início"))
    .superRefine((v, ctx) => {
      if (!v.isCurrent && !v.endDate)
        ctx.addIssue({ code: "custom", path: ["endDate"], message: "Informe o término ou marque como atual" });
    })
    .transform((v) => (v.isCurrent ? { ...v, endDate: null } : v)),

  skill: z
    .object({
      name: required(80),
      category: enumOf(["TECHNICAL", "TOOL", "TECHNOLOGY", "SOFT", "DOMAIN", "OTHER"]),
      group: optional(60),
      status: enumOf(["PROVEN", "PRACTICED", "LEARNING"]),
      level: optionalEnum(["BASIC", "INTERMEDIATE", "ADVANCED", "EXPERT"]),
      evidence: optional(1000),
    })
    .superRefine((v, ctx) => {
      if (v.status === "PROVEN" && !v.evidence)
        ctx.addIssue({ code: "custom", path: ["evidence"], message: "Descreva a evidência que comprova esta competência" });
      if (v.status === "LEARNING" && (v.level === "ADVANCED" || v.level === "EXPERT"))
        ctx.addIssue({ code: "custom", path: ["level"], message: "Competências em desenvolvimento não podem ter nível avançado" });
    }),

  language: z.object({
    language: z.string({ error: "Selecione o idioma" }).refine((v) => LANGUAGE_CODES.includes(v), "Selecione o idioma"),
    level: enumOf(["A1", "A2", "B1", "B2", "C1", "C2", "NATIVE"]),
    certificate: optional(160),
    notes: optional(300),
  }),

  project: z
    .object({
      name: required(150),
      kind: enumOf(["PERSONAL", "ACADEMIC", "PROFESSIONAL", "OPEN_SOURCE", "VOLUNTEER", "COMPETITION"]),
      role: optional(120),
      url,
      repositoryUrl: url,
      startDate: month(),
      endDate: month(),
      isOngoing: z.boolean(),
      isLive: z.boolean(),
      description: optional(4000),
      highlights: lines,
      technologies: list,
      skillIds: ids,
      translations: translationsSchema(["role", "description", "highlights"]),
    })
    .superRefine(notBefore("endDate", "startDate", "O término deve ser posterior ao início"))
    .transform((v) => (v.isOngoing ? { ...v, endDate: null } : v)),

  certification: z
    .object({
      kind: enumOf(["CERTIFICATION", "COURSE", "AWARD", "COMPETITION"]),
      name: required(160),
      issuer: optional(160),
      workloadHours: z
        .number({ error: "Número inválido" })
        .int("Use um número inteiro")
        .min(1)
        .max(10000)
        .nullable()
        .optional()
        .transform((v) => v ?? null),
      issueDate: month(),
      expiryDate: month(),
      credentialId: optional(120),
      credentialUrl: url,
      description: optional(2000),
      skillIds: ids,
      translations: translationsSchema(["name", "description"]),
    })
    .superRefine(notBefore("expiryDate", "issueDate", "A validade deve ser posterior à emissão")),

  nationality: z.object({
    countryCode: country(true),
    recognizedAt: date(),
    isPrimary: z.boolean(),
    hasPassport: z.boolean(),
    hasIdCard: z.boolean(),
    notes: optional(300),
  }),

  workAuthorization: z
    .object({
      countryCode: country(true),
      basis: enumOf(["PERMANENT_RESIDENCE", "TEMPORARY_RESIDENCE", "WORK_VISA", "STUDENT_VISA", "WORKING_HOLIDAY", "OTHER"]),
      validFrom: date(),
      validUntil: date(),
      restrictions: optional(200),
      notes: optional(300),
    })
    .superRefine(notBefore("validUntil", "validFrom", "A validade final deve ser posterior à inicial")),

  instruction: z.object({
    title: required(120),
    scope: enumOf(["ALL", "RESUME", "COVER_LETTER", "APPLICATION_ANSWERS", "SEARCH"]),
    content: required(4000),
    isActive: z.boolean(),
  }),
} satisfies Record<CollectionKind, z.ZodType>;

// ───── Formulários de registro único ─────

export const createProfileSchema = z
  .object({
    label: optional(LABEL_MAX),
    relation: enumOf(["SELF", "FAMILY", "OTHER"]),
    fullName: required(160),
    birthDate: birthDate(),
    countryOfResidence: country(),
    state: optional(60),
    city: optional(100),
    nationalities: z.array(z.string()).max(5).transform((arr) => [...new Set(arr.filter(isCountryCode).map((c) => c.toUpperCase()))]),
  })
  // O formulário não pergunta o nome do perfil: ele nasce com o nome da pessoa e pode ser trocado depois.
  .transform((v) => ({ ...v, label: v.label ?? labelFromName(v.fullName) }));

export const personalSchema = z.object({
  fullName: required(160),
  preferredName: optional(80),
  birthDate: birthDate(),
  countryOfResidence: country(),
  state: optional(60),
  city: optional(100),
  contactEmail: z
    .string()
    .trim()
    .max(254)
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      if (!z.email().safeParse(v).success) {
        ctx.addIssue({ code: "custom", message: "E-mail inválido" });
        return z.NEVER;
      }
      return v.toLowerCase();
    }),
  phone: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      if (!/^[+()\d\s.-]{8,40}$/.test(v)) {
        ctx.addIssue({ code: "custom", message: "Telefone inválido" });
        return z.NEVER;
      }
      return v;
    }),
  address: optional(300),
  linkedinUrl: url,
  githubUrl: url,
  portfolioUrl: url,
  websiteUrl: url,
  headline: optional(160),
  summary: optional(2500),
  translations: translationsSchema(["headline", "summary"]),
});

export const guardianSchema = z.object({
  guardianName: required(160),
  guardianContact: optional(200),
  consent: z.literal(true, { error: "Confirme a autorização do responsável" }),
});

export const preferencesSchema = z
  .object({
    desiredRoles: z.array(z.string().trim().max(100)).max(20),
    desiredAreas: z.array(z.string().trim().max(100)).max(20),
    workModes: z.array(z.enum(["ONSITE", "HYBRID", "REMOTE"])),
    contractTypes: z.array(
      z.enum(["CLT", "PJ", "INTERNSHIP", "APPRENTICESHIP", "TEMPORARY", "FREELANCE", "VOLUNTEER", "TRAINEE", "FIXED_TERM", "PERMANENT"]),
    ),
    openToRelocation: z.boolean(),
    relocationCountries: z.array(z.string()).transform((a) => a.filter(isCountryCode)),
    availableFrom: date(),
    weeklyHoursMax: z.number().int().min(1).max(60).nullable(),
    availableShifts: z.array(z.enum(["MORNING", "AFTERNOON", "EVENING", "FULL_DAY", "FLEXIBLE"])),
    salaryMin: z.number().int().min(0).max(100_000_000).nullable(),
    salaryMax: z.number().int().min(0).max(100_000_000).nullable(),
    salaryCurrency: z.enum(["BRL", "EUR", "USD", "GBP", "CHF"]).nullable(),
    salaryPeriod: z.enum(["HOUR", "MONTH", "YEAR"]).nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.salaryMin !== null && v.salaryMax !== null && v.salaryMax < v.salaryMin)
      ctx.addIssue({ code: "custom", path: ["salaryMax"], message: "O máximo deve ser maior que o mínimo" });
  });

export const profileSettingsSchema = z.object({
  label: required(LABEL_MAX),
  relation: enumOf(["SELF", "FAMILY", "OTHER"]),
  accentColor: z.enum(["cyan", "violet", "amber", "emerald", "rose", "sky"]),
  primaryLanguage: z.enum(["pt-BR", "en", "es", "it", "fr", "de"]),
});
