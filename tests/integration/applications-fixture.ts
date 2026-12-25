import { prisma } from "@/lib/db";
import { grantApplicationConsent } from "@/modules/applications/consent";
import { evaluationData, evaluatorFor } from "@/modules/opportunities/evaluations";
import { createProfile, updatePersonal } from "@/modules/profiles/profile-service";
import { createProfileSchema } from "@/modules/profiles/schemas";
import { saveCollectionItem } from "@/modules/profiles/collections-service";
import type { CollectionKind } from "@/modules/profiles/fields";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { META, makeUser, personalInput } from "./helpers";

/** Conta, perfil completo e fictício, currículo principal e vagas para os testes de candidaturas. */

export interface Person {
  userId: string;
  profileId: string;
  resumeId: string;
}

export async function setupPerson(opts: { email?: string; birthDate?: string; label?: string; userId?: string } = {}): Promise<Person> {
  const userId = opts.userId ?? (await makeUser(opts.email ?? "candidata@example.com"));
  const birthDate = opts.birthDate ?? "2000-05-10";
  const profile = await createProfile(
    userId,
    createProfileSchema.parse({
      label: opts.label ?? "Perfil de teste",
      relation: opts.userId ? "FAMILY" : "SELF",
      fullName: "Ana Beatriz Teste",
      birthDate,
      countryOfResidence: "BR",
      state: "MG",
      city: "Belo Horizonte",
      nationalities: ["BR"],
    }),
    META,
  );
  await updatePersonal(userId, profile.id, personalInput({ birthDate, linkedinUrl: "linkedin.com/in/ana-teste-farol" }), META);
  const add = async (kind: CollectionKind, raw: Record<string, unknown>) => {
    const r = await saveCollectionItem({ userId, profileId: profile.id, kind, itemId: null, raw, meta: META });
    if (!r.ok) throw new Error(`${kind}: ${r.message} ${JSON.stringify(r.fieldErrors)}`);
    return r.id;
  };
  const python = await add("skill", { name: "Python", category: "TECHNOLOGY", group: "Back-end", status: "PRACTICED" });
  await add("experience", {
    type: "EMPLOYMENT",
    title: "Desenvolvedora Back-end",
    organization: "Empresa Alfa",
    startDate: "2024-03",
    isCurrent: true,
    description: "Serviços internos.",
    highlights: ["Criei APIs em Python"],
    technologies: ["Python"],
    skillIds: [python],
  });
  await add("language", { language: "en", level: "B2" });
  const master = await prisma.resume.findFirstOrThrow({ where: { profileId: profile.id, kind: "MASTER" }, select: { id: true } });
  return { userId, profileId: profile.id, resumeId: master.id };
}

let counter = 0;

export interface JobInput {
  url?: string;
  title?: string;
  company?: string | null;
  source?: string;
  description?: string | null;
  language?: string;
  aiScore?: number | null;
  /** Quem pode se candidatar a uma vaga remota: ["US"] deixa de fora quem mora no Brasil. */
  remoteScope?: string[];
  operationIds?: string[];
  countryCodes?: string[];
  workMode?: "ONSITE" | "HYBRID" | "REMOTE" | null;
  status?: "NEW" | "SAVED" | "DISCARDED";
  expiresAt?: Date | null;
  firstMatchedAt?: Date;
}

export async function makeJob(profileId: string, over: JobInput = {}) {
  const n = ++counter;
  const opportunity = await prisma.opportunity.create({
    data: {
      source: over.source ?? "greenhouse",
      externalId: `vaga-${n}`,
      url: over.url ?? `https://job-boards.greenhouse.io/empresabeta/jobs/${4_000_000 + n}`,
      title: over.title ?? `Pessoa Desenvolvedora ${n}`,
      company: over.company === undefined ? "Empresa Beta" : over.company,
      locationText: "Remoto (Brasil)",
      countryCodes: over.countryCodes ?? ["BR"],
      remoteScope: over.remoteScope ?? ["BR"],
      workMode: over.workMode === undefined ? "REMOTE" : over.workMode,
      contractType: "CLT",
      category: "JOB",
      seniority: "JUNIOR",
      language: over.language ?? "pt",
      description: over.description === undefined ? "Buscamos pessoa desenvolvedora com Python." : over.description,
      expiresAt: over.expiresAt ?? null,
      dedupKey: `cand-${n}`,
      contentHash: `cand-${n}`,
    },
  });
  const match = await prisma.opportunityMatch.create({
    data: {
      profileId,
      opportunityId: opportunity.id,
      ...evaluationData(evaluatorFor(await eligibilityContextFor(profileId))(opportunity)),
      aiScore: over.aiScore === undefined ? 80 : over.aiScore,
      operationIds: over.operationIds ?? [],
      status: over.status ?? "NEW",
      firstMatchedAt: over.firstMatchedAt ?? new Date(),
    },
  });
  return { opportunity, match };
}

export async function makeLetter(profileId: string, matchId: string | null, body = "Olá,\n\nTenho experiência com Python e gostaria de conversar.\n\nAtenciosamente,\nAna Beatriz Teste") {
  return prisma.coverLetter.create({ data: { profileId, matchId, title: "Carta de teste", language: "pt-BR", body } });
}

/** Libera os limites de horário e intervalo, para os testes não dependerem da hora em que rodam. */
export async function openLimits(profileId: string, over: Record<string, unknown> = {}) {
  const data = { dailyLimit: 50, weeklyLimit: 200, sourceDailyLimit: 50, operationDailyLimit: 50, minIntervalMinutes: 0, windowStart: 0, windowEnd: 0, ...over };
  await prisma.applicationSettings.upsert({ where: { profileId }, create: { profileId, ...data }, update: data });
}

export const allow = (p: Person, kind: "browser_extension" | "email_sending" | "automation") => grantApplicationConsent(p.userId, p.profileId, kind, META);
