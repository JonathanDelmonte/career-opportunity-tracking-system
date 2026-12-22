/**
 * Do que foi lido do arquivo ao que aparece na revisão: itens do perfil já conferidos pelas mesmas
 * regras que valem na hora de gravar. Assim a tela diz o que falta antes, e não depois.
 */
import { fieldErrorsFrom, type FieldErrors } from "@/lib/forms";
import { collectionSchemas } from "@/modules/profiles/schemas";
import { fold } from "./dates";
import { isKnownCertification, isKnownEducation, isKnownExperience, isKnownProject, isKnownSkill, type KnownItems } from "./known";
import type { ParsedResume } from "./parse";

export const PERSONAL_IMPORT_FIELDS = [
  "fullName",
  "contactEmail",
  "phone",
  "linkedinUrl",
  "githubUrl",
  "websiteUrl",
  "city",
  "state",
  "headline",
  "summary",
] as const;
export type PersonalImportField = (typeof PERSONAL_IMPORT_FIELDS)[number];

export const IMPORT_KINDS = ["skill", "language", "education", "experience", "project", "certification"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export type ItemData = Record<string, unknown>;

export interface ImportItem {
  key: string;
  kind: ImportKind;
  data: ItemData;
  /** Como estava no arquivo. */
  source?: string;
  /** Já existe um igual no perfil. */
  duplicate: boolean;
  /** O que o Farol deduziu em vez de ler, para a pessoa conferir. */
  notes: string[];
  /** O que falta ou não serve, pelas regras do perfil. */
  errors?: FieldErrors;
}

export interface ImportPersonal {
  field: PersonalImportField;
  value: string;
  /** O que está no perfil hoje. */
  current: string;
}

/** Campos que o arquivo não traz, para o item passar pelas regras do perfil. */
const DEFAULTS: Record<ImportKind, ItemData> = {
  skill: { level: null, evidence: null, group: null },
  language: { certificate: null, notes: null },
  education: {
    degree: null, currentPeriod: null, shift: null, city: null, state: null, countryCode: null, description: null, highlights: [], translations: null,
  },
  experience: {
    workMode: null, projectName: null, client: null, location: null, description: null, highlights: [], technologies: [], url: null,
    repositoryUrl: null, skillIds: [], translations: null, isCurrent: false,
  },
  project: {
    role: null, url: null, repositoryUrl: null, isLive: false, technologies: [], description: null, highlights: [], skillIds: [], translations: null,
    isOngoing: false,
  },
  certification: { workloadHours: null, credentialId: null, credentialUrl: null, description: null, skillIds: [], translations: null },
};

/** O item como o perfil espera: todos os campos presentes e os vazios em branco. */
export function completeItem(kind: ImportKind, data: ItemData): ItemData {
  const filled = Object.entries(data).map(([k, v]) => [k, typeof v === "string" && v.trim() === "" ? null : v]);
  return { ...DEFAULTS[kind], ...Object.fromEntries(filled) };
}

export function itemErrors(kind: ImportKind, data: ItemData): FieldErrors | undefined {
  const parsed = collectionSchemas[kind].safeParse(completeItem(kind, data));
  return parsed.success ? undefined : fieldErrorsFrom(parsed.error);
}

const MONTH_NOTE = "Confira os meses: no arquivo só aparece o ano.";

/** Os itens lidos, com os que o perfil já tem marcados como repetidos. */
export function reviewItems(parsed: ParsedResume, known: KnownItems): ImportItem[] {
  const out: ImportItem[] = [];
  const add = (kind: ImportKind, i: number, data: ItemData, rest: { duplicate: boolean; source?: string; notes?: (string | false)[] }) =>
    out.push({
      key: `${kind}-${i}`,
      kind,
      data,
      source: rest.source,
      duplicate: rest.duplicate,
      notes: (rest.notes ?? []).filter((n): n is string => Boolean(n)),
      errors: itemErrors(kind, data),
    });

  parsed.experiences.forEach((draft, i) => {
    const { approximateDates, doubts = [], source, ...data } = draft;
    add("experience", i, data, { source, duplicate: isKnownExperience(draft, known.experiences), notes: [approximateDates && MONTH_NOTE, ...doubts] });
  });
  parsed.education.forEach((draft, i) => {
    const { approximateDates, guessedLevel, guessedStatus, doubts = [], source, ...data } = draft;
    add("education", i, data, {
      source,
      duplicate: isKnownEducation(draft, known.educations),
      notes: [
        guessedLevel && "Confira o nível: ele não está escrito no arquivo.",
        guessedStatus && "Confira se já terminou: o arquivo não diz.",
        approximateDates && MONTH_NOTE,
        ...doubts,
      ],
    });
  });
  parsed.projects.forEach(({ approximateDates, doubts = [], source, ...data }, i) =>
    add("project", i, data, { source, duplicate: isKnownProject(data, known.projects), notes: [approximateDates && MONTH_NOTE, ...doubts] }),
  );
  parsed.certifications.forEach(({ approximateDates, doubts = [], source, ...data }, i) =>
    add("certification", i, data, {
      source,
      duplicate: isKnownCertification(data, known.certifications),
      notes: [approximateDates && "Confira o mês: no arquivo só aparece o ano.", ...doubts],
    }),
  );
  parsed.skills.forEach((data, i) => add("skill", i, { ...data }, { duplicate: isKnownSkill(data, known.skills) }));
  parsed.languages.forEach(({ levelSource, source, ...data }, i) =>
    add("language", i, data, {
      source,
      duplicate: known.languages.some((l) => l.language === data.language),
      notes: [levelSource === "estimated" && `Confira o nível: no arquivo está “${source}”.`],
    }),
  );
  return out;
}

/** "Marina S. Lima" não acrescenta nada a "Marina Souza Lima". */
function isShorterName(read: string, current: string): boolean {
  const [short, full] = [read, current].map((name) => fold(name).split(/\s+/)) as [string[], string[]];
  return short.every((w) => full.some((f) => f === w || (/^[a-z]\.?$/.test(w) && f.startsWith(w[0]!))));
}

/** Comparação que ignora o que não muda a informação: "https://", pontuação do telefone, maiúsculas. */
function sameValue(field: PersonalImportField, a: string, b: string): boolean {
  if (field === "fullName") return isShorterName(a, b);
  const norm = (v: string) =>
    field === "phone"
      ? v.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "")
      : fold(v)
          .replace(/^(?:https?:\/\/)?(?:www\.)?/, "")
          .replace(/\/$/, "")
          .replace(/\s+/g, " ")
          .trim();
  return norm(a) === norm(b);
}

/** Dados pessoais lidos que acrescentam ou mudam algo no perfil. */
export function reviewPersonal(parsed: ParsedResume, current: Partial<Record<PersonalImportField, string | null>>): ImportPersonal[] {
  return PERSONAL_IMPORT_FIELDS.map((field) => ({ field, value: parsed.personal[field], current: current[field] ?? "" })).filter(
    (p) => p.value && !sameValue(p.field, p.value, p.current),
  );
}
