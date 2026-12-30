import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { deleteAccount } from "@/modules/account/service";
import { answerQuestion, confirmAnswers, draftableKeys, expectQuestions, loadOfficialQuestions, prepareQuestions, syncForm } from "@/modules/applications/answers";
import { attachGenerated } from "@/modules/applications/attach";
import { grantApplicationConsent, hasApplicationConsent, revokeApplicationConsent } from "@/modules/applications/consent";
import { saveLimits, limitsSchema, pauseSending, resumeSending } from "@/modules/applications/configure";
import { deleteUnusedFiles, readApplicationFile } from "@/modules/applications/files";
import type { FormField } from "@/modules/applications/form/types";
import { addReminder, notifyDueReminders, setReminderDone } from "@/modules/applications/reminders";
import {
  changeStage,
  createApplication,
  deleteApplication,
  getApplication,
  listApplications,
  markAlreadySent,
  ownedApplication,
  parseApplicationFilters,
  setDocuments,
  setNotes,
} from "@/modules/applications/service";
import { applicationSettings } from "@/modules/applications/settings";
import { applicationOverview, applicationStats } from "@/modules/applications/stats";
import { approveApplications, cancelApproval, claimSend, completeSend, expireLeases, failSend, settleUncertain } from "@/modules/applications/submissions";
import { expireApplications } from "@/modules/applications/tick";
import { deleteProfile } from "@/modules/profiles/profile-service";
import { updateResume } from "@/modules/resumes/service";
import greenhouse from "../fixtures/applications/greenhouse-questions.json";
import { allow, makeJob, makeLetter, openLimits, setupPerson, type Person } from "./applications-fixture";
import { META, PASSWORD, exportedAccount, resetDatabase, storedFilePath } from "./helpers";

const DAY = 86_400_000;
const filters = (over: Record<string, string> = {}) => parseApplicationFilters(over);

async function start(p: Person, over: Parameters<typeof makeJob>[1] = {}) {
  const { match, opportunity } = await makeJob(p.profileId, over);
  const { id } = await createApplication(p.userId, p.profileId, match.id, META);
  return { id, matchId: match.id, opportunityId: opportunity.id };
}

/** Candidatura com currículo escolhido, pronta para aprovar. */
async function ready(p: Person, over: Parameters<typeof makeJob>[1] = {}) {
  const app = await start(p, over);
  await setDocuments(p.userId, app.id, { resumeId: p.resumeId, coverLetterId: null }, META);
  return app;
}

/** Candidatura aprovada cujo envio foi reservado e interrompido: ninguém sabe se saiu. */
async function uncertain(p: Person, over: Parameters<typeof makeJob>[1] = {}) {
  const app = await ready(p, over);
  const { approved } = await approveApplications(p.userId, [app.id], META);
  const submissionId = approved[0]!.submissionId;
  await claimSend(submissionId, new Date(Date.now() - 20 * 60_000));
  await expireLeases(new Date(), p.profileId);
  return { ...app, submissionId };
}

const submissionsOf = (id: string) => prisma.applicationSubmission.findMany({ where: { applicationId: id }, orderBy: { createdAt: "asc" }, select: { id: true, method: true, status: true, evidence: true, sentAt: true } });
const stageOf = async (id: string) => (await prisma.application.findUniqueOrThrow({ where: { id }, select: { stage: true } })).stage;
const lastEvent = async (id: string) => prisma.applicationEvent.findFirstOrThrow({ where: { applicationId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });

let p: Person;
beforeEach(async () => {
  await resetDatabase();
  p = await setupPerson();
  await openLimits(p.profileId);
});
afterEach(() => vi.unstubAllGlobals());

describe("criar e acompanhar", () => {
  it("cria a candidatura uma vez só, guarda a vaga e escolhe o currículo feito para ela", async () => {
    const { match, opportunity } = await makeJob(p.profileId, { url: "https://jobs.lever.co/empresabeta/0f6f1c2a-1111-4222-8333-444455556666", source: "lever", operationIds: ["op1"] });
    const first = await createApplication(p.userId, p.profileId, match.id, META);
    const again = await createApplication(p.userId, p.profileId, match.id, META);
    expect(first.created).toBe(true);
    expect(again).toEqual({ id: first.id, created: false });
    const app = await getApplication(p.userId, first.id);
    expect(app).toMatchObject({ stage: "SELECTED", title: opportunity.title, company: "Empresa Beta", source: "lever", channel: "FORM", platform: "lever", operationIds: ["op1"], resumeId: null });
    expect(app.applyUrl).toBe(`${opportunity.url}/apply`);
    expect(app.events).toHaveLength(1);
    expect((await prisma.opportunityMatch.findUniqueOrThrow({ where: { id: match.id } })).status).toBe("SAVED");

    const tailored = await prisma.resume.create({ data: { profileId: p.profileId, title: "Para a Beta", kind: "TAILORED", language: "pt-BR", template: "CLASSIC", config: {}, matchId: match.id } });
    await attachGenerated(match.id, { resumeId: tailored.id });
    expect(await getApplication(p.userId, first.id)).toMatchObject({ stage: "RESUME_READY", resumeId: tailored.id });
  });

  it("a candidatura de outra pessoa não existe para quem pergunta", async () => {
    const other = await setupPerson({ email: "outra@example.com" });
    const app = await start(p);
    await expect(ownedApplication(other.userId, app.id)).rejects.toThrow("não encontrada");
    await expect(changeStage(other.userId, app.id, "SENT", META)).rejects.toThrow("não encontrada");
    await expect(createApplication(other.userId, other.profileId, app.matchId, META)).rejects.toThrow("não encontrada");
    await expect(setDocuments(p.userId, app.id, { resumeId: other.resumeId, coverLetterId: null }, META)).rejects.toThrow("Currículo não encontrado");
    expect(await listApplications(other.userId, p.profileId, filters())).toEqual([]);
  });

  it("“Já enviei” guarda a cópia do que foi e cria o lembrete de acompanhamento", async () => {
    const app = await ready(p);
    const letter = await makeLetter(p.profileId, app.matchId);
    await setDocuments(p.userId, app.id, { resumeId: p.resumeId, coverLetterId: letter.id }, META);
    const at = new Date(Date.now() - 2 * DAY);
    await markAlreadySent(p.userId, app.id, at, META);

    const sent = await getApplication(p.userId, app.id);
    expect(sent.stage).toBe("SENT");
    expect(sent.sentAt?.getTime()).toBe(at.getTime());
    expect(sent.submissions).toHaveLength(1);
    const [s] = sent.submissions;
    expect(s).toMatchObject({ method: "MANUAL", status: "SENT", evidence: "person", resumeVersion: 1, letterText: letter.body });
    expect(s!.resumeFile!.name).toBe("Curriculo-Ana-Beatriz-Teste.pdf");
    const { data } = await readApplicationFile(p.userId, s!.resumeFile!.id);
    expect(data.subarray(0, 5).toString()).toBe("%PDF-");
    expect(sent.reminders).toHaveLength(1);
    expect(sent.reminders[0]).toMatchObject({ kind: "FOLLOW_UP" });

    // Editar o currículo depois não muda o arquivo que foi enviado.
    const before = await prisma.applicationFile.findUniqueOrThrow({ where: { id: s!.resumeFile!.id } });
    const resume = await prisma.resume.findUniqueOrThrow({ where: { id: p.resumeId } });
    await updateResume(p.userId, p.resumeId, { title: resume.title, language: "en", template: "MODERN", targetArea: "Outra área", config: resume.config }, META);
    expect(await prisma.applicationFile.findUniqueOrThrow({ where: { id: before.id } })).toEqual(before);
    await expect(setDocuments(p.userId, app.id, { resumeId: null, coverLetterId: null }, META)).rejects.toThrow("não mudam mais");
    await expect(markAlreadySent(p.userId, app.id, null, META)).rejects.toThrow("já saiu");
  });

  it("mudar a etapa registra os marcos, e voltar corrige o registro manual", async () => {
    const app = await ready(p);
    await changeStage(p.userId, app.id, "INTERVIEW", META);
    let row = await getApplication(p.userId, app.id);
    expect(row.submissions[0]).toMatchObject({ method: "MANUAL", status: "SENT" });
    expect(row.sentAt && row.respondedAt && row.interviewedAt).toBeTruthy();

    await changeStage(p.userId, app.id, "SENT", META);
    row = await getApplication(p.userId, app.id);
    expect([row.respondedAt, row.interviewedAt]).toEqual([null, null]);

    await changeStage(p.userId, app.id, "RESUME_READY", META);
    row = await getApplication(p.userId, app.id);
    expect(row.sentAt).toBeNull();
    expect(row.submissions[0]).toMatchObject({ status: "CANCELED" });
    expect((await lastEvent(app.id)).summary).toContain("Enviada → Currículo preparado");
  });

  it("mudar a etapa de uma candidatura feita por fora guarda a data informada", async () => {
    const app = await ready(p);
    const sentAt = new Date(Date.now() - 5 * 86_400_000);
    await expect(changeStage(p.userId, app.id, "SENT", META, { sentAt: new Date(Date.now() + 3_600_000) })).rejects.toThrow("não pode estar no futuro");
    await changeStage(p.userId, app.id, "INTERVIEW", META, { sentAt });
    const row = await getApplication(p.userId, app.id);
    expect(row.sentAt).toEqual(sentAt);
    expect(row.submissions).toHaveLength(1);
    expect(row.submissions[0]).toMatchObject({ method: "MANUAL", status: "SENT", sentAt });
    expect(row.interviewedAt!.getTime()).toBeGreaterThan(sentAt.getTime());
  });

  it("lista com filtros e com o que falta em cada cartão", async () => {
    const a = await ready(p, { title: "Analista de Dados", company: "Alfa", operationIds: ["op1"] });
    const b = await start(p, { title: "Desenvolvedora", company: "Beta", source: "lever" });
    await markAlreadySent(p.userId, b.id, null, META);
    expect((await listApplications(p.userId, p.profileId, filters())).map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
    expect((await listApplications(p.userId, p.profileId, filters({ q: "dados" }))).map((x) => x.id)).toEqual([a.id]);
    expect((await listApplications(p.userId, p.profileId, filters({ fonte: "lever" }))).map((x) => x.id)).toEqual([b.id]);
    expect((await listApplications(p.userId, p.profileId, filters({ operacao: "op1" }))).map((x) => x.id)).toEqual([a.id]);
    const [sent] = await listApplications(p.userId, p.profileId, filters({ situacao: "andamento" }));
    expect(sent).toMatchObject({ id: b.id, aiScore: 80, nextReminder: { kind: "FOLLOW_UP" }, submission: { status: "SENT", method: "MANUAL" } });
  });

  it("observações, exclusão e limpeza dos arquivos", async () => {
    const app = await ready(p);
    await setNotes(p.userId, app.id, "  Falar com a recrutadora  ", META);
    expect((await getApplication(p.userId, app.id)).notes).toBe("Falar com a recrutadora");
    await markAlreadySent(p.userId, app.id, null, META);
    const file = await prisma.applicationFile.findFirstOrThrow({ where: { profileId: p.profileId } });
    expect(existsSync(storedFilePath(file.storageKey))).toBe(true);
    await deleteApplication(p.userId, app.id, META);
    expect(await prisma.applicationFile.count()).toBe(0);
    expect(existsSync(storedFilePath(file.storageKey))).toBe(false);
    // A vaga continua no perfil.
    expect(await prisma.opportunityMatch.count()).toBe(1);
  });
});

describe("aprovar e enviar", () => {
  it("só aprova o que está completo e diz o que falta", async () => {
    const noResume = await start(p);
    const copyOnly = await ready(p, { url: "https://www.linkedin.com/jobs/view/4099999999/", source: "email" });
    const missing = await ready(p);
    await syncForm(p.userId, await ownedApplication(p.userId, missing.id), [{ id: "q", label: "Qual é o seu maior sonho?", type: "LONG_TEXT", options: [], required: true }]);
    const good = await ready(p);
    const r = await approveApplications(p.userId, [noResume.id, copyOnly.id, missing.id, good.id, good.id], META);
    expect(r.approved.map((a) => [a.id, a.method])).toEqual([[good.id, "EXTENSION"]]);
    const reasons = Object.fromEntries(r.refused.map((x) => [x.id, x.reason]));
    expect(reasons[noResume.id]).toBe("Escolha o currículo.");
    expect(reasons[copyOnly.id]).toContain("não permite preenchimento automático");
    expect(reasons[missing.id]).toBe("Falta 1 resposta sua.");
    expect(await stageOf(good.id)).toBe("AWAITING_APPROVAL");
  });

  it("mudar o currículo ou uma resposta depois da aprovação tira da fila", async () => {
    const app = await ready(p);
    const label = "Você tem experiência com atendimento ao público?";
    await syncForm(p.userId, await ownedApplication(p.userId, app.id), [{ id: "q", label, type: "TEXT", options: [], required: true }]);
    const [key] = await draftableKeys(app.id);
    await answerQuestion(p.userId, app.id, { key: key!, values: ["Sim, dois anos."], remember: false }, META);
    expect((await approveApplications(p.userId, [app.id], META)).approved).toHaveLength(1);
    await answerQuestion(p.userId, app.id, { key: key!, values: ["Não tenho."], remember: false }, META);
    expect(await prisma.applicationSubmission.findFirstOrThrow({ where: { applicationId: app.id } })).toMatchObject({ status: "CANCELED", error: "Uma resposta mudou depois da aprovação." });

    await approveApplications(p.userId, [app.id], META);
    const letter = await makeLetter(p.profileId, app.matchId);
    await setDocuments(p.userId, app.id, { resumeId: p.resumeId, coverLetterId: letter.id }, META);
    expect(await prisma.applicationSubmission.count({ where: { applicationId: app.id, status: "QUEUED" } })).toBe(0);

    await approveApplications(p.userId, [app.id], META);
    expect(await cancelApproval(p.userId, app.id, META)).toBe(true);
    expect(await cancelApproval(p.userId, app.id, META)).toBe(false);
  });

  it("dois envios ao mesmo tempo não passam juntos pelo mesmo limite", async () => {
    await openLimits(p.profileId, { dailyLimit: 1 });
    const [a, b] = [await ready(p), await ready(p)];
    const { approved } = await approveApplications(p.userId, [a.id, b.id], META);
    const claims = await Promise.all(approved.map((x) => claimSend(x.submissionId)));
    expect(claims.filter((c) => c.ok)).toHaveLength(1);
    const blocked = claims.find((c) => !c.ok);
    expect(blocked).toMatchObject({ ok: false, reason: "limits" });
    const waiting = await prisma.applicationSubmission.findFirstOrThrow({ where: { profileId: p.profileId, status: "QUEUED" } });
    expect(waiting.error).toContain("por dia atingido");
    expect(waiting.notBefore!.getTime()).toBeGreaterThan(Date.now());
    // Mudar os limites faz a fila recalcular.
    const settings = await applicationSettings(p.profileId);
    await saveLimits(p.userId, p.profileId, limitsSchema.parse({ ...settings, dailyLimit: 10, minIntervalMinutes: 1 }), META);
    expect((await prisma.applicationSubmission.findUniqueOrThrow({ where: { id: waiting.id } })).notBefore).toBeNull();
  });

  it("envio concluído fecha a candidatura; o repetido não acontece", async () => {
    const app = await ready(p);
    const { approved } = await approveApplications(p.userId, [app.id], META);
    const id = approved[0]!.submissionId;
    expect((await claimSend(id)).ok).toBe(true);
    expect(await claimSend(id)).toMatchObject({ ok: false, reason: "taken" });
    await expect(changeStage(p.userId, app.id, "CLOSED", META)).rejects.toThrow("sendo enviada agora");
    await completeSend(p.userId, id, { evidence: "confirmation_page", url: "https://example.com/ok" }, { actor: "EXTENSION", summary: "Enviada.", notifyPerson: true }, META);
    const done = await getApplication(p.userId, app.id);
    expect(done).toMatchObject({ stage: "SENT" });
    expect(done.submissions[0]).toMatchObject({ status: "SENT", method: "EXTENSION", evidence: "confirmation_page", leaseUntil: null });
    expect(await prisma.notification.count({ where: { profileId: p.profileId, type: "application" } })).toBe(1);
  });

  it("erros seguidos pausam os envios; retomar zera a conta", async () => {
    await openLimits(p.profileId, { maxErrors: 2 });
    for (let i = 0; i < 2; i++) {
      const app = await ready(p);
      const { approved } = await approveApplications(p.userId, [app.id], META);
      await claimSend(approved[0]!.submissionId);
      await failSend(p.userId, approved[0]!.submissionId, "FAILED", "o site recusou", "EXTENSION");
    }
    expect((await applicationSettings(p.profileId)).pausedReason).toContain("2 erros seguidos");
    const app = await ready(p);
    const { approved } = await approveApplications(p.userId, [app.id], META);
    expect(await claimSend(approved[0]!.submissionId)).toMatchObject({ ok: false, reason: "limits", check: { reasons: [{ code: "paused" }] } });
    await resumeSending(p.userId, p.profileId, META);
    expect(await applicationSettings(p.profileId)).toMatchObject({ pausedAt: null, consecutiveErrors: 0 });
    expect((await claimSend(approved[0]!.submissionId)).ok).toBe(true);
    await pauseSending(p.userId, p.profileId, META);
    expect((await applicationSettings(p.profileId)).pausedReason).toContain("Você colocou");
  });

  it("uma reserva vencida vira envio incerto, que só a pessoa resolve", async () => {
    const app = await ready(p);
    const { approved } = await approveApplications(p.userId, [app.id], META);
    const id = approved[0]!.submissionId;
    await claimSend(id, new Date(Date.now() - 20 * 60_000));
    expect(await expireLeases()).toBe(1);
    expect(await prisma.applicationSubmission.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "UNCERTAIN" });
    expect(await settleUncertain(p.userId, id, false, META)).toBe(app.id);
    expect(await stageOf(app.id)).toBe("AWAITING_APPROVAL");
    await expect(settleUncertain(p.userId, id, true, META)).rejects.toThrow("já foi resolvido");

    const again = await approveApplications(p.userId, [app.id], META);
    await claimSend(again.approved[0]!.submissionId, new Date(Date.now() - 20 * 60_000));
    await expireLeases();
    await settleUncertain(p.userId, again.approved[0]!.submissionId, true, META);
    expect(await stageOf(app.id)).toBe("SENT");
  });
});

describe("um envio sem desfecho por candidatura", () => {
  it("não entra na fila de novo enquanto um envio está saindo ou em dúvida", async () => {
    const app = await ready(p);
    const { approved } = await approveApplications(p.userId, [app.id], META);
    await claimSend(approved[0]!.submissionId);
    const again = async () => (await approveApplications(p.userId, [app.id], META)).refused.map((r) => r.reason);
    expect(await again()).toEqual(["Esta candidatura está sendo enviada agora."]);
    await failSend(p.userId, approved[0]!.submissionId, "UNCERTAIN", "o site não respondeu", "EXTENSION");
    expect(await again()).toEqual(["Confira antes se o último envio saiu."]);
    await settleUncertain(p.userId, approved[0]!.submissionId, false, META);
    expect(await again()).toEqual([]);
    expect((await submissionsOf(app.id)).map((s) => s.status)).toEqual(["FAILED", "QUEUED"]);
  });

  it("duas aprovações ao mesmo tempo deixam um envio só na fila", async () => {
    const app = await ready(p);
    await Promise.all([approveApplications(p.userId, [app.id], META), approveApplications(p.userId, [app.id], META)]);
    expect((await submissionsOf(app.id)).filter((s) => s.status === "QUEUED")).toHaveLength(1);
  });

  it("o que está na fila não sai por cima de um envio em dúvida", async () => {
    const app = await ready(p);
    const { approved } = await approveApplications(p.userId, [app.id], META);
    await prisma.applicationSubmission.create({ data: { applicationId: app.id, profileId: p.profileId, method: "EXTENSION", status: "UNCERTAIN", sentAt: new Date() } });
    expect(await claimSend(approved[0]!.submissionId)).toMatchObject({ ok: false, reason: "unresolved" });
    expect(await prisma.applicationSubmission.findUniqueOrThrow({ where: { id: approved[0]!.submissionId } })).toMatchObject({ status: "CANCELED", error: "Confira antes se o último envio saiu." });
  });

  it("“Já enviei” e a mudança de etapa respondem à dúvida, sem criar outro registro", async () => {
    const a = await uncertain(p);
    const [doubt] = await submissionsOf(a.id);
    await markAlreadySent(p.userId, a.id, null, META);
    expect(await submissionsOf(a.id)).toEqual([{ ...doubt, status: "SENT", evidence: "person" }]);
    expect(await getApplication(p.userId, a.id)).toMatchObject({ stage: "SENT", sentAt: doubt!.sentAt });

    const b = await uncertain(p);
    await changeStage(p.userId, b.id, "INTERVIEW", META);
    expect((await submissionsOf(b.id)).map((s) => [s.method, s.status])).toEqual([["EXTENSION", "SENT"]]);
    expect(await stageOf(b.id)).toBe("INTERVIEW");
  });

  it("clicar duas vezes em “Já enviei” registra um envio só", async () => {
    const app = await ready(p);
    const clicks = await Promise.allSettled([markAlreadySent(p.userId, app.id, null, META), markAlreadySent(p.userId, app.id, null, META)]);
    expect(clicks.map((c) => c.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await submissionsOf(app.id)).map((s) => s.status)).toEqual(["SENT"]);
    expect(await prisma.applicationReminder.count({ where: { applicationId: app.id } })).toBe(1);
  });

  it("encerrar não responde à dúvida, e confirmar depois não reabre a candidatura", async () => {
    const app = await uncertain(p);
    await changeStage(p.userId, app.id, "CLOSED", META);
    expect((await submissionsOf(app.id)).map((s) => s.status)).toEqual(["UNCERTAIN"]);
    await settleUncertain(p.userId, app.submissionId, true, META);
    const closed = await getApplication(p.userId, app.id);
    expect(closed).toMatchObject({ stage: "CLOSED", reminders: [] });
    expect(closed.sentAt).toEqual((await submissionsOf(app.id))[0]!.sentAt);
  });

  it("durante o envio, a candidatura não muda de etapa, não é excluída nem marcada como enviada", async () => {
    const app = await ready(p);
    const { approved } = await approveApplications(p.userId, [app.id], META);
    await claimSend(approved[0]!.submissionId);
    await expect(changeStage(p.userId, app.id, "INTERVIEW", META)).rejects.toThrow("Espere terminar para mudar a etapa");
    await expect(deleteApplication(p.userId, app.id, META)).rejects.toThrow("Espere terminar para excluir");
    await expect(markAlreadySent(p.userId, app.id, null, META)).rejects.toThrow("Espere terminar");
    expect((await submissionsOf(app.id)).map((s) => s.status)).toEqual(["SENDING"]);
  });

  it("vale a primeira resposta sobre um envio em dúvida", async () => {
    const app = await uncertain(p);
    const answers = await Promise.allSettled([settleUncertain(p.userId, app.submissionId, true, META), settleUncertain(p.userId, app.submissionId, false, META)]);
    expect(answers.map((a) => a.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [{ status } = { status: null }] = await submissionsOf(app.id);
    expect([status, await stageOf(app.id)]).toEqual(status === "SENT" ? ["SENT", "SENT"] : ["FAILED", "AWAITING_APPROVAL"]);
  });

  it("a tela confere só as reservas do perfil aberto", async () => {
    const other = await setupPerson({ email: "outra@example.com" });
    await openLimits(other.profileId);
    const late = new Date(Date.now() - 20 * 60_000);
    const send = async (who: Person) => {
      const app = await ready(who);
      const { approved } = await approveApplications(who.userId, [app.id], META);
      await claimSend(approved[0]!.submissionId, late);
      return app.id;
    };
    const [mine, theirs] = [await send(p), await send(other)];
    expect(await expireLeases(new Date(), p.profileId)).toBe(1);
    expect([(await submissionsOf(mine))[0]!.status, (await submissionsOf(theirs))[0]!.status]).toEqual(["UNCERTAIN", "SENDING"]);
  });

  it("vaga encerrada não expira uma candidatura cujo envio está em dúvida", async () => {
    const app = await uncertain(p, { expiresAt: new Date(Date.now() - DAY) });
    expect(await expireApplications()).toBe(0);
    await settleUncertain(p.userId, app.submissionId, false, META);
    expect(await expireApplications()).toBe(1);
    expect(await stageOf(app.id)).toBe("EXPIRED");
  });
});

describe("respostas do formulário", () => {
  const stub = () =>
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://boards-api.greenhouse.io/v1/boards/empresabeta/jobs/")) return Response.json(greenhouse);
      throw new Error(`fetch inesperado: ${url}`);
    });

  it("lê as perguntas oficiais, responde com o perfil e separa o que é da pessoa", async () => {
    stub();
    const app = await ready(p);
    const loaded = await loadOfficialQuestions(p.userId, app.id);
    expect(loaded!.total).toBeGreaterThan(5);
    const { answers } = await getApplication(p.userId, app.id);
    const by = (text: string) => answers.find((a) => a.question.includes(text));
    // Contato não vira pergunta: vem do perfil na hora de preencher.
    expect(by("First Name") ?? by("Email")).toBeUndefined();
    expect(by("English level")).toMatchObject({ origin: "PROFILE" });
    expect(by("agree to the Privacy Policy")).toMatchObject({ status: "PAGE", values: [] });
    expect(by("what excites you")).toMatchObject({ status: "PERSON", required: true });
    // Dados sensíveis: só o texto da pergunta, nunca uma resposta.
    const sensitive = answers.filter((a) => a.status === "SENSITIVE");
    expect(sensitive.length).toBeGreaterThan(0);
    expect(sensitive.every((a) => a.values.length === 0)).toBe(true);
    await expect(answerQuestion(p.userId, app.id, { key: sensitive[0]!.key, values: ["x"], remember: true }, META)).rejects.toThrow("só na página");
  });

  it("a página sabe quando as perguntas estão a caminho e quando a leitura acabou, com ou sem elas", async () => {
    const state = async (id: string) => {
      const { questionsAt, questionsUntil } = await prisma.application.findUniqueOrThrow({ where: { id }, select: { questionsAt: true, questionsUntil: true } });
      return [Boolean(questionsAt), Boolean(questionsUntil && questionsUntil > new Date())];
    };
    const app = await ready(p);
    expect(await expectQuestions(app.id)).toBe(true);
    expect(await state(app.id)).toEqual([false, true]);
    // O site não responde: a página para de esperar, e a pessoa pode pedir a leitura de novo.
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    expect(await prepareQuestions(p.userId, app.id, META)).toBeNull();
    expect(await state(app.id)).toEqual([false, false]);
    stub();
    await expectQuestions(app.id);
    expect((await prepareQuestions(p.userId, app.id, META))!.total).toBeGreaterThan(5);
    expect(await state(app.id)).toEqual([true, false]);
    // Site que não publica as perguntas: não há o que esperar.
    await prisma.application.update({ where: { id: app.id }, data: { jobUrl: "https://carreiras.empresaexemplo.test/vagas/1", applyUrl: null } });
    expect(await expectQuestions(app.id)).toBe(false);
    expect(await state(app.id)).toEqual([true, false]);
  });

  const QUESTION: FormField = { id: "a", label: "Você já trabalhou com metodologias ágeis? Conte como.", type: "LONG_TEXT", options: [], required: true };

  it("a resposta dada uma vez volta pronta na próxima candidatura", async () => {
    const first = await ready(p);
    await syncForm(p.userId, await ownedApplication(p.userId, first.id), [QUESTION]);
    const [key] = await draftableKeys(first.id);
    const saved = await answerQuestion(p.userId, first.id, { key: key!, values: ["Sim, com Scrum, na Empresa Alfa."], remember: true }, META);
    expect(saved).toEqual({ values: ["Sim, com Scrum, na Empresa Alfa."], remembered: true });
    expect(await prisma.answerBankEntry.findFirstOrThrow({ where: { profileId: p.profileId } })).toMatchObject({ question: QUESTION.label, origin: "MANUAL" });

    const second = await ready(p, { company: "Empresa Gama" });
    const { fields } = await syncForm(p.userId, await ownedApplication(p.userId, second.id), [QUESTION]);
    // Texto longo pede conferência: pode falar de outra empresa.
    expect(fields[0]!.answer).toMatchObject({ status: "REVIEW", origin: "BANK", values: ["Sim, com Scrum, na Empresa Alfa."] });
    expect(await confirmAnswers(p.userId, second.id)).toBe(1);
    const { answers } = await getApplication(p.userId, second.id);
    expect(answers[0]).toMatchObject({ status: "READY", note: null });

    // A resposta conferida vale mais que o banco quando o formulário é lido de novo.
    const again = await syncForm(p.userId, await ownedApplication(p.userId, second.id), [QUESTION]);
    expect(again.fields[0]!.answer).toMatchObject({ status: "READY", values: ["Sim, com Scrum, na Empresa Alfa."] });
  });

  it("número de documento numa resposta não vai para o banco", async () => {
    const app = await ready(p);
    await syncForm(p.userId, await ownedApplication(p.userId, app.id), [{ id: "n", label: "Informações para o cadastro do candidato", type: "TEXT", options: [], required: true }]);
    const [key] = await draftableKeys(app.id);
    expect(await answerQuestion(p.userId, app.id, { key: key!, values: ["Meu CPF é 000.000.000-00"], remember: true }, META)).toMatchObject({ remembered: false });
    expect(await prisma.answerBankEntry.count()).toBe(0);
  });

  it("deixar em branco apaga a resposta, e a opção precisa existir no formulário", async () => {
    const app = await ready(p);
    const select: FormField = { id: "s", label: "Qual turno você prefere trabalhar?", type: "SELECT", options: ["Manhã", "Tarde"], required: true };
    await syncForm(p.userId, await ownedApplication(p.userId, app.id), [select]);
    const { answers } = await getApplication(p.userId, app.id);
    const key = answers[0]!.key;
    await expect(answerQuestion(p.userId, app.id, { key, values: ["Noite"], remember: false }, META)).rejects.toThrow("uma das opções");
    await answerQuestion(p.userId, app.id, { key, values: ["Manhã"], remember: false }, META);
    await answerQuestion(p.userId, app.id, { key, values: [""], remember: false }, META);
    const row = await prisma.applicationAnswer.findFirstOrThrow({ where: { applicationId: app.id } });
    expect(row).toMatchObject({ answerEnc: null, status: "PERSON" });
  });

  it("as respostas ficam criptografadas no banco de dados", async () => {
    const app = await ready(p);
    await syncForm(p.userId, await ownedApplication(p.userId, app.id), [QUESTION]);
    const [key] = await draftableKeys(app.id);
    await answerQuestion(p.userId, app.id, { key: key!, values: ["Segredo da resposta"], remember: false }, META);
    const row = await prisma.applicationAnswer.findFirstOrThrow({ where: { applicationId: app.id } });
    expect(row.answerEnc).not.toContain("Segredo");
    expect(row.answerEnc).toMatch(/^v1\./);
  });
});

describe("lembretes, prazos e números", () => {
  it("entrevista marcada muda a etapa e avisa antes da hora", async () => {
    const app = await ready(p);
    await markAlreadySent(p.userId, app.id, null, META);
    const dueAt = new Date(Date.now() + 2 * DAY);
    await addReminder(p.userId, app.id, { kind: "INTERVIEW", title: "Entrevista", dueAt, leadMinutes: 1440, place: "Videochamada", notes: null }, META);
    expect(await stageOf(app.id)).toBe("INTERVIEW");
    // O acompanhamento criado no envio perde o sentido quando a empresa responde.
    expect((await prisma.applicationReminder.findFirstOrThrow({ where: { applicationId: app.id, kind: "FOLLOW_UP" } })).doneAt).not.toBeNull();
    expect(await notifyDueReminders()).toBe(0);
    expect(await notifyDueReminders(new Date(Date.now() + 1.2 * DAY))).toBe(1);
    expect(await notifyDueReminders(new Date(Date.now() + 1.2 * DAY))).toBe(0);
    const notice = await prisma.notification.findFirstOrThrow({ where: { type: "application" } });
    expect(notice.title).toMatch(/^Entrevista em /);
    const interview = await prisma.applicationReminder.findFirstOrThrow({ where: { applicationId: app.id, kind: "INTERVIEW" } });
    expect(await setReminderDone(p.userId, interview.id, true)).toBe(app.id);
  });

  it("vaga encerrada antes do envio expira a candidatura uma vez só", async () => {
    const app = await ready(p, { expiresAt: new Date(Date.now() - DAY) });
    expect(await expireApplications()).toBe(1);
    expect(await stageOf(app.id)).toBe("EXPIRED");
    await changeStage(p.userId, app.id, "RESUME_READY", META);
    expect(await expireApplications()).toBe(0);
    expect(await stageOf(app.id)).toBe("RESUME_READY");
  });

  it("os números saem das datas guardadas e respeitam o recorte por operação", async () => {
    await makeJob(p.profileId, { aiScore: null, operationIds: ["op1"] });
    const a = await ready(p, { aiScore: 90, operationIds: ["op1"], source: "greenhouse" });
    const b = await ready(p, { aiScore: 50, operationIds: ["op2"], source: "lever" });
    await markAlreadySent(p.userId, a.id, new Date(Date.now() - 8 * DAY), META);
    await markAlreadySent(p.userId, b.id, null, META);
    await changeStage(p.userId, a.id, "INTERVIEW", META);
    const all = await applicationStats(p.userId, p.profileId);
    expect(all).toMatchObject({ found: 3, analyzed: 2, total: 2, sent: 2, responded: 1, interviews: 1, averageScore: 70 });
    expect(all.weeks).toHaveLength(12);
    expect(all.weeks.reduce((s, w) => s + w.sent, 0)).toBe(2);
    expect(all.sources.find((s) => s.source === "greenhouse")).toMatchObject({ sent: 1, responded: 1, interviews: 1 });
    expect(await applicationStats(p.userId, p.profileId, { operationId: "op2" })).toMatchObject({ found: 1, sent: 1, responded: 0 });
    expect(await applicationOverview(p.userId, p.profileId)).toMatchObject({ total: 2, inProgress: 2, interviewsNow: 1, sentTotal: 2 });
  });
});

describe("dados da pessoa", () => {
  it("revogar a autorização desfaz o que dependia dela", async () => {
    await allow(p, "browser_extension");
    await grantApplicationConsent(p.userId, p.profileId, "browser_extension", META);
    expect(await prisma.consent.count({ where: { kind: "browser_extension", revokedAt: null } })).toBe(1);
    await prisma.extensionConnection.create({ data: { profileId: p.profileId, label: "Chrome", tokenHash: "h", tokenHint: "abcd" } });
    await revokeApplicationConsent(p.userId, p.profileId, "browser_extension", META);
    expect(await hasApplicationConsent(p.userId, p.profileId, "browser_extension")).toBe(false);
    expect(await prisma.extensionConnection.count()).toBe(0);
  });

  it("a exportação traz as candidaturas legíveis, sem segredos", async () => {
    const app = await ready(p);
    await syncForm(p.userId, await ownedApplication(p.userId, app.id), [{ id: "q", label: "Por que você quer esta vaga?", type: "LONG_TEXT", options: [], required: true }]);
    const [key] = await draftableKeys(app.id);
    await answerQuestion(p.userId, app.id, { key: key!, values: ["Gosto do produto."], remember: false }, META);
    await prisma.extensionConnection.create({ data: { profileId: p.profileId, label: "Chrome", tokenHash: "segredo-do-token", tokenHint: "abcd" } });
    await markAlreadySent(p.userId, app.id, null, META);
    const text = JSON.stringify(await exportedAccount(p.userId));
    expect(text).toContain("Gosto do produto.");
    expect(text).toContain("Por que você quer esta vaga?");
    expect(text).not.toContain("segredo-do-token");
    expect(text).not.toContain("answerEnc");
    expect(text).not.toMatch(/"v1\.[0-9a-f]{8}\./);
  });

  it("excluir o perfil ou a conta apaga os arquivos das candidaturas", async () => {
    const second = await setupPerson({ userId: p.userId, label: "Segundo perfil" });
    for (const who of [p, second]) {
      const app = await ready(who);
      await markAlreadySent(who.userId, app.id, null, META);
    }
    const files = await prisma.applicationFile.findMany();
    expect(files.map((f) => existsSync(storedFilePath(f.storageKey)))).toEqual([true, true]);
    await deleteProfile(p.userId, second.profileId, META);
    expect(existsSync(storedFilePath(files.find((f) => f.profileId === second.profileId)!.storageKey))).toBe(false);
    const gone = await deleteAccount(p.userId, PASSWORD, "EXCLUIR", META);
    expect(gone.ok).toBe(true);
    expect(files.map((f) => existsSync(storedFilePath(f.storageKey)))).toEqual([false, false]);
  });

  it("a limpeza não toca no que foi enviado nem no que acabou de ser gravado", async () => {
    const app = await ready(p);
    await markAlreadySent(p.userId, app.id, null, META);
    await prisma.applicationFile.updateMany({ data: { createdAt: new Date(Date.now() - 3 * DAY) } });
    expect(await deleteUnusedFiles({ olderThan: new Date() })).toBe(0);
    await prisma.applicationSubmission.deleteMany();
    expect(await deleteUnusedFiles({ olderThan: new Date(Date.now() - 4 * DAY) })).toBe(0);
    expect(await deleteUnusedFiles({ olderThan: new Date() })).toBe(1);
  });
});
