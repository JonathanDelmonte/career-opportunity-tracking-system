/**
 * Reconhece, no que foi lido, o que o perfil já tem. Vale mesmo que a pessoa tenha corrigido ou
 * completado o item depois: importar uma versão nova do currículo não pode trazer tudo em dobro.
 */
import { toMonthInput } from "@/lib/dates";
import type { ProfileAggregate } from "@/modules/profiles/aggregate";
import { fold } from "./dates";
import type { CertificationDraft, EducationDraft, ExperienceDraft } from "./parse";

/** Meses em "AAAA-MM", ou vazio. */
export interface KnownItems {
  experiences: readonly { title: string; organization: string; start: string; end: string }[];
  educations: readonly { institution: string; course: string | null; level: string; start: string; end: string }[];
  projects: readonly { name: string }[];
  certifications: readonly { name: string; issuer: string | null }[];
  skills: readonly { name: string }[];
  languages: readonly { language: string }[];
}

/** O que o perfil tem hoje, pronto para comparar. */
export function knownItems(profile: Pick<ProfileAggregate, keyof KnownItems>): KnownItems {
  const months = <T extends { startDate: Date | null; endDate: Date | null }>(item: T) => ({
    ...item,
    start: toMonthInput(item.startDate),
    end: toMonthInput(item.endDate),
  });
  return { ...profile, experiences: profile.experiences.map(months), educations: profile.educations.map(months) };
}

const norm = (s: string | null) =>
  fold(s ?? "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const same = (read: string, saved: string | null) => norm(read) !== "" && norm(read) === norm(saved);
/** O que falta no arquivo não conta contra, e nem a instituição que falta no perfil. */
const agrees = (read: string, saved: string | null) => norm(read) === "" || same(read, saved);

interface Period {
  startDate: string;
  endDate: string;
  approximateDates: boolean;
}

/** Só com o ano no arquivo, o mês é palpite, e a pessoa pode ter corrigido. */
const sameMonth = (read: string, saved: string, yearOnly: boolean) => (yearOnly ? read.slice(0, 4) === saved.slice(0, 4) : read === saved);
const samePeriod = (d: Period, saved: { start: string; end: string }) =>
  Boolean(d.startDate || d.endDate) && sameMonth(d.startDate, saved.start, d.approximateDates) && sameMonth(d.endDate, saved.end, d.approximateDates);

export const isKnownExperience = (d: Pick<ExperienceDraft, "title" | "organization"> & Period, saved: KnownItems["experiences"]): boolean =>
  saved.some(
    (e) =>
      (same(d.title, e.title) && agrees(d.organization, e.organization) && (!d.startDate || sameMonth(d.startDate, e.start, d.approximateDates))) ||
      (same(d.organization, e.organization) && samePeriod(d, e)),
  );

export const isKnownEducation = (d: Pick<EducationDraft, "institution" | "course" | "level"> & Period, saved: KnownItems["educations"]): boolean =>
  saved.some((e) =>
    norm(d.institution) || norm(d.course)
      ? agrees(d.institution, e.institution) && (agrees(d.course, e.course) || samePeriod(d, e))
      : d.level === e.level,
  );

export const isKnownCertification = (d: Pick<CertificationDraft, "name" | "issuer">, saved: KnownItems["certifications"]): boolean =>
  saved.some((c) => same(d.name, c.name) && (!c.issuer || agrees(d.issuer, c.issuer)));

export const isKnownProject = (d: { name: string }, saved: KnownItems["projects"]): boolean => saved.some((p) => same(d.name, p.name));

/** "Next.js" e "NextJS" são a mesma competência; "C", "C++" e "C#", não. */
const skillName = (s: string) => fold(s).replace(/[\s._/-]+/g, "");
export const isKnownSkill = (d: { name: string }, saved: KnownItems["skills"]): boolean => saved.some((s) => skillName(d.name) === skillName(s.name));
