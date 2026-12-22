import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/extensao/[acao]/route";
import { prisma } from "@/lib/db";
import { setAdapterForTests } from "@/modules/ai/adapters";
import { grantAiConsent } from "@/modules/ai/consent";
import { saveAiCredential } from "@/modules/ai/credentials";
import { revokeApplicationConsent } from "@/modules/applications/consent";
import { CONNECTIONS_MAX, connectExtension, disconnectExtension, listConnections } from "@/modules/applications/extension/connections";
import { sha256Buffer } from "@/modules/applications/files";
import { changeStage, createApplication, getApplication, setDocuments } from "@/modules/applications/service";
import { approveApplications, claimSend } from "@/modules/applications/submissions";
import { acceptPrivacyPolicy, PRIVACY_POLICY_VERSION } from "@/modules/auth/consent";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { makeJob, makeLetter, openLimits, setupPerson, type Person } from "./applications-fixture";
import { META, personalInput, resetDatabase } from "./helpers";

/** API da extensão pela rota HTTP de verdade, com o código de conexão no cabeçalho. */

vi.mock("@/modules/audit/request-meta", () => ({ requestMeta: async () => ({ ipAddress: "203.0.113.10", userAgent: "vitest/extension" }) }));

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const JOB = "https://job-boards.greenhouse.io/empresabeta/jobs/4000001";
/** PNG de 1×1, para o registro da página de confirmação. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

let p: Person;
let token: string;

const connect = (who: Person, consent = true) => connectExtension(who.userId, who.profileId, { consent }, { ipAddress: null, userAgent: CHROME });

async function call(action: string, body: unknown, opts: { token?: string | null; raw?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", "x-farol-extension": "1.0.0" };
  const auth = opts.token === undefined ? token : opts.token;
  if (auth) headers.authorization = `Bearer ${auth}`;
  const res = await POST(new Request(`http://localhost/api/v1/extensao/${action}`, { method: "POST", headers, body: opts.raw ?? JSON.stringify(body) }), { params: Promise.resolve({ acao: action }) });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- resposta livre da rota, conferida nos testes
  return { status: res.status, body: (await res.json()) as any };
}

const FIELDS = [
  { id: "first_name", name: "first_name", label: "First Name", type: "TEXT", required: true },
  { id: "last_name", name: "last_name", label: "Last Name", type: "TEXT", required: true },
  { id: "email", name: "email", label: "Email", type: "TEXT", required: true },
  { id: "resume", name: "resume", label: "Resume/CV", type: "FILE", required: true },
  { id: "cover_letter", name: "cover_letter", label: "Cover Letter", type: "FILE", required: false },
  { id: "question_1", label: "What is the best project you have worked on?", type: "LONG_TEXT", required: true },
  { id: "question_2", label: "Gender", type: "SELECT", options: ["Male", "Female", "Decline to self-identify"], required: false },
];

/** Vaga com candidatura e currículo, na página de um formulário conhecido. */
async function ready(over: Parameters<typeof makeJob>[1] = {}) {
  const { match, opportunity } = await makeJob(p.profileId, over);
  const { id } = await createApplication(p.userId, p.profileId, match.id, META);
  await setDocuments(p.userId, id, { resumeId: p.resumeId, coverLetterId: null }, META);
  return { id, matchId: match.id, url: opportunity.url };
}

beforeEach(async () => {
  await resetDatabase();
  p = await setupPerson();
  await acceptPrivacyPolicy(p.userId, META);
  await openLimits(p.profileId);
  token = await connect(p);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setAdapterForTests("groq", null);
});

describe("conexão", () => {
  it("exige autorização, guarda só a impressão do código e limita os navegadores", async () => {
    const other = await setupPerson({ email: "outra@example.com" });
    await expect(connect(other, false)).rejects.toThrow("marque a autorização");
    expect(token).toMatch(/^farol_ext_/);
    const [row] = await prisma.extensionConnection.findMany();
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row!.tokenHint).toBe(token.slice(-4));
    const [view] = await listConnections(p.profileId);
    expect(view).toMatchObject({ label: "Chrome no Windows" });
    expect(view).not.toHaveProperty("tokenHash");
    for (let i = 1; i < CONNECTIONS_MAX; i++) await connect(p);
    await expect(connect(p)).rejects.toThrow("limite é de 5");
  });

  it("menor de idade sem responsável não conecta", async () => {
    const birth = new Date();
    birth.setUTCFullYear(birth.getUTCFullYear() - 16);
    const teen = await setupPerson({ email: "jovem@example.com", birthDate: birth.toISOString().slice(0, 10) });
    await expect(connect(teen)).rejects.toThrow("responsável");
  });

  it("o código para de valer ao desconectar, ao revogar e quando a política muda", async () => {
    expect((await call("contexto", {})).status).toBe(200);
    await prisma.consent.updateMany({ where: { userId: p.userId, kind: "privacy_policy" }, data: { version: "2000-01-01" } });
    expect(await call("contexto", {})).toMatchObject({ status: 403, body: { code: "policy" } });
    await prisma.consent.updateMany({ where: { userId: p.userId, kind: "privacy_policy" }, data: { version: PRIVACY_POLICY_VERSION } });

    const [row] = await prisma.extensionConnection.findMany();
    const other = await setupPerson({ email: "outra@example.com" });
    expect(await disconnectExtension(other.userId, row!.id, META)).toBe(false);
    expect(await call("desconectar", {})).toMatchObject({ status: 200, body: { ok: true } });
    expect(await call("contexto", {})).toMatchObject({ status: 401, body: { code: "disconnected" } });

    token = await connect(p);
    await revokeApplicationConsent(p.userId, p.profileId, "browser_extension", META);
    expect((await call("contexto", {})).status).toBe(401);
  });

  it("recusa pedido sem código, ação desconhecida e corpo inválido", async () => {
    expect(await call("contexto", {}, { token: null })).toMatchObject({ status: 401, body: { code: "disconnected" } });
    expect(await call("contexto", {}, { token: "farol_ext_inventado" })).toMatchObject({ status: 401 });
    expect(await call("apagar-tudo", {})).toMatchObject({ status: 404, body: { code: "update" } });
    expect(await call("toString", {})).toMatchObject({ status: 404 });
    expect(await call("pagina", {}, { raw: "{" })).toMatchObject({ status: 400, body: { code: "invalid" } });
    expect(await call("pagina", { url: "não é um endereço" })).toMatchObject({ status: 400, body: { code: "invalid" } });
    expect(await call("pagina", {}, { raw: "x".repeat(4_300_001) })).toMatchObject({ status: 413 });
    const day = new Date(new Date().toISOString().slice(0, 10));
    const [row] = await prisma.extensionConnection.findMany();
    await prisma.sourceUsage.upsert({ where: { scope_day: { scope: `extension:${row!.id}`, day } }, create: { scope: `extension:${row!.id}`, day, requests: 4_000 }, update: { requests: 4_000 } });
    expect(await call("contexto", {})).toMatchObject({ status: 429, body: { code: "limit" } });
  });

  it("a conexão de um perfil não alcança as candidaturas de outro perfil da mesma conta", async () => {
    const second = await setupPerson({ userId: p.userId, label: "Outro perfil" });
    const { match, opportunity } = await makeJob(second.profileId);
    const { id } = await createApplication(p.userId, second.profileId, match.id, META);
    expect(await call("formulario", { application: id, url: opportunity.url, fields: FIELDS })).toMatchObject({ status: 404, body: { code: "not_found" } });
    expect(await call("arquivo", { application: id, kind: "resume" })).toMatchObject({ status: 404 });
    expect((await call("pagina", { url: opportunity.url })).body).toMatchObject({ application: null, suggestion: null });
  });
});

describe("página e preenchimento", () => {
  it("reconhece a vaga da página, cria a candidatura e devolve o que escrever", async () => {
    const { match } = await makeJob(p.profileId, { url: JOB, aiScore: 77 });
    const before = await call("pagina", { url: `${JOB}?gh_src=abc#app` });
    expect(before.body).toMatchObject({ site: { key: "greenhouse", mode: "fill" }, application: null, suggestion: { matchId: match.id, score: 77 } });

    const created = await call("candidatura", { url: JOB, matchId: match.id });
    expect(created.status).toBe(200);
    const { application, documents } = created.body;
    expect(application).toMatchObject({ open: true, approved: false, resumeId: null, stage: "Selecionada" });
    expect(documents.resumes.map((r: { id: string }) => r.id)).toEqual([p.resumeId]);
    // Clicar de novo não cria outra.
    expect((await call("candidatura", { url: JOB, matchId: match.id })).body.application.id).toBe(application.id);

    const letter = await makeLetter(p.profileId, match.id);
    const docs = await call("documentos", { application: application.id, resume: p.resumeId, letter: letter.id });
    expect(docs.body.application).toMatchObject({ resumeId: p.resumeId, letterId: letter.id });

    const form = await call("formulario", { application: application.id, url: JOB, fields: FIELDS });
    const by = Object.fromEntries(form.body.fields.map((f: { id: string }) => [f.id, f]));
    expect(by.first_name).toMatchObject({ status: "READY", values: ["Ana"] });
    expect(by.last_name).toMatchObject({ status: "READY", values: ["Beatriz Teste"] });
    expect(by.email).toMatchObject({ status: "READY", values: ["ana.contato@example.com"] });
    expect(by.resume).toMatchObject({ status: "READY", file: "resume", values: [] });
    expect(by.cover_letter).toMatchObject({ status: "READY", file: "letter" });
    expect(by.question_1).toMatchObject({ status: "PERSON", values: [] });
    expect(by.question_2).toMatchObject({ status: "SENSITIVE", values: [] });
    expect(form.body).toMatchObject({ pendingAi: 1, ai: false });

    // Ler o formulário de novo não repete a linha no histórico.
    await call("formulario", { application: application.id, url: JOB, fields: FIELDS });
    expect(await prisma.applicationEvent.count({ where: { applicationId: application.id, kind: "form" } })).toBe(1);

    const file = await call("arquivo", { application: application.id, kind: "resume" });
    const data = Buffer.from(file.body.data, "base64");
    expect(data.subarray(0, 5).toString()).toBe("%PDF-");
    expect(sha256Buffer(data)).toBe(file.body.sha256);
    expect(file.body.name).toBe("Curriculo-Ana-Beatriz-Teste.pdf");
    expect((await call("arquivo", { application: application.id, kind: "letter" })).body.name).toMatch(/^Carta-.*\.pdf$/);

    const answer = await call("resposta", { application: application.id, key: by.question_1.key, values: ["O sistema de estoque da Empresa Alfa."], remember: true });
    expect(answer.body).toEqual({ values: ["O sistema de estoque da Empresa Alfa."], remembered: true });
    const again = await call("formulario", { application: application.id, url: JOB, fields: FIELDS });
    expect(again.body.fields.find((f: { id: string }) => f.id === "question_1")).toMatchObject({ status: "READY", values: ["O sistema de estoque da Empresa Alfa."] });
  });

  it("vaga que veio de um agregador guarda o endereço do formulário", async () => {
    const app = await ready({ url: "https://remotive.com/remote-jobs/software-dev/pessoa-dev-123", source: "remotive" });
    const real = "https://jobs.ashbyhq.com/empresabeta/0f6f1c2a-1111-4222-8333-444455556666/application";
    expect((await call("pagina", { url: real })).body.application).toBeNull();
    await call("formulario", { application: app.id, url: `${real}?utm_source=remotive`, fields: FIELDS });
    expect((await call("pagina", { url: real })).body.application).toMatchObject({ id: app.id });
    expect(await getApplication(p.userId, app.id)).toMatchObject({ platform: "ashby" });
  });

  it("a aba já ligada a uma candidatura segue com ela, até abrir outra vaga conhecida", async () => {
    const first = await ready({ url: "https://remotive.com/remote-jobs/software-dev/pessoa-dev-123", source: "remotive" });
    const second = await ready({ url: JOB });
    const site = "https://carreiras.empresabeta.example/formulario";
    expect((await call("pagina", { url: site })).body.application).toBeNull();
    expect((await call("pagina", { url: site, application: first.id })).body).toMatchObject({ application: { id: first.id }, site: { mode: "fill", channel: "FORM" } });
    expect((await call("pagina", { url: JOB, application: first.id })).body.application.id).toBe(second.id);
    // A candidatura de outra pessoa não vale nem por aqui.
    const other = await setupPerson({ email: "outra@example.com" });
    await acceptPrivacyPolicy(other.userId, META);
    expect((await call("pagina", { url: site, application: first.id }, { token: await connect(other) })).status).toBe(404);
  });

  it("telefone e cidade vão também em partes, para os campos que sugerem opções", async () => {
    const app = await ready({ url: JOB });
    const form = await call("formulario", {
      application: app.id,
      url: JOB,
      fields: [
        { id: "phone", name: "phone", label: "Phone", type: "TEXT", required: true },
        { id: "candidate-location", label: "Location (City)", type: "TEXT", required: true },
        { id: "first_name", name: "first_name", label: "First Name", type: "TEXT", required: true },
      ],
    });
    const by = Object.fromEntries(form.body.fields.map((f: { id: string }) => [f.id, f]));
    expect(by.phone.hints.national).toMatch(/^\d{10,11}$/);
    expect(by.phone.values[0]).toMatch(/^\+55\d{10,11}$/);
    expect(by["candidate-location"].hints).toMatchObject({ city: "Belo Horizonte", region: ["MG", "Minas Gerais"], country: ["Brasil", "Brazil", "BRA", "BR"] });
    expect(by.first_name.hints).toBeNull();
  });

  it("no LinkedIn só mostra os textos para copiar", async () => {
    const app = await ready({ url: "https://www.linkedin.com/jobs/view/4099999999/", source: "email" });
    expect((await call("pagina", { url: "https://www.linkedin.com/jobs/view/4099999999/" })).body.site.mode).toBe("copy");
    expect(await call("formulario", { application: app.id, url: "https://www.linkedin.com/jobs/view/4099999999/", fields: FIELDS })).toMatchObject({ status: 403, body: { code: "blocked_site" } });
    const texts = await call("textos", { application: app.id });
    const contact = texts.body.groups.find((g: { title: string }) => g.title === "Contato");
    expect(contact.items).toContainEqual({ label: "E-mail", value: "ana.contato@example.com" });
  });

  it("registra uma página nova com o título lido na página", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("sem rede nos testes");
    });
    const res = await call("candidatura", { url: "https://empresagama.gupy.io/candidates/jobs/9000001/apply?jobBoardSource=x", title: "Analista de Suporte", company: "Empresa Gama" });
    expect(res.status).toBe(200);
    expect(res.body.application).toMatchObject({ title: "Analista de Suporte", company: "Empresa Gama", open: true });
    expect((await call("pagina", { url: "https://empresagama.gupy.io/jobs/9000001" })).body.application.id).toBe(res.body.application.id);
  });

  it("a IA rascunha o que falta, e o rascunho pede conferência", async () => {
    await saveAiCredential(p.userId, "groq", `gsk_${"t".repeat(40)}`, { plan: "free" }, { status: "ok" });
    await grantAiConsent(p.userId, p.profileId, META);
    let prompt = "";
    setAdapterForTests("groq", {
      async complete(req) {
        prompt = `${req.system}\n${req.prompt}`;
        return {
          text: JSON.stringify({ answers: [{ q: "Q1", text: "I built APIs in Python at Empresa Alfa.", options: [], evidence: ["E1"], reason: "Está na experiência atual.", needsUserInput: false }] }),
          inputTokens: 900,
          outputTokens: 80,
          reportedCostMicroUsd: null,
          servedModels: ["openai/gpt-oss-120b"],
          iterations: [],
        };
      },
      async verifyKey() {},
    });
    const app = await ready({ url: JOB });
    const form = await call("formulario", { application: app.id, url: JOB, fields: FIELDS });
    expect(form.body).toMatchObject({ ai: true, pendingAi: 1 });
    expect(await call("ia", { application: app.id })).toMatchObject({ status: 200, body: { done: true } });
    const again = await call("formulario", { application: app.id, url: JOB, fields: FIELDS });
    expect(again.body.fields.find((f: { id: string }) => f.id === "question_1")).toMatchObject({ status: "REVIEW", origin: "AI", values: ["I built APIs in Python at Empresa Alfa."] });
    expect(prompt).toContain("What is the best project");
    // Pergunta sensível e dados de contato não vão para a IA.
    expect(prompt).not.toContain("Gender");
    for (const secret of ["Ana Beatriz", "ana.contato@example.com", "98888", "Belo Horizonte"]) expect(prompt).not.toContain(secret);
  });
});

describe("envio", () => {
  const confirmed = (application: string, extra: object = {}) => ({
    application,
    url: `${JOB}/confirmation?t=segredo`,
    evidence: "confirmation_page",
    answers: [
      { field: FIELDS[0], values: ["Ana"] },
      { field: FIELDS[5], values: ["O sistema de estoque."] },
      { field: FIELDS[6], values: ["Female"] },
    ],
    ...extra,
  });

  it("só envia sozinha o que a pessoa aprovou, com a opção ligada e dentro dos limites", async () => {
    const app = await ready({ url: JOB });
    expect((await call("permissao", { application: app.id })).body).toMatchObject({ ok: false, reason: "off" });
    await openLimits(p.profileId, { formAutoSubmit: true });
    expect((await call("permissao", { application: app.id })).body).toMatchObject({ ok: false, reason: "approval" });
    await approveApplications(p.userId, [app.id], META);
    expect((await call("contexto", {})).body.queue).toMatchObject([{ application: app.id, site: "Greenhouse", notBefore: null }]);

    await prisma.applicationSettings.update({ where: { profileId: p.profileId }, data: { pausedAt: new Date(), pausedReason: "Em pausa." } });
    expect((await call("permissao", { application: app.id })).body).toMatchObject({ ok: false, reason: "limits", message: "Em pausa." });
    await prisma.applicationSettings.update({ where: { profileId: p.profileId }, data: { pausedAt: null, pausedReason: null } });

    const allowed = await call("permissao", { application: app.id });
    expect(allowed.body.ok).toBe(true);
    expect((await call("permissao", { application: app.id })).body).toMatchObject({ ok: false, reason: "taken" });

    // A página pediu um CAPTCHA: volta para a fila sem contar como erro.
    expect((await call("erro", { application: app.id, submission: allowed.body.submission, outcome: "release", message: "A página pediu um CAPTCHA." })).body.ok).toBe(true);
    expect(await prisma.applicationSubmission.findFirstOrThrow()).toMatchObject({ status: "QUEUED", leaseUntil: null });

    const second = await call("permissao", { application: app.id });
    const sent = await call("envio", confirmed(app.id, { submission: second.body.submission, screenshot: PNG, letter: "none" }));
    expect(sent.body).toMatchObject({ ok: true, already: false, warnings: [] });

    const row = await getApplication(p.userId, app.id);
    expect(row).toMatchObject({ stage: "SENT" });
    const [s] = row.submissions;
    expect(s).toMatchObject({ status: "SENT", method: "EXTENSION", evidence: "confirmation_page", url: `${JOB}/confirmation`, resumeVersion: 1 });
    expect(s!.screenshotFile!.name).toMatch(/^envio-\d{4}-\d{2}-\d{2}\.png$/);
    // A resposta sensível dada na página não é guardada.
    expect(s!.answers.map((a) => a.question)).toEqual(["First Name", "What is the best project you have worked on?"]);
    expect(JSON.stringify(row)).not.toContain("Female");
    expect(await prisma.notification.count({ where: { title: "Candidatura enviada" } })).toBe(1);
    // Depois de enviada, não preenche de novo.
    expect(await call("formulario", { application: app.id, url: JOB, fields: FIELDS })).toMatchObject({ status: 409, body: { code: "sent" } });
  });

  it("envio feito pela pessoa na página vira registro, uma vez só, e ensina o banco de respostas", async () => {
    const app = await ready({ url: JOB });
    await call("formulario", { application: app.id, url: JOB, fields: FIELDS });
    const results = await Promise.all([call("envio", confirmed(app.id)), call("envio", confirmed(app.id))]);
    expect(results.map((r) => r.body.already).sort()).toEqual([false, true]);
    expect(results.find((r) => !r.body.already)!.body.learned).toBe(1);
    expect(await prisma.applicationSubmission.count({ where: { status: "SENT" } })).toBe(1);
    expect((await call("envio", confirmed(app.id))).body).toMatchObject({ already: true });
    expect(await prisma.answerBankEntry.findFirstOrThrow()).toMatchObject({ answer: "O sistema de estoque." });
  });

  it("guarda o arquivo que a pessoa trocou na página", async () => {
    const other = Buffer.from("%PDF-1.4\n% outro currículo\n%%EOF\n", "latin1");
    const app = await ready({ url: JOB });
    await call("envio", confirmed(app.id, { evidence: "person", resume: { name: "meu cv.pdf", sha256: sha256Buffer(other), data: other.toString("base64") } }));
    const [s] = (await getApplication(p.userId, app.id)).submissions;
    expect(s).toMatchObject({ evidence: "person", resumeTitle: "meu cv.pdf", resumeVersion: null });
    expect(s!.resumeFile!.name).toBe("meu cv.pdf");

    const none = await ready();
    await call("envio", { ...confirmed(none.id), url: none.url, resume: null });
    expect((await getApplication(p.userId, none.id)).submissions[0]).toMatchObject({ resumeFile: null, resumeTitle: null });

    const big = await ready();
    const res = await call("envio", { ...confirmed(big.id), url: big.url, resume: { name: "grande.pdf", sha256: "0".repeat(64) } });
    expect(res.body.warnings).toHaveLength(1);
    expect((await getApplication(p.userId, big.id)).submissions[0]).toMatchObject({ resumeFile: null, resumeTitle: "grande.pdf" });
  });

  it("falha e dúvida avisam a pessoa e não repetem o envio sozinhas", async () => {
    await openLimits(p.profileId, { formAutoSubmit: true });
    const app = await ready({ url: JOB });
    await approveApplications(p.userId, [app.id], META);
    const { body } = await call("permissao", { application: app.id });
    await call("erro", { application: app.id, submission: body.submission, outcome: "uncertain", message: "a página não mostrou a confirmação." });
    expect(await prisma.applicationSubmission.findFirstOrThrow()).toMatchObject({ status: "UNCERTAIN" });
    expect((await call("contexto", {})).body.queue).toEqual([]);
    expect((await call("permissao", { application: app.id })).body).toMatchObject({ ok: false, reason: "unresolved" });
    expect(await prisma.notification.count({ where: { title: "Confira se a candidatura saiu" } })).toBe(1);
  });

  /** Envio reservado há `minutes` minutos por outra janela, que foi fechada no meio. */
  async function interrupted(minutes = 20) {
    await openLimits(p.profileId, { formAutoSubmit: true });
    const app = await ready({ url: JOB });
    const { approved } = await approveApplications(p.userId, [app.id], META);
    await claimSend(approved[0]!.submissionId, new Date(Date.now() - minutes * 60_000));
    return { ...app, submission: approved[0]!.submissionId };
  }
  const statusOf = async (id: string) => (await prisma.applicationSubmission.findUniqueOrThrow({ where: { id } })).status;
  const unconfirmed = async () => (await call("pagina", { url: JOB })).body.application.unconfirmed;

  it("a pessoa responde pela extensão se o envio interrompido saiu", async () => {
    const app = await interrupted();
    expect(await unconfirmed()).toBeNull();
    // Abrir o painel confere as reservas vencidas deste perfil.
    expect((await call("contexto", {})).body.queue).toEqual([]);
    expect(await statusOf(app.submission)).toBe("UNCERTAIN");
    const asked = await unconfirmed();
    expect(asked).toMatchObject({ submission: app.submission });
    expect(asked.ago).toBeGreaterThanOrEqual(0);

    // "Não saiu": só com aprovação nova.
    expect((await call("erro", { application: app.id, submission: app.submission, outcome: "uncertain", message: "x" })).body.ok).toBe(false);
    expect((await call("erro", { application: app.id, submission: app.submission, outcome: "release", message: "Não saiu." })).body.ok).toBe(true);
    expect(await statusOf(app.submission)).toBe("FAILED");
    expect(await unconfirmed()).toBeNull();
    expect((await call("permissao", { application: app.id })).body).toMatchObject({ ok: false, reason: "approval" });
  });

  it("“Sim, saiu” fecha o envio em dúvida com a data dele", async () => {
    const app = await interrupted();
    await call("contexto", {});
    const doubt = await prisma.applicationSubmission.update({ where: { id: app.submission }, data: { sentAt: new Date(Date.now() - 3 * 3_600_000) } });
    const body = { application: app.id, submission: app.submission, url: JOB, evidence: "person", answers: [] };
    expect((await call("envio", body)).body).toMatchObject({ ok: true, already: false });
    const row = await getApplication(p.userId, app.id);
    expect(row).toMatchObject({ stage: "SENT", sentAt: doubt.sentAt });
    expect(row.submissions).toHaveLength(1);
    expect(row.submissions[0]).toMatchObject({ status: "SENT", evidence: "person", sentAt: doubt.sentAt });
  });

  it("um e-mail em dúvida também é respondido por aqui, sem virar outro registro", async () => {
    const app = await ready({ url: JOB });
    const { id } = await prisma.applicationSubmission.create({ data: { applicationId: app.id, profileId: p.profileId, method: "EMAIL", status: "UNCERTAIN", sentAt: new Date() } });
    expect(await unconfirmed()).toMatchObject({ submission: id });
    await call("envio", { application: app.id, submission: id, url: JOB, evidence: "person", answers: [] });
    expect((await getApplication(p.userId, app.id)).submissions.map((s) => [s.method, s.status])).toEqual([["EMAIL", "SENT"]]);
  });

  it("a data do envio é a do clique, e uma nova candidatura à mesma vaga é outro envio", async () => {
    const app = await ready({ url: JOB });
    await call("envio", confirmed(app.id, { ago: 3_600_000 }));
    const { sentAt } = await getApplication(p.userId, app.id);
    expect(Math.abs(Date.now() - 3_600_000 - sentAt!.getTime())).toBeLessThan(60_000);
    expect((await call("envio", confirmed(app.id))).body).toMatchObject({ already: true });

    await changeStage(p.userId, app.id, "RESUME_READY", META);
    expect((await call("envio", confirmed(app.id))).body).toMatchObject({ already: false });
    expect(await prisma.applicationSubmission.count({ where: { applicationId: app.id, status: "SENT" } })).toBe(2);
  });

  it("sem telefone nem LinkedIn no perfil, pede à pessoa em vez de inventar", async () => {
    await updatePersonal(p.userId, p.profileId, personalInput({ phone: null, linkedinUrl: null }), META);
    const app = await ready({ url: JOB });
    const form = await call("formulario", {
      application: app.id,
      url: JOB,
      fields: [
        { id: "phone", name: "phone", label: "Phone", type: "TEXT", required: true },
        { id: "li", label: "LinkedIn Profile", type: "TEXT", required: true },
      ],
    });
    expect(form.body.fields.map((f: { status: string; values: string[] }) => [f.status, f.values])).toEqual([
      ["PERSON", []],
      ["PERSON", []],
    ]);
  });
});
