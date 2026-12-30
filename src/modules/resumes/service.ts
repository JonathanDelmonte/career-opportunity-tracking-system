import { z } from "zod";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { RESUME_LOCALE_VALUES } from "@/lib/languages";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { NotFoundError, assertProfileOwner } from "@/modules/profiles/access";
import { loadProfileAggregate, type ProfileAggregate } from "@/modules/profiles/aggregate";
import type { ResumeFormat } from "./export-url";
import { freeTitle, RESUME_TITLE_MAX } from "./naming";
import { RESUME_TEMPLATES, asTemplate, defaultResumeConfig, normalizeResumeConfig, type ResumeConfig, type ResumeTemplateKey } from "./config";
import { buildResumeModel, type ResumeModel, type ResumeSource } from "./model";
import { Prisma, type ResumeVersion } from "@/generated/prisma/client";

export const MAX_RESUMES_PER_PROFILE = 30;
export const MAX_VERSIONS_PER_RESUME = 100;

export class ResumeRuleError extends Error {}

/** Apenas o necessário para montar currículos (minimização: sem endereço, responsável etc.). */
export function toResumeSource(p: ProfileAggregate): ResumeSource {
  const per = p.personal;
  return {
    primaryLanguage: p.primaryLanguage,
    personal: per
      ? {
          fullName: per.fullName,
          birthDate: per.birthDate,
          countryOfResidence: per.countryOfResidence,
          state: per.state,
          city: per.city,
          contactEmail: per.contactEmail,
          phone: per.phone,
          linkedinUrl: per.linkedinUrl,
          githubUrl: per.githubUrl,
          portfolioUrl: per.portfolioUrl,
          websiteUrl: per.websiteUrl,
          headline: per.headline,
          summary: per.summary,
          translations: per.translations,
        }
      : null,
    nationalities: p.nationalities.map((n) => ({ countryCode: n.countryCode, isPrimary: n.isPrimary })),
    workAuthorizations: p.workAuthorizations.map((w) => ({ countryCode: w.countryCode, validUntil: w.validUntil })),
    educations: p.educations.map((e) => ({
      id: e.id,
      institution: e.institution,
      level: e.level,
      degree: e.degree,
      course: e.course,
      status: e.status,
      currentPeriod: e.currentPeriod,
      startDate: e.startDate,
      endDate: e.endDate,
      city: e.city,
      state: e.state,
      countryCode: e.countryCode,
      description: e.description,
      highlights: e.highlights,
      translations: e.translations,
    })),
    experiences: p.experiences.map((e) => ({
      id: e.id,
      type: e.type,
      title: e.title,
      organization: e.organization,
      projectName: e.projectName,
      client: e.client,
      location: e.location,
      startDate: e.startDate,
      endDate: e.endDate,
      isCurrent: e.isCurrent,
      description: e.description,
      highlights: e.highlights,
      technologies: e.technologies,
      url: e.url,
      repositoryUrl: e.repositoryUrl,
      translations: e.translations,
    })),
    skills: p.skills.map((s) => ({ id: s.id, name: s.name, category: s.category, group: s.group, status: s.status, level: s.level })),
    languages: p.languages.map((l) => ({ id: l.id, language: l.language, level: l.level, certificate: l.certificate })),
    projects: p.projects.map((x) => ({
      id: x.id,
      name: x.name,
      role: x.role,
      url: x.url,
      repositoryUrl: x.repositoryUrl,
      startDate: x.startDate,
      endDate: x.endDate,
      isOngoing: x.isOngoing,
      isLive: x.isLive,
      description: x.description,
      highlights: x.highlights,
      technologies: x.technologies,
      translations: x.translations,
    })),
    certifications: p.certifications.map((c) => ({
      id: c.id,
      kind: c.kind,
      name: c.name,
      issuer: c.issuer,
      issueDate: c.issueDate,
      workloadHours: c.workloadHours,
      credentialUrl: c.credentialUrl,
      description: c.description,
      translations: c.translations,
    })),
  };
}

export async function getResumeForUser(userId: string, resumeId: string) {
  const resume = await prisma.resume.findFirst({
    where: { id: resumeId, profile: { userId } },
    include: { profile: { select: { id: true, label: true, userId: true, primaryLanguage: true } } },
  });
  if (!resume) throw new NotFoundError("Currículo não encontrado");
  return resume;
}

/** Currículos por perfil: os da pessoa, com o que a miniatura precisa, e os que a IA gerou para vagas (um por candidatura). */
export async function listResumesForUser(userId: string) {
  const [profiles, tailored] = await Promise.all([
    prisma.profile.findMany({
      where: { userId },
      orderBy: [{ relation: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        label: true,
        accentColor: true,
        primaryLanguage: true,
        personal: { select: { fullName: true } },
        resumes: {
          where: { kind: { not: "TAILORED" } },
          orderBy: [{ kind: "asc" }, { updatedAt: "desc" }],
          select: { id: true, title: true, kind: true, language: true, template: true, targetArea: true, config: true, updatedAt: true },
        },
      },
    }),
    prisma.resume.findMany({
      where: { kind: "TAILORED", profile: { userId } },
      orderBy: { updatedAt: "desc" },
      select: { id: true, profileId: true, title: true, language: true, updatedAt: true, matchId: true },
    }),
  ]);
  return profiles.map((p) => ({ ...p, tailored: tailored.filter((r) => r.profileId === p.id) }));
}

/** Modelo atual de um currículo (dados vivos do perfil + configuração salva). */
export async function currentModel(userId: string, resumeId: string) {
  const resume = await getResumeForUser(userId, resumeId);
  const profile = await loadProfileAggregate(userId, resume.profileId);
  const model = buildResumeModel(toResumeSource(profile), resume.config, resume.language);
  return { resume, profile, model };
}

export const resumeMetaSchema = z.object({
  title: z.string().trim().min(1, "Dê um nome ao currículo").max(RESUME_TITLE_MAX),
  language: z.enum(RESUME_LOCALE_VALUES),
  template: z.enum(RESUME_TEMPLATES),
  targetArea: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .transform((v) => (v ? v : null)),
});

/** Nomes já usados no perfil, se ainda couber mais um currículo. */
async function titlesWithRoom(profileId: string): Promise<string[]> {
  const resumes = await prisma.resume.findMany({ where: { profileId }, select: { title: true } });
  if (resumes.length >= MAX_RESUMES_PER_PROFILE) throw new ResumeRuleError(`O limite é de ${MAX_RESUMES_PER_PROFILE} currículos por perfil. Exclua algum para criar outro.`);
  return resumes.map((r) => r.title);
}

export async function createResume(
  userId: string,
  input: z.output<typeof resumeMetaSchema> & { profileId: string; baseResumeId: string | null },
  meta: RequestMeta,
) {
  await assertProfileOwner(userId, input.profileId);
  const taken = await titlesWithRoom(input.profileId);
  const base = input.baseResumeId ? await prisma.resume.findFirst({ where: { id: input.baseResumeId, profileId: input.profileId } }) : null;
  const resume = await prisma.resume.create({
    data: {
      profileId: input.profileId,
      title: freeTitle(input.title, taken),
      kind: "VARIANT",
      language: input.language,
      template: input.template,
      targetArea: input.targetArea,
      config: base ? normalizeResumeConfig(base.config) : defaultResumeConfig(),
      baseResumeId: base?.id ?? null,
    },
  });
  await audit({ action: "resume.create", userId, profileId: input.profileId, entityType: "resume", entityId: resume.id, ...meta });
  return resume;
}

export async function updateResume(
  userId: string,
  resumeId: string,
  input: z.output<typeof resumeMetaSchema> & { config: unknown },
  meta: RequestMeta,
) {
  const resume = await getResumeForUser(userId, resumeId);
  const config = normalizeResumeConfig(input.config);
  await prisma.resume.update({
    where: { id: resume.id },
    data: { title: input.title, language: input.language, template: input.template, targetArea: input.targetArea, config },
  });
  await audit({ action: "resume.update", userId, profileId: resume.profileId, entityType: "resume", entityId: resume.id, ...meta });
}

export async function duplicateResume(userId: string, resumeId: string, meta: RequestMeta) {
  const src = await getResumeForUser(userId, resumeId);
  const taken = await titlesWithRoom(src.profileId);
  const copy = await prisma.resume.create({
    data: {
      profileId: src.profileId,
      title: freeTitle(`${src.title.slice(0, RESUME_TITLE_MAX - 8)} (cópia)`, taken),
      kind: "VARIANT",
      language: src.language,
      template: src.template,
      targetArea: src.targetArea,
      config: normalizeResumeConfig(src.config),
      baseResumeId: src.id,
    },
  });
  await audit({ action: "resume.duplicate", userId, profileId: src.profileId, entityType: "resume", entityId: copy.id, metadata: { from: src.id }, ...meta });
  return copy;
}

export async function deleteResume(userId: string, resumeId: string, meta: RequestMeta) {
  const resume = await getResumeForUser(userId, resumeId);
  if (resume.kind === "MASTER") throw new ResumeRuleError("O currículo principal não pode ser excluído: ele é a base dos outros.");
  await prisma.resume.delete({ where: { id: resume.id } });
  await audit({ action: "resume.delete", userId, profileId: resume.profileId, entityType: "resume", entityId: resume.id, ...meta });
  return resume;
}

export interface VersionContent {
  model: ResumeModel;
  config: ResumeConfig;
  title: string;
  language: string;
  template: ResumeTemplateKey;
}

interface Snapshot extends Pick<Awaited<ReturnType<typeof currentModel>>, "model" | "resume"> {
  version: ResumeVersion;
  created: boolean;
  kept: boolean;
}

/**
 * Registra uma versão imutável do currículo. Se o conteúdo for idêntico ao da última, ela é
 * reaproveitada (evita duplicatas a cada exportação); `kept` diz se o pedido deixou algum registro.
 */
export async function snapshotResume(
  userId: string,
  resumeId: string,
  opts: { label?: string | null; origin: "MANUAL_SNAPSHOT" | "EXPORT" | "AI_TAILORED" },
  meta: RequestMeta,
): Promise<Snapshot> {
  const { resume, model } = await currentModel(userId, resumeId);
  const content: VersionContent = {
    model,
    config: normalizeResumeConfig(resume.config),
    title: resume.title,
    language: resume.language,
    template: resume.template,
  };
  const contentHash = sha256Hex(JSON.stringify({ model, template: resume.template }));
  const last = await prisma.resumeVersion.findFirst({ where: { resumeId }, orderBy: { number: "desc" } });
  if (last && last.contentHash === contentHash) {
    const same = { version: last, created: false, kept: false, model, resume };
    if (opts.origin === "EXPORT") return same;
    // Guardar o que acabou de ser baixado dá nome àquele registro, que deixa de ser automático.
    if (last.origin === "EXPORT" || (opts.label && !last.label)) {
      const version = await prisma.resumeVersion.update({ where: { id: last.id }, data: { label: opts.label ?? null, origin: "MANUAL_SNAPSHOT" } });
      return { ...same, version, kept: true };
    }
    if (!opts.label || opts.label === last.label) return same;
    // Mesmo conteúdo com outro nome: é outro envio, e a pessoa quer os dois registrados.
  }
  const total = await prisma.resumeVersion.count({ where: { resumeId } });
  if (total >= MAX_VERSIONS_PER_RESUME) {
    const oldest = await prisma.resumeVersion.findFirst({ where: { resumeId, origin: "EXPORT" }, orderBy: { number: "asc" } });
    if (oldest) await prisma.resumeVersion.deleteMany({ where: { id: oldest.id } });
    else throw new ResumeRuleError(`Limite de ${MAX_VERSIONS_PER_RESUME} versões atingido. Exclua versões antigas.`);
  }
  let version: ResumeVersion;
  try {
    version = await prisma.resumeVersion.create({
      data: {
        resumeId,
        number: (last?.number ?? 0) + 1,
        label: opts.label ?? null,
        origin: opts.origin,
        content: content as unknown as Prisma.InputJsonValue,
        contentHash,
      },
    });
  } catch (err) {
    // Dois downloads ao mesmo tempo: o outro pegou este número primeiro, e agora dá para ver o que ele registrou.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return snapshotResume(userId, resumeId, opts, meta);
    throw err;
  }
  await audit({
    action: "resume.snapshot",
    userId,
    profileId: resume.profileId,
    entityType: "resumeVersion",
    entityId: version.id,
    metadata: { number: version.number, origin: opts.origin },
    ...meta,
  });
  return { version, created: true, kept: true, model, resume };
}

export async function getVersion(userId: string, resumeId: string, versionId: string) {
  const resume = await getResumeForUser(userId, resumeId);
  const version = await prisma.resumeVersion.findFirst({ where: { id: versionId, resumeId: resume.id } });
  if (!version) throw new NotFoundError("Versão não encontrada");
  return { resume, version, content: version.content as unknown as VersionContent };
}

const markDownloaded = (versionId: string) => prisma.resumeVersion.updateMany({ where: { id: versionId }, data: { downloadedAt: new Date() } });

/** O currículo como está agora, prestes a ser baixado: vira uma versão ou, se nada mudou, é a última. */
export async function snapshotForDownload(userId: string, resumeId: string, format: ResumeFormat, meta: RequestMeta): Promise<Snapshot> {
  const snapshot = await snapshotResume(userId, resumeId, { origin: "EXPORT", label: format === "pdf" ? "PDF baixado" : "Word baixado" }, meta);
  await markDownloaded(snapshot.version.id);
  return snapshot;
}

/** Uma versão guardada, prestes a ser baixada como era. */
export async function versionForDownload(userId: string, resumeId: string, versionId: string) {
  const found = await getVersion(userId, resumeId, versionId);
  await markDownloaded(found.version.id);
  return found;
}

export async function restoreVersion(userId: string, resumeId: string, versionId: string, meta: RequestMeta) {
  const { resume, version, content } = await getVersion(userId, resumeId, versionId);
  await prisma.resume.update({
    where: { id: resume.id },
    data: {
      config: normalizeResumeConfig(content.config),
      language: (RESUME_LOCALE_VALUES as string[]).includes(content.language) ? content.language : resume.language,
      template: asTemplate(content.template),
    },
  });
  await audit({
    action: "resume.update",
    userId,
    profileId: resume.profileId,
    entityType: "resume",
    entityId: resume.id,
    metadata: { restoredVersion: version.number },
    ...meta,
  });
}

export async function deleteVersion(userId: string, resumeId: string, versionId: string) {
  const { version } = await getVersion(userId, resumeId, versionId);
  await prisma.resumeVersion.delete({ where: { id: version.id } });
}
