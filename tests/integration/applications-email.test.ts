import { rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { hasApplicationConsent } from "@/modules/applications/consent";
import { connectEmailSender, createEmailSender, getEmailSender, removeEmailSender, sendDueEmails, sendTestEmail } from "@/modules/applications/email/service";
import { loadEmailDraft, resetEmailDraft, saveEmailDraft, switchChannel } from "@/modules/applications/email/draft";
import { createApplication, getApplication, ownedApplication, setDocuments } from "@/modules/applications/service";
import { approveApplications } from "@/modules/applications/submissions";
import { fakeGoogle, googleFetch, SCRIPT_URL, type FakeGoogle } from "../apps-script";
import { makeJob, makeLetter, openLimits, setupPerson, type Person } from "./applications-fixture";
import { META, resetDatabase, storedFilePath } from "./helpers";

/** Candidatura por e-mail de ponta a ponta, com o script de verdade numa conta do Google simulada. */

const AD = "Vaga para pessoa desenvolvedora. Envie seu currículo para vagas@empresabeta.example com o assunto “Vaga Python - Seu nome”.";

let p: Person;
let google: FakeGoogle;

async function connectGoogle(who: Person, opts?: Parameters<typeof googleFetch>[1]) {
  google = fakeGoogle(await createEmailSender(who.userId, who.profileId, { consent: true }, META));
  vi.stubGlobal("fetch", googleFetch(google, opts));
  await connectEmailSender(who.userId, who.profileId, `${SCRIPT_URL}?x=1`, META);
}

async function emailJob(who: Person = p, over: Parameters<typeof makeJob>[1] = {}) {
  const { match } = await makeJob(who.profileId, { url: "https://empresabeta.example/vagas/1", source: "link", description: AD, title: "Pessoa Desenvolvedora Python", ...over });
  const { id } = await createApplication(who.userId, who.profileId, match.id, META);
  await setDocuments(who.userId, id, { resumeId: who.resumeId, coverLetterId: null }, META);
  return { id, matchId: match.id };
}

const send = () => sendDueEmails({ deadline: Date.now() + 120_000, meta: META });
const submissionOf = (id: string) => prisma.applicationSubmission.findFirstOrThrow({ where: { applicationId: id }, orderBy: { createdAt: "desc" } });

beforeEach(async () => {
  await resetDatabase();
  p = await setupPerson();
  await openLimits(p.profileId);
});
afterEach(() => vi.unstubAllGlobals());

describe("conectar o Gmail", () => {
  it("o segredo só existe no script; o endereço precisa ser de um App da Web do Google", async () => {
    await expect(createEmailSender(p.userId, p.profileId, { consent: false }, META)).rejects.toThrow("marque a autorização");
    const script = await createEmailSender(p.userId, p.profileId, { consent: true }, META);
    const secret = /FAROL_SEGREDO = "([^"]+)"/.exec(script)![1]!;
    expect((await getEmailSender(p.profileId))!.secretEnc).not.toContain(secret);
    await expect(connectEmailSender(p.userId, p.profileId, "https://exemplo.com/macros/s/abc/exec", META)).rejects.toThrow("termina em /exec");
    vi.stubGlobal("fetch", async () => new Response("<html>Página do Google</html>"));
    await expect(connectEmailSender(p.userId, p.profileId, SCRIPT_URL, META)).rejects.toThrow("não respondeu como o script");
    expect(await getEmailSender(p.profileId)).toMatchObject({ status: "error" });
    vi.stubGlobal("fetch", googleFetch(fakeGoogle(script)));
    expect(await connectEmailSender(p.userId, p.profileId, SCRIPT_URL, META)).toEqual({ remaining: 100 });
    expect(await getEmailSender(p.profileId)).toMatchObject({ status: "ok", remainingQuota: 100 });
  });

  it("trocar o script invalida o antigo", async () => {
    await connectGoogle(p);
    await createEmailSender(p.userId, p.profileId, { consent: true }, META);
    await expect(connectEmailSender(p.userId, p.profileId, SCRIPT_URL, META)).rejects.toThrow("não reconheceu a assinatura");
  });

  it("o teste vai para o e-mail da própria pessoa", async () => {
    await connectGoogle(p);
    expect(await sendTestEmail(p.userId, p.profileId, META)).toBe("ana.contato@example.com");
    expect(google.sent).toMatchObject([{ to: "ana.contato@example.com", subject: "Farol: teste de envio" }]);
  });

  it("desligar revoga a autorização, apaga o segredo e cancela a fila", async () => {
    await connectGoogle(p);
    const { id } = await emailJob();
    await approveApplications(p.userId, [id], META);
    await removeEmailSender(p.userId, p.profileId, META);
    expect(await getEmailSender(p.profileId)).toBeNull();
    expect(await hasApplicationConsent(p.userId, p.profileId, "email_sending")).toBe(false);
    expect(await submissionOf(id)).toMatchObject({ status: "CANCELED" });
    expect(await send()).toMatchObject({ sent: 0 });
    expect(google.sent).toEqual([]);
  });
});

describe("texto do e-mail", () => {
  it("usa o endereço e o assunto do anúncio e acompanha a carta até a pessoa editar", async () => {
    const { id, matchId } = await emailJob();
    const draft = async () => loadEmailDraft(p.userId, await ownedApplication(p.userId, id));
    expect(await getApplication(p.userId, id)).toMatchObject({ channel: "EMAIL" });
    expect(await draft()).toMatchObject({ to: "vagas@empresabeta.example", subject: "Vaga Python - Ana Beatriz Teste" });
    expect((await draft())!.body).toContain("Meu currículo segue em anexo");
    const letter = await makeLetter(p.profileId, matchId);
    await setDocuments(p.userId, id, { resumeId: p.resumeId, coverLetterId: letter.id }, META);
    expect((await draft())!.body).toBe(letter.body);
    await saveEmailDraft(p.userId, id, { to: "RH@empresabeta.example ", subject: "Meu assunto\r\nBcc: outro@example.com", body: "Texto meu." }, META);
    expect(await draft()).toMatchObject({ to: "rh@empresabeta.example", subject: "Meu assunto Bcc: outro@example.com", body: "Texto meu." });
    await expect(saveEmailDraft(p.userId, id, { to: "a@b.com,c@d.com", subject: "x", body: "y" }, META)).rejects.toThrow("endereço");
    await resetEmailDraft(p.userId, id, META);
    expect((await draft())!.body).toBe(letter.body);
    await switchChannel(p.userId, id, { channel: "SITE" }, META);
    expect(await draft()).toBeNull();
    await switchChannel(p.userId, id, { channel: "EMAIL", to: "jobs@empresabeta.example" }, META);
    expect(await draft()).toMatchObject({ to: "jobs@empresabeta.example" });
  });
});

describe("envio", () => {
  it("envia só o que foi aprovado, uma vez, com o currículo em anexo e o registro completo", async () => {
    const { id } = await emailJob();
    expect((await approveApplications(p.userId, [id], META)).refused[0]!.reason).toContain("Conecte o seu Gmail");
    await connectGoogle(p);
    expect(await send()).toMatchObject({ sent: 0 });
    expect((await approveApplications(p.userId, [id], META)).approved).toMatchObject([{ method: "EMAIL" }]);
    expect(await send()).toMatchObject({ sent: 1, failed: 0, uncertain: 0 });
    expect(await send()).toMatchObject({ sent: 0 });

    expect(google.sent).toHaveLength(1);
    const [mail] = google.sent;
    expect(mail).toMatchObject({ to: "vagas@empresabeta.example", subject: "Vaga Python - Ana Beatriz Teste", options: { name: "Ana Beatriz Teste", replyTo: "ana.contato@example.com" } });
    expect(mail!.options.attachments.map((a) => [a.name, a.type])).toEqual([["Curriculo-Ana-Beatriz-Teste.pdf", "application/pdf"]]);
    expect(mail!.options.attachments[0]!.data.subarray(0, 5).toString()).toBe("%PDF-");

    const app = await getApplication(p.userId, id);
    expect(app.stage).toBe("SENT");
    expect(app.submissions[0]).toMatchObject({ status: "SENT", evidence: "mail_service", email: { to: "vagas@empresabeta.example" } });
    expect(await getEmailSender(p.profileId)).toMatchObject({ sentCount: 1, remainingQuota: 99 });
  });

  it("resposta perdida: repete com o mesmo número e o e-mail sai uma vez só", async () => {
    let drops = 1;
    await connectGoogle(p);
    vi.stubGlobal("fetch", googleFetch(google, { dropReply: () => drops-- > 0 }));
    const { id } = await emailJob();
    await approveApplications(p.userId, [id], META);
    expect(await send()).toMatchObject({ sent: 1, uncertain: 0 });
    expect(google.sent).toHaveLength(1);
  });

  it("sem confirmação nenhuma, fica incerto e não repete", async () => {
    await connectGoogle(p);
    vi.stubGlobal("fetch", googleFetch(google, { dropReply: () => true }));
    const { id } = await emailJob();
    await approveApplications(p.userId, [id], META);
    expect(await send()).toMatchObject({ uncertain: 1 });
    expect(await submissionOf(id)).toMatchObject({ status: "UNCERTAIN" });
    expect(await send()).toMatchObject({ sent: 0, uncertain: 0 });
    expect(google.sent).toHaveLength(1);
  });

  it("falha antes de falar com o Google é erro, e não dúvida: nada saiu", async () => {
    await connectGoogle(p);
    const { id } = await emailJob();
    await approveApplications(p.userId, [id], META);
    const file = await prisma.applicationFile.findFirstOrThrow({ where: { profileId: p.profileId } });
    rmSync(storedFilePath(file.storageKey));
    expect(await send()).toMatchObject({ failed: 1, uncertain: 0 });
    expect(await submissionOf(id)).toMatchObject({ status: "FAILED", error: "Houve uma falha ao montar o e-mail e nada foi enviado. Aprove de novo." });
    expect(google.sent).toEqual([]);
  });

  it("sem a autorização, o aprovado sai da fila; sem a conexão, espera por ela", async () => {
    await connectGoogle(p);
    const { id } = await emailJob();
    await approveApplications(p.userId, [id], META);
    await prisma.emailSender.updateMany({ data: { status: "pending" } });
    expect(await send()).toMatchObject({ waiting: 1 });
    expect((await submissionOf(id)).error).toContain("não está conectado");
    await prisma.emailSender.updateMany({ data: { status: "ok" } });
    await prisma.consent.updateMany({ where: { kind: "email_sending" }, data: { revokedAt: new Date() } });
    expect(await send()).toMatchObject({ skipped: 1 });
    expect(await submissionOf(id)).toMatchObject({ status: "CANCELED", error: "A autorização de envio por e-mail foi revogada." });
    expect(google.sent).toEqual([]);
  });

  it("limite do Google espera; recusa do Google é erro", async () => {
    await connectGoogle(p);
    const a = await emailJob();
    google.quota = 0;
    await approveApplications(p.userId, [a.id], META);
    expect(await send()).toMatchObject({ waiting: 1, sent: 0 });
    const queued = await submissionOf(a.id);
    expect(queued.status).toBe("QUEUED");
    expect(queued.notBefore!.getTime()).toBeGreaterThan(Date.now() + 11 * 3_600_000);

    google.quota = 100;
    google.fail = "Endereço de e-mail inválido: vagas@empresabeta.example";
    await prisma.applicationSubmission.updateMany({ data: { notBefore: null } });
    expect(await send()).toMatchObject({ failed: 1 });
    expect(await submissionOf(a.id)).toMatchObject({ status: "FAILED" });
    expect((await submissionOf(a.id)).error).toContain("Endereço de e-mail inválido");
    expect((await getEmailSender(p.profileId))!.lastError).toContain("inválido");
    // Erro do Google não deixa rastro que impeça uma nova aprovação.
    google.fail = null;
    await approveApplications(p.userId, [a.id], META);
    expect(await send()).toMatchObject({ sent: 1 });
  });

  it("respeita o limite do dia e o horário permitido", async () => {
    await connectGoogle(p);
    await openLimits(p.profileId, { dailyLimit: 1 });
    const [a, b] = [await emailJob(), await emailJob()];
    await approveApplications(p.userId, [a.id, b.id], META);
    expect(await send()).toMatchObject({ sent: 1, waiting: 1 });
    expect(google.sent).toHaveLength(1);
    const waiting = await prisma.applicationSubmission.findFirstOrThrow({ where: { status: "QUEUED" } });
    expect(waiting.error).toContain("por dia atingido");
  });
});
