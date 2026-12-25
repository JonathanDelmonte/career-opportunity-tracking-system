import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { setAdapterForTests } from "@/modules/ai/adapters";
import { grantAiConsent } from "@/modules/ai/consent";
import { saveAiCredential } from "@/modules/ai/credentials";
import { finishAutomatic, runAutomation } from "@/modules/applications/automation";
import { automationRequirements, automationSchema, blockCompany, limitsSchema, saveAutomation, saveLimits } from "@/modules/applications/configure";
import { hasApplicationConsent, revokeApplicationConsent } from "@/modules/applications/consent";
import { connectEmailSender, createEmailSender, sendDueEmails } from "@/modules/applications/email/service";
import { changeStage, setDocuments } from "@/modules/applications/service";
import { applicationSettings, defaultCriteria } from "@/modules/applications/settings";
import { approveApplications } from "@/modules/applications/submissions";
import { applicationsAfterAi, applicationsBeforeAi } from "@/modules/applications/tick";
import { saveGuardian } from "@/modules/profiles/profile-service";
import { fakeGoogle, googleFetch, SCRIPT_URL, type FakeGoogle } from "../apps-script";
import { makeJob, makeLetter, openLimits, setupPerson, type Person } from "./applications-fixture";
import { META, resetDatabase } from "./helpers";

/** Modo automático: escolhe pelas regras da pessoa, prepara e para na aprovação. */

let p: Person;
const deadline = () => Date.now() + 200_000;

async function withAi(who: Person) {
  await saveAiCredential(who.userId, "groq", `gsk_${"t".repeat(40)}`, { plan: "free" }, { status: "ok" });
  await grantAiConsent(who.userId, who.profileId, META);
}

const input = (criteria: object = {}, over: object = {}) =>
  automationSchema.parse({ enabled: true, dailyMax: 5, operationMax: 3, coverLetter: true, sendEmail: false, criteria: { ...defaultCriteria(), minScore: 75, ...criteria }, ...over });

const turnOn = (criteria: object = {}, over: object = {}) => saveAutomation(p.userId, p.profileId, input(criteria, over), { consent: true }, META);

/** Os documentos ficaram prontos: como se a IA tivesse terminado. */
async function finishDocuments(applicationId: string, opts: { letter?: boolean } = {}) {
  const app = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
  await prisma.aiTask.updateMany({ where: { matchId: app.matchId }, data: { status: "DONE" } });
  const resume = await prisma.resume.create({ data: { profileId: app.profileId, title: `Para ${app.company} ${applicationId.slice(-4)}`, kind: "TAILORED", language: "pt-BR", template: "CLASSIC", config: {}, matchId: app.matchId } });
  const letter = opts.letter === false ? null : await makeLetter(app.profileId, app.matchId);
  await prisma.application.update({ where: { id: applicationId }, data: { resumeId: resume.id, coverLetterId: letter?.id ?? null, stage: "RESUME_READY" } });
}

const run = () => runAutomation({ deadline: deadline(), meta: META });
const finish = () => finishAutomatic({ now: new Date(), deadline: deadline(), meta: META });

beforeEach(async () => {
  await resetDatabase();
  p = await setupPerson();
  await openLimits(p.profileId);
  // Sem rede: as perguntas do Greenhouse são melhor esforço.
  vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  setAdapterForTests("groq", null);
});

describe("ligar", () => {
  it("precisa da IA, do currículo e da autorização da pessoa", async () => {
    await expect(turnOn()).rejects.toThrow("nota de compatibilidade da IA");
    expect(await automationRequirements(p.userId, p.profileId)).toEqual({ ai: false, resume: true, operations: false, email: false });
    await withAi(p);
    await expect(saveAutomation(p.userId, p.profileId, input(), { consent: false }, META)).rejects.toThrow("marque a autorização");
    await turnOn({ blockedCompanies: ["Empresa Ruim", "empresa ruim"] });
    const s = await applicationSettings(p.profileId);
    expect(s).toMatchObject({ autoEnabled: true, autoDailyMax: 5 });
    expect(s.criteria.blockedCompanies).toEqual(["Empresa Ruim"]);
    await blockCompany(p.userId, p.profileId, "Outra Empresa", META);
    expect((await applicationSettings(p.profileId)).criteria.blockedCompanies).toEqual(["Empresa Ruim", "Outra Empresa"]);
    // Salvar os limites não mexe no modo automático.
    await saveLimits(p.userId, p.profileId, limitsSchema.parse({ ...s, minIntervalMinutes: 5 }), META);
    expect(await applicationSettings(p.profileId)).toMatchObject({ autoEnabled: true, minIntervalMinutes: 5 });
    await revokeApplicationConsent(p.userId, p.profileId, "automation", META);
    expect(await applicationSettings(p.profileId)).toMatchObject({ autoEnabled: false });
    expect(await hasApplicationConsent(p.userId, p.profileId, "automation")).toBe(false);
  });

  it("recusa critérios incompletos", () => {
    expect(automationSchema.safeParse({ ...input(), criteria: { ...input().criteria, salaryMin: 5000, salaryCurrency: null, salaryPeriod: null } }).error?.issues.map((i) => i.path.join("."))).toEqual(["criteria.salaryCurrency", "criteria.salaryPeriod"]);
    expect(automationSchema.safeParse({ ...input(), criteria: { ...input().criteria, minScore: 120 } }).success).toBe(false);
    expect(limitsSchema.safeParse({ dailyLimit: 10, weeklyLimit: 5, sourceDailyLimit: 5, operationDailyLimit: 5, minIntervalMinutes: 2, maxErrors: 3, weekdays: [1], windowStart: 480, windowEnd: 1200, timeZone: "America/Sao_Paulo", formAutoSubmit: false }).error?.issues[0]!.path).toEqual(["weeklyLimit"]);
  });
});

describe("escolher", () => {
  it("só as vagas dentro dos critérios, e para na aprovação da pessoa", async () => {
    await withAi(p);
    await turnOn({ blockedCompanies: ["Empresa Ruim"] });
    const good = await makeJob(p.profileId, { title: "Boa vaga", aiScore: 90 });
    await makeJob(p.profileId, { title: "Nota baixa", aiScore: 60 });
    await makeJob(p.profileId, { title: "Sem análise", aiScore: null });
    await makeJob(p.profileId, { title: "Sem elegibilidade", aiScore: 95, company: "Empresa Delta", remoteScope: ["US"] });
    await makeJob(p.profileId, { title: "Bloqueada", aiScore: 95, company: "Empresa Ruim S.A." });
    await makeJob(p.profileId, { title: "Ignorada", aiScore: 95, status: "DISCARDED" });
    await makeJob(p.profileId, { title: "No LinkedIn", aiScore: 95, url: "https://www.linkedin.com/jobs/view/4099999998/", source: "email", company: "Empresa Gama" });
    await makeJob(p.profileId, { title: "Boa vaga", aiScore: 88, company: "Empresa Beta" });

    expect(await run()).toMatchObject({ profiles: 1, prepared: 1 });
    const [app] = await prisma.application.findMany();
    expect(app).toMatchObject({ matchId: good.match.id, origin: "AUTO", stage: "SELECTED" });
    expect((await prisma.aiTask.findMany({ where: { matchId: good.match.id } })).map((t) => [t.type, t.origin]).sort()).toEqual([
      ["COVER_LETTER", "AUTO"],
      ["TAILORED_RESUME", "AUTO"],
    ]);
    // Enquanto a IA trabalha, nada avança.
    expect(await finish()).toEqual({ ready: 0, queued: 0 });
    await finishDocuments(app!.id);
    expect(await finish()).toEqual({ ready: 1, queued: 0 });
    expect(await prisma.application.findUniqueOrThrow({ where: { id: app!.id } })).toMatchObject({ stage: "AWAITING_APPROVAL" });
    expect(await prisma.applicationSubmission.count()).toBe(0);
    expect(await prisma.notification.findFirstOrThrow({ where: { type: "application" } })).toMatchObject({ title: "Candidatura pronta para aprovar", link: `/candidaturas/${app!.id}` });
    // A rodada seguinte não repete a vaga.
    expect(await run()).toMatchObject({ prepared: 0 });
  });

  it("usa a elegibilidade com os dados atuais do perfil, sem ninguém ter aberto a lista", async () => {
    await withAi(p);
    await turnOn();
    // Só para quem pode trabalhar nos EUA: uma cidadania nova muda a resposta.
    await makeJob(p.profileId, { aiScore: 95, remoteScope: ["US"] });
    expect(await run()).toMatchObject({ prepared: 0 });
    await prisma.nationality.create({ data: { profileId: p.profileId, countryCode: "US" } });
    await prisma.personalInformation.update({ where: { profileId: p.profileId }, data: { countryOfResidence: "US" } });
    expect(await run()).toMatchObject({ prepared: 1 });
  });

  it("respeita o máximo por dia e por operação", async () => {
    await withAi(p);
    await turnOn({}, { dailyMax: 3, operationMax: 2 });
    for (let i = 0; i < 4; i++) await makeJob(p.profileId, { title: `Op1 vaga ${i}`, company: `Empresa ${i}`, aiScore: 90 - i, operationIds: ["op1"] });
    for (let i = 0; i < 3; i++) await makeJob(p.profileId, { title: `Op2 vaga ${i}`, company: `Outra ${i}`, aiScore: 80 - i, operationIds: ["op2"] });
    expect(await run()).toMatchObject({ prepared: 3 });
    const apps = await prisma.application.findMany({ select: { operationIds: true } });
    expect(apps.filter((a) => a.operationIds.includes("op1"))).toHaveLength(2);
    expect(apps.filter((a) => a.operationIds.includes("op2"))).toHaveLength(1);
    expect(await run()).toMatchObject({ prepared: 0 });
  });

  it("em pausa ou sem autorização, não prepara nada", async () => {
    await withAi(p);
    await turnOn();
    await makeJob(p.profileId, { aiScore: 90 });
    await prisma.applicationSettings.update({ where: { profileId: p.profileId }, data: { pausedAt: new Date() } });
    expect(await run()).toMatchObject({ profiles: 0, prepared: 0 });
    await prisma.applicationSettings.update({ where: { profileId: p.profileId }, data: { pausedAt: null } });
    await prisma.consent.updateMany({ where: { kind: "automation" }, data: { revokedAt: new Date() } });
    expect(await run()).toMatchObject({ profiles: 0, prepared: 0 });
  });

  it("se a IA não gerar o currículo, usa o principal e avisa", async () => {
    await withAi(p);
    await turnOn();
    await makeJob(p.profileId, { aiScore: 90 });
    await run();
    await prisma.aiTask.updateMany({ data: { status: "FAILED", error: "sem cota" } });
    expect(await finish()).toEqual({ ready: 1, queued: 0 });
    expect(await prisma.application.findFirstOrThrow()).toMatchObject({ stage: "AWAITING_APPROVAL", resumeId: p.resumeId });
    const event = await prisma.applicationEvent.findFirstOrThrow({ where: { toStage: "AWAITING_APPROVAL" } });
    expect(event.summary).toContain("ficou o seu currículo principal");
  });

  it("trazida de volta para a preparação, a candidatura não volta sozinha para a aprovação", async () => {
    await withAi(p);
    await turnOn();
    await makeJob(p.profileId, { aiScore: 90 });
    await run();
    const app = await prisma.application.findFirstOrThrow();
    await finishDocuments(app.id);
    expect(await finish()).toEqual({ ready: 1, queued: 0 });
    await changeStage(p.userId, app.id, "RESUME_READY", META);
    expect(await finish()).toEqual({ ready: 0, queued: 0 });
    expect(await prisma.application.findFirstOrThrow()).toMatchObject({ stage: "RESUME_READY" });
  });
});

describe("e-mail sem confirmação", () => {
  let google: FakeGoogle;
  const AD = "Envie seu currículo para vagas@empresabeta.example.";

  async function ready(who: Person) {
    google = fakeGoogle(await createEmailSender(who.userId, who.profileId, { consent: true }, META));
    vi.stubGlobal("fetch", googleFetch(google));
    await connectEmailSender(who.userId, who.profileId, SCRIPT_URL, META);
    await makeJob(who.profileId, { url: "https://empresabeta.example/vagas/9", source: "link", description: AD, aiScore: 92 });
  }

  it("só com a opção ligada: prepara, aprova pela regra e envia", async () => {
    await withAi(p);
    await turnOn({}, { sendEmail: true });
    await ready(p);
    await run();
    const app = await prisma.application.findFirstOrThrow();
    expect(app.channel).toBe("EMAIL");
    await finishDocuments(app.id);
    expect(await finish()).toEqual({ ready: 0, queued: 1 });
    expect(await prisma.applicationSubmission.findFirstOrThrow()).toMatchObject({ status: "QUEUED", approvedBy: "RULE" });
    expect(await sendDueEmails({ deadline: deadline(), meta: META })).toMatchObject({ sent: 1 });
    expect(google.sent).toHaveLength(1);
    expect(await prisma.applicationEvent.findFirstOrThrow({ where: { kind: "sent" } })).toMatchObject({ actor: "AUTOMATION" });
  });

  /** Vaga por e-mail já aprovada pela regra, esperando a vez de sair. */
  async function queuedByRule(over: object = {}) {
    await withAi(p);
    await turnOn({}, { sendEmail: true, ...over });
    await ready(p);
    await run();
    const app = await prisma.application.findFirstOrThrow();
    await finishDocuments(app.id);
    expect(await finish()).toEqual({ ready: 0, queued: 1 });
    return app.id;
  }
  const send = () => sendDueEmails({ deadline: deadline(), meta: META });
  const latest = () => prisma.applicationSubmission.findFirstOrThrow({ orderBy: { createdAt: "desc" } });
  const lastNote = (id: string) => prisma.applicationEvent.findFirstOrThrow({ where: { applicationId: id, kind: "queue" }, orderBy: { createdAt: "desc" } });

  it("desligar tira da fila o que entrou pela regra; o que a pessoa aprovou continua", async () => {
    const id = await queuedByRule();
    expect(await turnOn({ minScore: 80 }, { sendEmail: true })).toBe(0);
    expect(await latest()).toMatchObject({ status: "QUEUED" });
    expect(await turnOn({}, { sendEmail: false })).toBe(1);
    expect(await latest()).toMatchObject({ status: "CANCELED", error: "O envio sem confirmação foi desligado." });
    expect((await lastNote(id)).summary).toContain("saiu da fila e espera a sua aprovação");
    expect(await prisma.application.findUniqueOrThrow({ where: { id } })).toMatchObject({ stage: "AWAITING_APPROVAL" });
    expect(await send()).toMatchObject({ sent: 0 });
    // Aprovada pela pessoa, sai mesmo com o modo automático desligado.
    await approveApplications(p.userId, [id], META);
    expect(await turnOn({}, { enabled: false })).toBe(0);
    expect(await send()).toMatchObject({ sent: 1 });
    expect(google.sent).toHaveLength(1);
  });

  it("revogar a autorização do modo automático também esvazia a fila dele", async () => {
    await queuedByRule();
    await revokeApplicationConsent(p.userId, p.profileId, "automation", META);
    expect(await latest()).toMatchObject({ status: "CANCELED" });
    expect(await send()).toMatchObject({ sent: 0 });
    expect(google.sent).toEqual([]);
  });

  it("na hora de sair, os critérios são conferidos de novo: a empresa pode ter sido bloqueada", async () => {
    const id = await queuedByRule();
    await blockCompany(p.userId, p.profileId, "Empresa Beta", META);
    expect(await send()).toMatchObject({ sent: 0, skipped: 1 });
    expect(await latest()).toMatchObject({ status: "CANCELED", error: "A vaga não atende mais aos seus critérios (empresa bloqueada)." });
    expect((await lastNote(id)).summary).toContain("espera a sua aprovação");
    expect(google.sent).toEqual([]);
  });

  it("candidatura em que a pessoa mexeu, ou com os envios em pausa, espera a aprovação dela", async () => {
    await withAi(p);
    await turnOn({}, { sendEmail: true, coverLetter: false });
    await ready(p);
    await run();
    const touched = await prisma.application.findFirstOrThrow();
    await prisma.aiTask.updateMany({ data: { status: "DONE" } });
    await setDocuments(p.userId, touched.id, { resumeId: p.resumeId, coverLetterId: null }, META);
    expect(await finish()).toEqual({ ready: 1, queued: 0 });

    await makeJob(p.profileId, { url: "https://empresagama.example/vagas/2", source: "link", description: AD, aiScore: 91, company: "Empresa Gama" });
    await run();
    const other = await prisma.application.findFirstOrThrow({ where: { id: { not: touched.id } } });
    await finishDocuments(other.id, { letter: false });
    await prisma.applicationSettings.update({ where: { profileId: p.profileId }, data: { pausedAt: new Date() } });
    expect(await finish()).toEqual({ ready: 1, queued: 0 });
    expect(await prisma.applicationSubmission.count()).toBe(0);
  });

  it("sem a carta pedida, ou com a opção desligada, espera a pessoa", async () => {
    await withAi(p);
    await turnOn({}, { sendEmail: true });
    await ready(p);
    await run();
    const app = await prisma.application.findFirstOrThrow();
    await finishDocuments(app.id, { letter: false });
    expect(await finish()).toEqual({ ready: 1, queued: 0 });
    expect(google.sent).toEqual([]);
  });

  it("nunca em perfil de menor de idade, mesmo com o responsável autorizando", async () => {
    const birth = new Date();
    birth.setUTCFullYear(birth.getUTCFullYear() - 17);
    const teen = await setupPerson({ email: "jovem@example.com", birthDate: birth.toISOString().slice(0, 10) });
    await saveGuardian(teen.userId, teen.profileId, { guardianName: "Responsável Teste", guardianContact: null, consent: true }, META);
    await openLimits(teen.profileId);
    await withAi(teen);
    // Aos 17 anos toda vaga tem condições a cumprir: sem aceitá-las, nenhuma seria escolhida.
    await saveAutomation(teen.userId, teen.profileId, input({ includeConditional: true }, { sendEmail: true }), { consent: true }, META);
    await ready(teen);
    await run();
    const app = await prisma.application.findFirstOrThrow({ where: { profileId: teen.profileId } });
    await finishDocuments(app.id);
    expect(await finish()).toEqual({ ready: 1, queued: 0 });
    expect(await prisma.applicationSubmission.count()).toBe(0);
  });
});

describe("rodada do agendador", () => {
  it("junta prazos, lembretes, preparação e envio", async () => {
    await withAi(p);
    await turnOn();
    await makeJob(p.profileId, { aiScore: 90 });
    expect(await applicationsBeforeAi({ deadline: deadline() })).toEqual({ prepared: 1, reminders: 0, expired: 0 });
    const app = await prisma.application.findFirstOrThrow();
    await finishDocuments(app.id);
    expect(await applicationsAfterAi({ deadline: deadline() })).toEqual({ ready: 1, emails: 0 });
  });
});
