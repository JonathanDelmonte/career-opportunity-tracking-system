import { readFileSync } from "node:fs";
import type { WorkMode } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { grantAiConsent } from "@/modules/ai/consent";
import { saveAiCredential } from "@/modules/ai/credentials";
import { switchChannel } from "@/modules/applications/email/draft";
import { changeStage, createApplication, setDocuments } from "@/modules/applications/service";
import { approveApplications } from "@/modules/applications/submissions";
import { setSavedStatus } from "@/modules/events/saved";
import { FAKE_KEYS } from "../../fake-ai";
import { makeProfile, META } from "../../integration/helpers";
import type { World } from "./index";

/** Mudanças no mundo fictício que um roteiro pede no meio: prepare("ai"), prepare("unresolvedSends")… */

const world = JSON.parse(readFileSync(process.env.E2E_WORLD!, "utf8")) as World;
const { ana, caio, jobs, applications, events, operations } = world;
const { userId, profileId } = ana;

interface JobRow {
  category: string;
  area: string;
  workMode: WorkMode;
  countryCodes: string[];
  amount: number;
  /** Encontrada pela operação de vagas da Ana. */
  operation?: boolean;
}

export const LATER = {
  /** Um provedor de IA cadastrado na conta da Ana. */
  aiKey: () => saveAiCredential(userId, "groq", FAKE_KEYS.groq, { plan: "free" }, { status: "ok" }),

  /** O uso da IA autorizado no perfil da Ana. */
  aiConsent: () => grantAiConsent(userId, profileId, META),

  /** Tudo pronto para usar a IA no perfil da Ana. */
  async ai() {
    await LATER.aiKey();
    await LATER.aiConsent();
  },

  /** Envios sem desfecho: um que ficou no meio, um de candidatura já encerrada e um e-mail aprovado pela regra. */
  async unresolvedSends() {
    await changeStage(userId, applications.c3!, "CLOSED", META);
    await prisma.applicationSubmission.create({ data: { applicationId: applications.a3!, profileId, method: "EXTENSION", status: "SENDING", leaseUntil: new Date(Date.now() - 60_000) } });
    await prisma.applicationSettings.update({ where: { profileId }, data: { autoEnabled: true, autoSendEmail: true, pausedAt: new Date(), pausedReason: "Em pausa para teste." } });
    await setDocuments(userId, applications.a6!, { resumeId: ana.resumeId, coverLetterId: null }, META);
    await switchChannel(userId, applications.a6!, { channel: "EMAIL", to: "vagas@clinicaexemplo.test" }, META);
    const { refused } = await approveApplications(userId, [applications.a6!], META, { approvedBy: "RULE" });
    if (refused.length) throw new Error(refused[0]!.reason);
  },

  /** A extensão com a fila vazia e limites que não seguram o teste. */
  async extension() {
    await prisma.applicationSubmission.deleteMany({ where: { profileId, status: { in: ["QUEUED", "UNCERTAIN"] } } });
    const limits = { dailyLimit: 50, weeklyLimit: 200, sourceDailyLimit: 50, operationDailyLimit: 50, minIntervalMinutes: 0, windowStart: 0, windowEnd: 0, formAutoSubmit: true };
    await prisma.applicationSettings.upsert({ where: { profileId }, create: { profileId, ...limits }, update: limits });
  },

  /** Candidaturas aprovadas para a fila da extensão, na ordem das chaves. */
  async approve({ keys }: { keys: string[] }) {
    const ids: string[] = [];
    for (const key of keys) {
      const { id } = await createApplication(userId, profileId, jobs[key]!, META);
      await setDocuments(userId, id, { resumeId: ana.resumeId, coverLetterId: null }, META);
      ids.push(id);
    }
    const { refused } = await approveApplications(userId, ids, META);
    if (refused.length) throw new Error(refused[0]!.reason);
  },

  /** Outro perfil na conta da Ana, com um evento e um aviso só dele. */
  async secondProfile() {
    const bia = await makeProfile(userId, { label: "Bia Exemplo", fullName: "Bia Exemplo", birthDate: "1998-03-02", state: "RJ", city: "Rio de Janeiro" });
    await prisma.user.update({ where: { id: userId }, data: { activeProfileId: profileId } });
    await setSavedStatus(userId, bia.id, events.data!, "REGISTERED", META, new Date());
    await prisma.notification.create({ data: { userId, profileId: bia.id, type: "event", title: "Em 3 dias: Encontro de Ciência de Dados", body: "Faltam 3 dias, às 19:00. Rio de Janeiro, RJ.", link: `/eventos/${events.data}` } });
  },

  /** Vagas com o tipo, a área e o lugar pedidos: "Vaga fictícia 1", "Vaga fictícia 2"… */
  async jobs({ rows, profile = profileId }: { rows: JobRow[]; profile?: string }) {
    const list = rows.flatMap(({ amount, ...row }) => Array.from({ length: amount }, () => row)).map((row, i) => ({ ...row, id: `ficticia${i + 1}` }));
    await prisma.opportunity.createMany({
      data: list.map(({ operation: _, ...job }, i) => ({ ...job, source: "remotive", externalId: job.id, url: `https://example.com/vagas/${i + 1}`, title: `Vaga fictícia ${i + 1}`, company: "Empresa Exemplo", dedupKey: job.id, contentHash: job.id })),
    });
    await prisma.opportunityMatch.createMany({ data: list.map(({ id, operation }) => ({ profileId: profile, opportunityId: id, foundVia: ["remotive"], operationIds: operation ? [operations.jobs] : [] })) });
  },

  /** Uma vaga e a candidatura a ela no perfil do Caio. */
  async minorJob() {
    const { opportunityId } = await prisma.opportunityMatch.findUniqueOrThrow({ where: { id: jobs.a6! }, select: { opportunityId: true } });
    const match = await prisma.opportunityMatch.create({ data: { profileId: caio.profileId, opportunityId, eligibilityStatus: "CONDITIONAL" }, select: { id: true } });
    const { id } = await createApplication(caio.userId, caio.profileId, match.id, META);
    return { match: match.id, application: id };
  },
};
