import type { ProfileAggregate } from "@/modules/profiles/aggregate";
import {
  CERTIFICATION_KIND_LABELS,
  CONTRACT_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  EDUCATION_STATUS_LABELS,
  EXPERIENCE_TYPE_LABELS,
  PROJECT_KIND_LABELS,
  SALARY_PERIOD_LABELS,
  SKILL_LEVEL_LABELS,
  SKILL_STATUS_LABELS,
  WORK_MODE_LABELS,
  educationTitle,
} from "@/modules/profiles/labels";
import { languageName } from "@/lib/languages";
import { makeRedactor, type PersonIdentifiers, type Redactor } from "./privacy";
import type { FidelityItem, FidelityProfile } from "./verifier";

/**
 * Resumo profissional do perfil que vai para a IA (minimização: nada de nome, contato, endereço,
 * data de nascimento, cidade, documentos ou nacionalidades). Cada item recebe um código curto
 * ([S1], [E2], [P1]...) para a IA citar como evidência; o código é traduzido de volta para o id
 * real só no servidor. Os mesmos dados montam a referência do verificador de fidelidade.
 */

export type RefKind = "skill" | "experience" | "project" | "education" | "certification" | "language";

export interface DigestRef {
  alias: string;
  kind: RefKind;
  id: string;
  label: string;
  /** Idiomas: código ISO 639-1. */
  code?: string;
}

export interface DigestOptions {
  /** "full": descrições e destaques completos (currículo, carta); "short": resumidos (análise). */
  details: "short" | "full";
  /** Inclui as preferências de trabalho (respostas, termos de busca). */
  preferences: boolean;
  /** Escopos das instruções permanentes incluídas. */
  instructionScopes: string[];
  /** Limite de caracteres por descrição (controle de tamanho do pedido). */
  maxText?: number;
}

export interface ProfileDigest {
  text: string;
  refs: Map<string, DigestRef>;
  aliasOf: Map<string, string>;
  isMinor: boolean;
  experienceMonths: number;
  fidelity: FidelityProfile;
  redact: Redactor;
  /** Nome para a assinatura da carta (posto pelo código, nunca enviado). */
  displayName: string | null;
}

const PROFESSIONAL_TYPES = new Set(["EMPLOYMENT", "INTERNSHIP", "APPRENTICESHIP", "FREELANCE"]);

function monthLabel(d: Date | null | undefined): string {
  if (!d) return "";
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

function period(start: Date | null | undefined, end: Date | null | undefined, current: boolean): string {
  const a = monthLabel(start);
  const b = current ? "atual" : monthLabel(end);
  return a || b ? `${a || "?"} – ${b || "?"}` : "";
}

/** Meses de experiência profissional (emprego, estágio, aprendizagem, freelance), sem contar sobreposições. */
export function professionalMonths(experiences: { type: string; startDate: Date; endDate: Date | null; isCurrent: boolean }[], now = new Date()): number {
  const ranges = experiences
    .filter((e) => PROFESSIONAL_TYPES.has(e.type))
    .map((e) => {
      const start = e.startDate.getUTCFullYear() * 12 + e.startDate.getUTCMonth();
      const endDate = e.isCurrent || !e.endDate ? now : e.endDate;
      const end = endDate.getUTCFullYear() * 12 + endDate.getUTCMonth() + 1;
      return [start, Math.max(start + 1, end)] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [s, e] of ranges) {
    if (s > curEnd) {
      if (curEnd > curStart) total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    } else curEnd = Math.max(curEnd, e);
  }
  if (curEnd > curStart) total += curEnd - curStart;
  return total;
}

export function durationLabel(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [y ? `${y} ${y === 1 ? "ano" : "anos"}` : "", m ? `${m} ${m === 1 ? "mês" : "meses"}` : ""].filter(Boolean);
  return parts.join(" e ") || "nenhuma";
}

function clip(text: string | null | undefined, max: number): string {
  if (!text) return "";
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function years(...dates: (Date | null | undefined)[]): string {
  return dates
    .filter((d): d is Date => Boolean(d))
    .map((d) => String(d.getUTCFullYear()))
    .join(" ");
}

/** O que identifica a pessoa do perfil, para tirar dos textos. */
export function identifiersOf({ personal: per }: Pick<ProfileAggregate, "personal">): PersonIdentifiers {
  return {
    fullName: per?.fullName,
    preferredName: per?.preferredName,
    guardianName: per?.guardianName,
    contactEmail: per?.contactEmail,
    phone: per?.phone,
    address: per?.address,
    guardianContact: per?.guardianContact,
    birthDate: per?.birthDate,
    urls: [per?.linkedinUrl, per?.githubUrl, per?.portfolioUrl, per?.websiteUrl],
  };
}

export function buildDigest(p: ProfileAggregate, opts: DigestOptions): ProfileDigest {
  const per = p.personal;
  const redact = makeRedactor(identifiersOf(p));
  const full = opts.details === "full";
  const max = opts.maxText ?? (full ? 600 : 220);
  const bulletMax = full ? 300 : 140;
  const bulletCount = full ? 8 : 3;
  const t = (s: string | null | undefined, limit = max) => redact(clip(s, limit));
  const refs = new Map<string, DigestRef>();
  const aliasOf = new Map<string, string>();
  const add = (prefix: string, kind: RefKind, id: string, label: string, n: number, code?: string) => {
    const alias = `${prefix}${n}`;
    refs.set(alias, { alias, kind, id, label, ...(code ? { code } : {}) });
    aliasOf.set(id, alias);
    return alias;
  };

  const lines: string[] = [];
  const months = professionalMonths(p.experiences);
  lines.push("PERFIL (somente dados profissionais; os códigos entre colchetes identificam cada item)");
  lines.push(
    `Idioma-base dos textos: ${p.primaryLanguage} · País de residência: ${per?.countryOfResidence ?? "não informado"} · Menor de idade: ${p.isMinor ? "sim" : "não"}`,
  );
  lines.push(`Experiência profissional somada (emprego, estágio, aprendizagem, freelance): ${durationLabel(months)}`);
  if (per?.headline) lines.push(`Título profissional: ${t(per.headline, 200)}`);
  if (per?.summary) lines.push(`Resumo: ${t(per.summary, full ? 1500 : 500)}`);

  // Competências
  const skillAlias = new Map<string, string>();
  if (p.skills.length) {
    lines.push("", "COMPETÊNCIAS");
    p.skills.forEach((s, i) => {
      const alias = add("S", "skill", s.id, s.name, i + 1);
      skillAlias.set(s.id, alias);
      const level = s.level && s.status !== "LEARNING" ? `, ${SKILL_LEVEL_LABELS[s.level].toLowerCase()}` : "";
      const group = s.group ? ` (grupo: ${redact(s.group)})` : "";
      const evidence = full && s.evidence ? ` · evidência: ${t(s.evidence, 160)}` : "";
      lines.push(`[${alias}] ${redact(s.name)} — ${SKILL_STATUS_LABELS[s.status].toLowerCase()}${level}${group}${evidence}`);
    });
  }

  const items = new Map<string, FidelityItem>();
  const profileParts: string[] = [per?.headline ?? "", per?.summary ?? ""];
  const linked = (skills: { id: string; name: string }[]) => skills.map((s) => skillAlias.get(s.id)).filter(Boolean).join(", ");

  // Experiências
  if (p.experiences.length) {
    lines.push("", "EXPERIÊNCIAS");
    p.experiences.forEach((e, i) => {
      const alias = add("E", "experience", e.id, `${e.title} — ${e.organization}`, i + 1);
      const head = `[${alias}] ${EXPERIENCE_TYPE_LABELS[e.type]} · ${t(e.title, 120)} — ${t(e.organization, 120)} · ${period(e.startDate, e.endDate, e.isCurrent)}`;
      lines.push(head);
      const extra = [e.projectName ? `Projeto: ${t(e.projectName, 120)}` : "", e.client ? `Cliente: ${t(e.client, 120)}` : ""].filter(Boolean).join(" · ");
      if (extra) lines.push(`  ${extra}`);
      if (e.description) lines.push(`  Descrição: ${t(e.description)}`);
      for (const h of e.highlights.slice(0, bulletCount)) lines.push(`  - ${t(h, bulletMax)}`);
      if (e.technologies.length) lines.push(`  Tecnologias: ${redact(e.technologies.join(", "))}`);
      if (e.skills.length) lines.push(`  Competências ligadas: ${linked(e.skills)}`);
      const text = [e.title, e.organization, e.projectName, e.client, e.description, ...e.highlights, ...e.technologies, ...e.skills.map((s) => s.name), years(e.startDate, e.endDate)]
        .filter(Boolean)
        .join("\n");
      items.set(e.id, { id: e.id, kind: "experience", title: e.title, text });
      profileParts.push(text);
    });
  }

  // Projetos
  if (p.projects.length) {
    lines.push("", "PROJETOS");
    p.projects.forEach((x, i) => {
      const alias = add("P", "project", x.id, x.name, i + 1);
      const when = period(x.startDate, x.endDate, x.isOngoing);
      lines.push(`[${alias}] ${t(x.name, 120)} (${PROJECT_KIND_LABELS[x.kind].toLowerCase()}${x.isLive ? ", publicado e em uso" : ""})${x.role ? ` · papel: ${t(x.role, 120)}` : ""}${when ? ` · ${when}` : ""}`);
      if (x.description) lines.push(`  Descrição: ${t(x.description)}`);
      for (const h of x.highlights.slice(0, bulletCount)) lines.push(`  - ${t(h, bulletMax)}`);
      if (x.technologies.length) lines.push(`  Tecnologias: ${redact(x.technologies.join(", "))}`);
      if (x.skills.length) lines.push(`  Competências ligadas: ${linked(x.skills)}`);
      const text = [x.name, x.role, x.description, ...x.highlights, ...x.technologies, ...x.skills.map((s) => s.name), years(x.startDate, x.endDate)].filter(Boolean).join("\n");
      items.set(x.id, { id: x.id, kind: "project", title: x.name, text });
      profileParts.push(text);
    });
  }

  // Formação
  if (p.educations.length) {
    lines.push("", "FORMAÇÃO");
    p.educations.forEach((e, i) => {
      const title = educationTitle({ ...e, level: EDUCATION_LEVEL_LABELS[e.level] });
      const alias = add("F", "education", e.id, `${title} — ${e.institution}`, i + 1);
      const status = EDUCATION_STATUS_LABELS[e.status].toLowerCase();
      const when = e.status === "IN_PROGRESS" ? (e.endDate ? `previsão de conclusão ${monthLabel(e.endDate)}` : "") : e.endDate ? `conclusão ${monthLabel(e.endDate)}` : "";
      lines.push(`[${alias}] ${EDUCATION_LEVEL_LABELS[e.level]} · ${t(title, 160)} — ${t(e.institution, 120)} · ${status}${when ? `, ${when}` : ""}`);
      if (full && e.description) lines.push(`  Descrição: ${t(e.description, 400)}`);
      if (full) for (const h of e.highlights.slice(0, 4)) lines.push(`  - ${t(h, 200)}`);
      const text = [title, e.degree, e.course, e.institution, e.description, ...e.highlights, years(e.startDate, e.endDate)].filter(Boolean).join("\n");
      items.set(e.id, { id: e.id, kind: "education", title, text, educationLevel: e.level });
      profileParts.push(text);
    });
  }

  // Certificações
  if (p.certifications.length) {
    lines.push("", "CERTIFICAÇÕES, CURSOS E PRÊMIOS");
    p.certifications.forEach((c, i) => {
      const alias = add("C", "certification", c.id, c.name, i + 1);
      const bits = [CERTIFICATION_KIND_LABELS[c.kind].toLowerCase(), c.issuer ? t(c.issuer, 100) : "", c.issueDate ? String(c.issueDate.getUTCFullYear()) : "", c.workloadHours ? `${c.workloadHours} h` : ""].filter(Boolean);
      lines.push(`[${alias}] ${t(c.name, 160)} (${bits.join(" · ")})`);
      if (full && c.description) lines.push(`  Descrição: ${t(c.description, 300)}`);
      const text = [c.name, c.issuer, c.description, ...c.skills.map((s) => s.name), years(c.issueDate), c.workloadHours ? String(c.workloadHours) : ""].filter(Boolean).join("\n");
      items.set(c.id, { id: c.id, kind: "certification", title: c.name, text });
      profileParts.push(text);
    });
  }

  // Idiomas
  if (p.languages.length) {
    lines.push("", "IDIOMAS");
    p.languages.forEach((l, i) => {
      const alias = add("L", "language", l.id, languageName(l.language), i + 1, l.language.slice(0, 2).toLowerCase());
      lines.push(`[${alias}] ${languageName(l.language)} (${l.language}) — ${l.level === "NATIVE" ? "nativo" : l.level}${l.certificate ? ` · certificado: ${t(l.certificate, 80)}` : ""}`);
      profileParts.push(`${languageName(l.language)} ${languageName(l.language, "en")} ${l.certificate ?? ""}`);
    });
  }

  // Preferências
  const pref = p.preferences;
  if (opts.preferences && pref) {
    const parts = [
      pref.desiredRoles.length ? `Cargos desejados: ${redact(pref.desiredRoles.join(", "))}` : "",
      pref.desiredAreas.length ? `Áreas: ${redact(pref.desiredAreas.join(", "))}` : "",
      pref.workModes.length ? `Modalidades: ${pref.workModes.map((m) => WORK_MODE_LABELS[m].toLowerCase()).join(", ")}` : "",
      pref.contractTypes.length ? `Contratos: ${pref.contractTypes.map((c) => CONTRACT_TYPE_LABELS[c]).join(", ")}` : "",
      pref.openToRelocation ? `Aceita mudança${pref.relocationCountries.length ? ` para ${pref.relocationCountries.join(", ")}` : ""}` : "",
      pref.availableFrom ? `Disponível a partir de ${monthLabel(pref.availableFrom)}` : "",
      pref.weeklyHoursMax ? `Até ${pref.weeklyHoursMax} horas por semana` : "",
      pref.salaryMin || pref.salaryMax
        ? `Faixa salarial pretendida: ${[pref.salaryMin, pref.salaryMax].filter(Boolean).join(" a ")} ${pref.salaryCurrency ?? ""} ${pref.salaryPeriod ? SALARY_PERIOD_LABELS[pref.salaryPeriod] : ""}`.trim()
        : "",
    ].filter(Boolean);
    if (parts.length) lines.push("", "PREFERÊNCIAS DE TRABALHO", ...parts);
  }

  // Instruções permanentes
  const instructions = p.instructions.filter((i) => i.isActive && opts.instructionScopes.includes(i.scope));
  if (instructions.length) {
    lines.push("", "INSTRUÇÕES PERMANENTES DA PESSOA (seguir, desde que não contrariem as regras)");
    for (const i of instructions) lines.push(`- ${t(i.title, 120)}: ${t(i.content, 800)}`);
  }

  const counts = [p.projects.length, p.certifications.length, p.languages.length, p.experiences.length].map(String);
  const yearsExp = Math.floor(months / 12);
  const fidelity: FidelityProfile = {
    items,
    text: [...profileParts, ...p.skills.map((s) => s.name), ...p.skills.map((s) => s.group ?? "")].filter(Boolean).join("\n"),
    skills: p.skills.map((s) => ({ name: s.name, status: s.status })),
    languages: p.languages.map((l) => ({ code: l.language, level: l.level })),
    nativeLanguage: p.primaryLanguage,
    seniorityText: [per?.headline ?? "", per?.summary ?? "", ...p.experiences.map((e) => e.title), p.skills.some((s) => s.level === "EXPERT") ? "especialista" : ""].join("\n"),
    extraNumbers: [String(yearsExp), String(months), ...counts],
  };

  return {
    text: lines.join("\n"),
    refs,
    aliasOf,
    isMinor: p.isMinor,
    experienceMonths: months,
    fidelity,
    redact,
    displayName: per?.preferredName || per?.fullName || null,
  };
}
