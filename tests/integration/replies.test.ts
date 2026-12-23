import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as volta } from "@/app/api/v1/integracoes/[provedor]/retorno/route";
import { POST as recebe } from "@/app/api/v1/respostas/route";
import { GET as busca } from "@/app/api/v1/respostas/busca/route";
import { prisma } from "@/lib/db";
import { deleteAccount, exportAccountData } from "@/modules/account/service";
import { createApplication, changeStage, getApplication } from "@/modules/applications/service";
import type { Stage } from "@/modules/applications/stages";
import { acceptPrivacyPolicy } from "@/modules/auth/consent";
import { saveOAuthApp } from "@/modules/oauth/apps";
import { beginAuthorization } from "@/modules/oauth/flow";
import { grantMailboxConsent, hasMailboxConsent } from "@/modules/replies/consent";
import { createReplyToken, disconnectMailbox, mailboxIdOf, mailboxViews, MESSAGES_PER_DAY, noticeSilentScripts } from "@/modules/replies/mailboxes";
import { readDueMailboxes, readMailbox } from "@/modules/replies/reader";
import { replyScript } from "@/modules/replies/script";
import { addPastedReply, cleanupReplies, confirmReceipts, confirmReply, dismissReply, eraseReply, pendingReplies, repliesOf, type ReplyDecision } from "@/modules/replies/service";
import { accountsFetch, fakeMicrosoftAccount, MICROSOFT_APP, type FakeAccount, type FakeMail } from "../fake-calendars";
import { fakeGmail, type FakeMessage } from "../gmail-script";
import { makeJob, setupPerson, type Person } from "./applications-fixture";
import { NOW, setClock } from "./events-fixture";
import { META, PASSWORD, makeUser, resetDatabase } from "./helpers";

/** Respostas das empresas: o script do Gmail, o Outlook e a conferência pela pessoa. */

const jar = vi.hoisted(() => new Map<string, string>());
const later = vi.hoisted(() => [] as (() => Promise<void>)[]);
const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined), set: (name: string, value: string) => void (value ? jar.set(name, value) : jar.delete(name)) }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => Promise<void>) => void later.push(work) }));
vi.mock("@/modules/auth/dal", () => ({ getAuthenticatedUser: async () => (session.userId ? { id: session.userId } : null) }));
const flush = async () => {
  while (later.length) await later.shift()!();
};

const MINUTE = 60_000;
const DAY = 86_400_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
let p: Person;

/** Candidatura já enviada há alguns dias, numa empresa com domínio próprio. */
async function sent(over: { title?: string; company?: string; url?: string; stage?: Stage; days?: number; who?: Person } = {}): Promise<string> {
  const who = over.who ?? p;
  const { match } = await makeJob(who.profileId, { title: over.title ?? "Analista de Dados", company: over.company ?? "Acme Tecnologia", url: over.url ?? "https://careers.acme.com/vagas/12" });
  const { id } = await createApplication(who.userId, who.profileId, match.id, META);
  const stage = over.stage ?? "SENT";
  const sentAt = ago((over.days ?? 5) * DAY);
  await prisma.application.update({ where: { id }, data: { createdAt: sentAt } });
  if (stage !== "SELECTED") await changeStage(who.userId, id, stage, META, { sentAt });
  return id;
}
const stageOf = async (id: string) => prisma.application.findUniqueOrThrow({ where: { id }, select: { stage: true, sentAt: true, respondedAt: true } });
const pending = async (who = p) => (await pendingReplies(who.userId, who.profileId)).replies;
const notices = () => prisma.notification.findMany({ where: { kind: { in: ["company_reply", "connection"] } }, orderBy: { createdAt: "asc" }, select: { kind: true, title: true, body: true, link: true } });

const INVITE = "Olá, Ana! Gostaríamos de convidar você para uma entrevista para a vaga de Analista de Dados.\n\nData: 08/01/2027 às 14h (horário de Brasília).\nLink: https://meet.google.com/abc-defg-hij\n\nAcme Tecnologia";
const RECEIPT = "Olá, Ana! Recebemos a sua candidatura para a vaga de Analista de Dados na Acme Tecnologia. Obrigado pelo interesse.";

const message = (id: string, over: Partial<FakeMessage> = {}): FakeMessage => ({ id, threadId: id, from: "Acme Tecnologia <rh@acme.com>", subject: "Convite para entrevista: Analista de Dados", at: ago(2 * 3_600_000), text: INVITE, authentication: "mx.google.com; dmarc=pass header.from=acme.com", ...over });

const call = (token: string | null, init: RequestInit = {}) => new Request("http://localhost:3000/api/v1/respostas", { ...init, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" } });
const post = async (token: string | null, body: unknown) => {
  const res = await recebe(call(token, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
  return { status: res.status, ...((await res.json()) as { error?: string; conferidas?: number; reconhecidas?: number }) };
};
const searches = async (token: string | null) => {
  const res = await busca(call(token));
  return { status: res.status, ...((await res.json()) as { error?: string; buscas?: string[] }) };
};

/** Roda o script de verdade, com um Gmail de mentira, e entrega ao Farol o que ele mandou. */
async function runScript(token: string, messages: FakeMessage[]) {
  const { buscas } = await searches(token);
  const posts: string[] = [];
  const gmail = fakeGmail(
    replyScript("http://localhost:3000", token),
    ({ url, payload }) => {
      if (url.endsWith("/busca")) return { status: 200, body: JSON.stringify({ buscas }) };
      posts.push(payload!);
      return { status: 200, body: "{}" };
    },
    () => new Date(),
  );
  gmail.messages = messages;
  gmail.run();
  const answers = [];
  for (const body of posts) answers.push(await post(token, body));
  return { gmail, answers };
}
const connectGmail = (who = p) => createReplyToken(who.userId, who.profileId, { consent: true }, META);
/** Uma mensagem no formato do script, sem passar por ele. */
const raw = (id: string, over: Record<string, unknown> = {}) => ({ id, conversa: "18f0a1b2c3d4e5f6", de: "Acme Tecnologia <rh@acme.com>", responderPara: "", assunto: "Convite para entrevista: Analista de Dados", data: ago(3_600_000).getTime(), autenticacao: "mx.google.com; dmarc=pass", spam: false, texto: INVITE, ...over });

beforeEach(async () => {
  setClock();
  await resetDatabase();
  jar.clear();
  later.length = 0;
  p = await setupPerson();
  await acceptPrivacyPolicy(p.userId, META);
  session.userId = p.userId;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("script do Gmail", () => {
  it("do Gmail à tela: só a resposta da empresa fica guardada, criptografada, à espera da pessoa", async () => {
    const id = await sent();
    const token = await connectGmail();
    expect(await mailboxViews(p.profileId)).toMatchObject({ google: { status: "waiting", tokenHint: token.slice(-4) } });
    const { gmail, answers } = await runScript(token, [
      message("18f0a1b2c3d4e5f6"),
      message("18f0a1b2c3d4e5f7", { from: "Bruno <bruno@gmail.com>", subject: "Almoço", text: "Vamos?" }),
      // Da mesma empresa, com palavras da busca, mas é propaganda.
      message("18f0a1b2c3d4e5f8", { from: "Acme Tecnologia <ofertas@acme.com>", subject: "Novidades da Acme Tecnologia", text: "Conheça a nossa nova linha. Temos vaga no estacionamento." }),
    ]);
    expect(gmail.opened).not.toContain("18f0a1b2c3d4e5f7");
    expect(answers).toEqual([{ status: 200, ok: true, conferidas: 2, reconhecidas: 1 }]);

    const [reply] = await pending();
    expect(reply).toMatchObject({
      kind: "interview",
      source: "google",
      application: { id, title: "Analista de Dados", stage: "SENT" },
      suggested: "INTERVIEW",
      interviewAt: new Date("2027-01-08T17:00:00Z"),
      warnings: [],
      evidence: expect.arrayContaining(["domain", "title_subject"]),
      content: { fromName: "Acme Tecnologia", fromAddress: "rh@acme.com", url: "https://mail.google.com/mail/u/0/#all/18f0a1b2c3d4e5f6", call: "https://meet.google.com/abc-defg-hij" },
    });
    expect(await prisma.companyReply.count()).toBe(1);
    // Nada muda sozinho.
    expect(await stageOf(id)).toMatchObject({ stage: "SENT", respondedAt: null });

    const stored = JSON.stringify([await prisma.companyReply.findMany(), await prisma.replyMailbox.findMany(), await prisma.auditLog.findMany(), await notices()]);
    for (const secret of ["rh@acme.com", "Gostaríamos", "meet.google.com", token]) expect(stored).not.toContain(secret);
    expect(await mailboxViews(p.profileId)).toMatchObject({ google: { status: "ok", checked: 2, recognized: 1 } });
  });

  it("o aviso diz o que é e de qual vaga, sem repetir o e-mail", async () => {
    const id = await sent();
    const token = await connectGmail();
    await post(token, { mensagens: [raw("a1")] });
    expect(await notices()).toEqual([{ kind: "company_reply", title: "Convite para entrevista: Acme Tecnologia", body: "Analista de Dados — Acme Tecnologia. Confira e confirme.", link: `/candidaturas/${id}` }]);
    await sent({ company: "Contoso", title: "Cientista de Dados", url: "https://contoso.example/vagas/9" });
    await post(token, { mensagens: [raw("a2", { assunto: "Recebemos a sua candidatura", texto: RECEIPT }), raw("a3", { de: "Contoso <vagas@contoso.example>", assunto: "Cientista de Dados: retorno", texto: "Infelizmente, não seguiremos com a sua candidatura.", autenticacao: "mx; dmarc=fail" })] });
    expect((await notices()).at(-1)).toMatchObject({ title: "2 respostas de empresas para conferir", body: "1 × resposta negativa, 1 × confirmação de recebimento. Há motivo para desconfiar da mensagem: confira antes de responder.", link: "/candidaturas" });
  });

  it("a mesma mensagem não entra duas vezes, nem depois de descartada", async () => {
    await sent();
    const token = await connectGmail();
    expect(await post(token, { mensagens: [raw("a1")] })).toMatchObject({ reconhecidas: 1 });
    expect(await post(token, { mensagens: [raw("a1")] })).toMatchObject({ reconhecidas: 0 });
    const [reply] = await pending();
    await dismissReply(p.userId, reply!.id, META);
    expect(await prisma.companyReply.findFirst()).toMatchObject({ status: "DISMISSED", contentEnc: null, applicationId: null, evidence: [], candidateIds: [], interviewAt: null });
    expect(await post(token, { mensagens: [raw("a1")] })).toMatchObject({ reconhecidas: 0 });
    expect(await pending()).toEqual([]);
    expect(await notices()).toHaveLength(1);
  });

  it("token errado, trocado, desligado ou sem autorização: nada entra e nada sai", async () => {
    await sent();
    expect(await searches(null)).toMatchObject({ status: 401 });
    expect(await post("farol_alerta_abcdefghijklmnop", { mensagens: [] })).toMatchObject({ status: 401 });
    expect(await searches(`farol_resposta_${"x".repeat(43)}`)).toMatchObject({ status: 401 });
    await expect(createReplyToken(p.userId, p.profileId, { consent: false }, META)).rejects.toThrow(/marque a autorização/);

    const first = await connectGmail();
    const second = await createReplyToken(p.userId, p.profileId, { consent: false }, META);
    expect(await searches(first)).toMatchObject({ status: 401, error: expect.stringContaining("Gere outro") });
    expect((await searches(second)).buscas!.length).toBeGreaterThan(0);

    await prisma.consent.updateMany({ where: { kind: "mailbox_google" }, data: { revokedAt: new Date() } });
    expect(await post(second, { mensagens: [raw("a1")] })).toMatchObject({ status: 403 });
    await grantMailboxConsent(p.userId, p.profileId, "google", META);
    expect(await disconnectMailbox(p.userId, p.profileId, "google", { deletePending: false }, META)).toEqual({ deleted: 0 });
    expect(await searches(second)).toMatchObject({ status: 401 });
    expect(await hasMailboxConsent(p.userId, p.profileId, "google")).toBe(false);
    expect(await prisma.companyReply.count()).toBe(0);
  });

  it("perfil de menor de idade só com a autorização do responsável", async () => {
    const teen = await setupPerson({ email: "caio@example.com", birthDate: "2010-05-10" });
    await expect(connectGmail(teen)).rejects.toThrow(/responsável/);
    const token = await connectGmail();
    await prisma.personalInformation.update({ where: { profileId: p.profileId }, data: { birthDate: new Date("2010-05-10") } });
    expect(await post(token, { mensagens: [raw("a1")] })).toMatchObject({ status: 403 });
    expect(await searches(token)).toMatchObject({ status: 403 });
  });

  it("envio malformado, grande ou demais", async () => {
    await sent();
    const token = await connectGmail();
    expect(await post(token, "{")).toMatchObject({ status: 400 });
    expect(await post(token, { mensagens: Array.from({ length: 21 }, (_, i) => raw(`a${i}`)) })).toMatchObject({ status: 400 });
    expect(await post(token, { mensagens: [raw("a1", { texto: "x".repeat(1_000_000) })] })).toMatchObject({ status: 413 });
    // Uma mensagem estranha não impede as outras; uma data absurda também não entra.
    expect(await post(token, { mensagens: [{ id: 5 }, null, raw("a1", { responderPara: null }), raw("a2", { data: 0 })] })).toMatchObject({ status: 200, conferidas: 1, reconhecidas: 1 });
    for (let i = 1; i < MESSAGES_PER_DAY / 20; i++) await prisma.sourceUsage.updateMany({ where: { scope: { startsWith: "reply-mail:" } }, data: { requests: { increment: 20 } } });
    expect(await post(token, { mensagens: Array.from({ length: 20 }, (_, i) => raw(`b${i}`)) })).toMatchObject({ status: 429 });
  });

  it("o link da mensagem é montado pelo Farol, nunca copiado do que chega", async () => {
    await sent();
    const token = await connectGmail();
    await post(token, { mensagens: [raw("a1", { conversa: "javascript:alert(1)" }), raw("a2", { spam: true, texto: `${INVITE} Até lá!` })] });
    const urls = (await pending()).map((r) => [r.content!.url, r.warnings]);
    expect(urls).toEqual(expect.arrayContaining([[null, []], ["https://mail.google.com/mail/u/0/#spam/18f0a1b2c3d4e5f6", ["spam"]]]));
  });

  it("avisa uma vez quando o script para de falar com o Farol", async () => {
    const token = await connectGmail();
    await noticeSilentScripts();
    await searches(token);
    vi.setSystemTime(new Date(NOW.getTime() + 27 * 3_600_000));
    expect(await mailboxViews(p.profileId)).toMatchObject({ google: { status: "silent" } });
    await noticeSilentScripts();
    expect(await notices()).toEqual([]);
    vi.setSystemTime(new Date(NOW.getTime() + 3 * DAY));
    await noticeSilentScripts();
    await noticeSilentScripts();
    expect(await notices()).toEqual([expect.objectContaining({ kind: "connection", title: "O script do Gmail parou de falar com o Farol", link: "/configuracoes/integracoes/respostas" })]);
  });
});

describe("conferir", () => {
  const decide = (applicationId: string, over: Partial<ReplyDecision> = {}): ReplyDecision => ({ applicationId, stage: null, sentAt: null, interview: null, ...over });
  /** Manda uma mensagem e devolve a resposta à espera. */
  async function arrive(over: Record<string, unknown> = {}, id = `m${Math.random()}`) {
    const token = await connectGmail();
    await post(token, { mensagens: [raw(id, over)] });
    const [reply] = await pending();
    if (!reply) throw new Error("não reconheceu");
    return reply;
  }

  it("convite confirmado: muda a etapa, marca a entrevista e conta a resposta na data em que ela chegou", async () => {
    const id = await sent();
    await prisma.applicationReminder.create({ data: { applicationId: id, kind: "FOLLOW_UP", title: "Sem resposta?", dueAt: new Date(NOW.getTime() + DAY), remindAt: new Date(NOW.getTime() + DAY) } });
    const reply = await arrive();
    const dueAt = reply.interviewAt!;
    await confirmReply(p.userId, reply.id, decide(id, { stage: "INTERVIEW", interview: { dueAt, place: reply.content!.call } }), META);
    expect(await stageOf(id)).toMatchObject({ stage: "INTERVIEW", respondedAt: ago(3_600_000) });
    const app = await getApplication(p.userId, id);
    expect(app.reminders.map((r) => [r.kind, r.dueAt.getTime() === dueAt.getTime(), r.place, r.doneAt !== null])).toEqual(expect.arrayContaining([["INTERVIEW", true, "https://meet.google.com/abc-defg-hij", false], ["FOLLOW_UP", false, null, true]]));
    expect(app.events.find((e) => e.kind === "reply")!.summary).toBe("Resposta da empresa por e-mail, conferida por você: convite para entrevista.");
    expect(await pending()).toEqual([]);
    expect(await repliesOf(id)).toMatchObject([{ id: reply.id, status: "CONFIRMED", content: { subject: "Convite para entrevista: Analista de Dados" } }]);
    // Dois cliques não marcam duas entrevistas.
    await expect(confirmReply(p.userId, reply.id, decide(id), META)).rejects.toThrow("já foi conferida");
    await expect(dismissReply(p.userId, reply.id, META)).rejects.toThrow("já foi conferida");
  });

  it("confirmação de recebimento não conta como resposta ao candidato", async () => {
    const id = await sent();
    const reply = await arrive({ assunto: "Recebemos a sua candidatura", texto: RECEIPT });
    expect(reply).toMatchObject({ kind: "received", suggested: "CONFIRMED" });
    await confirmReply(p.userId, reply.id, decide(id, { stage: "CONFIRMED" }), META);
    expect(await stageOf(id)).toMatchObject({ stage: "CONFIRMED", respondedAt: null });
  });

  it("guardar sem mudar a etapa ainda registra que a empresa respondeu", async () => {
    const id = await sent();
    const reply = await arrive({ assunto: "Re: Analista de Dados", texto: "Oi, Ana. Vi a sua candidatura e retorno até sexta-feira. Abraço, equipe de pessoas." });
    await confirmReply(p.userId, reply.id, decide(id), META);
    expect(await stageOf(id)).toMatchObject({ stage: "SENT", respondedAt: ago(3_600_000) });
  });

  it("resposta de uma candidatura que ainda estava em preparação aqui registra o envio com a data dita pela pessoa", async () => {
    const id = await sent({ stage: "SELECTED" });
    const reply = await arrive({ assunto: "Recebemos a sua candidatura", texto: RECEIPT });
    expect(reply.application).toMatchObject({ id, stage: "SELECTED" });
    const when = ago(2 * DAY);
    await confirmReply(p.userId, reply.id, decide(id, { stage: "CONFIRMED", sentAt: when }), META);
    expect(await stageOf(id)).toMatchObject({ stage: "CONFIRMED", sentAt: when });
    expect(await prisma.applicationSubmission.findFirst({ where: { applicationId: id } })).toMatchObject({ method: "MANUAL", sentAt: when });
  });

  it("duas vagas da mesma empresa: a pessoa escolhe", async () => {
    const [a, b] = [await sent({ title: "Analista de Dados" }), await sent({ title: "Analista de Suporte", url: "https://careers.acme.com/vagas/13" })];
    const reply = await arrive({ assunto: "Atualização sobre a sua candidatura", texto: "Infelizmente, não seguiremos com a sua candidatura neste momento." });
    expect(reply).toMatchObject({ kind: "rejection", application: null, suggested: null });
    expect(reply.candidates.map((c) => c.id).sort()).toEqual([a, b].sort());
    expect(await notices()).toMatchObject([{ title: "Resposta negativa", body: "Diga a qual candidatura a mensagem se refere.", link: "/candidaturas" }]);
    await confirmReply(p.userId, reply.id, decide(b, { stage: "REJECTED" }), META);
    expect([(await stageOf(a)).stage, (await stageOf(b)).stage]).toEqual(["SENT", "REJECTED"]);
    expect(await repliesOf(a)).toEqual([]);
    expect(await repliesOf(b)).toHaveLength(1);
  });

  it("o que não dá para fazer deixa a mensagem à espera, como estava", async () => {
    const id = await sent();
    const reply = await arrive();
    await expect(confirmReply(p.userId, reply.id, decide(id, { interview: { dueAt: ago(DAY), place: null } }), META)).rejects.toThrow("já passou");
    await expect(confirmReply(p.userId, reply.id, decide(id, { stage: "RESUME_READY" }), META)).rejects.toThrow("depois do envio");
    // Uma falha no meio do caminho também não some com a mensagem.
    const soon = new Date(NOW.getTime() + DAY);
    await prisma.applicationReminder.createMany({ data: Array.from({ length: 50 }, (_, i) => ({ applicationId: id, kind: "TASK", title: `Tarefa ${i}`, dueAt: soon, remindAt: soon })) });
    await expect(confirmReply(p.userId, reply.id, decide(id, { stage: "INTERVIEW", interview: { dueAt: soon, place: null } }), META)).rejects.toThrow("lembretes por candidatura");
    const other = await setupPerson({ email: "outra@example.com" });
    const theirs = await sent({ who: other });
    await expect(confirmReply(p.userId, reply.id, decide(theirs), META)).rejects.toThrow("não encontrada");
    for (const act of [() => confirmReply(other.userId, reply.id, decide(theirs), META), () => dismissReply(other.userId, reply.id, META), () => eraseReply(other.userId, reply.id, META)]) await expect(act()).rejects.toThrow("não encontrada");
    expect(await pending()).toMatchObject([{ id: reply.id, status: "PENDING", application: { id } }]);
    expect(await pendingReplies(other.userId, p.profileId)).toEqual({ replies: [], total: 0, receipts: 0 });
  });

  it("confirma de uma vez só os recebimentos sem dúvida", async () => {
    const [a, b] = [await sent(), await sent({ company: "Contoso", title: "Cientista de Dados", url: "https://contoso.example/vagas/9" })];
    const c = await sent({ company: "Fabrikam", title: "Pessoa Cientista", url: "https://fabrikam.example/vagas/3", stage: "SELECTED" });
    const token = await connectGmail();
    const receipt = (id: string, company: string, domain: string, title: string, over = {}) => raw(id, { de: `${company} <rh@${domain}>`, assunto: `Recebemos a sua candidatura: ${title}`, texto: `Olá! Recebemos a sua candidatura para ${title} na ${company}.`, ...over });
    await post(token, { mensagens: [receipt("r1", "Acme Tecnologia", "acme.com", "Analista de Dados"), receipt("r2", "Contoso", "contoso.example", "Cientista de Dados", { spam: true }), receipt("r3", "Fabrikam", "fabrikam.example", "Pessoa Cientista"), raw("i1")] });
    expect(await pendingReplies(p.userId, p.profileId)).toMatchObject({ total: 4, receipts: 1 });
    expect(await confirmReceipts(p.userId, p.profileId, META)).toBe(1);
    expect([(await stageOf(a)).stage, (await stageOf(b)).stage, (await stageOf(c)).stage]).toEqual(["CONFIRMED", "SENT", "SELECTED"]);
    // O convite continua à espera e aparece primeiro.
    expect((await pending()).map((r) => r.kind)).toEqual(["interview", "received", "received"]);
  });

  it("apagar uma mensagem confirmada não mexe na etapa", async () => {
    const id = await sent();
    const reply = await arrive();
    await expect(eraseReply(p.userId, reply.id, META)).rejects.toThrow("Confira a mensagem antes");
    await confirmReply(p.userId, reply.id, decide(id, { stage: "INTERVIEW" }), META);
    expect(await eraseReply(p.userId, reply.id, META)).toBe(id);
    expect(await repliesOf(id)).toEqual([]);
    expect((await prisma.companyReply.findFirstOrThrow()).contentEnc).toBeNull();
    expect(await stageOf(id)).toMatchObject({ stage: "INTERVIEW" });
  });
});

describe("colar um e-mail", () => {
  const paste = (id: string, text: string, receivedAt: Date | null = null) => addPastedReply(p.userId, id, { text, receivedAt }, META);

  it("lê quem enviou, o assunto e o tipo, e espera a mesma confirmação", async () => {
    const id = await sent();
    await paste(id, `De: Acme Tecnologia <rh@acme.com>\nAssunto: Convite para entrevista\n\n${INVITE}`, ago(DAY));
    const [reply] = await repliesOf(id);
    expect(reply).toMatchObject({ source: "pasted", status: "PENDING", kind: "interview", suggested: "INTERVIEW", receivedAt: ago(DAY), interviewAt: new Date("2027-01-08T17:00:00Z"), content: { fromAddress: "rh@acme.com", subject: "Convite para entrevista", url: null } });
    expect(reply!.evidence).toContain("domain");
    expect(await stageOf(id)).toMatchObject({ stage: "SENT" });
    // Foi a pessoa quem colou: não precisa de aviso.
    expect(await notices()).toEqual([]);
    await expect(paste(id, `De: Acme Tecnologia <rh@acme.com>\nAssunto: Convite para entrevista\n\n${INVITE}`)).rejects.toThrow("já está nesta candidatura");
    await dismissReply(p.userId, reply!.id, META);
    expect(await prisma.companyReply.count()).toBe(0);
  });

  it("só o texto também serve, e o golpe do endereço comum ganha um alerta", async () => {
    const id = await sent();
    await paste(id, "Infelizmente, decidimos seguir com outros candidatos para esta vaga.");
    expect(await repliesOf(id)).toMatchObject([{ kind: "rejection", suggested: "REJECTED", evidence: [], warnings: [] }]);
    await paste(id, `De: Acme Tecnologia RH <acme.vagas@gmail.com>\nAssunto: Você foi aprovado: Analista de Dados\n\nParabéns! Você foi aprovado para a vaga de Analista de Dados na Acme Tecnologia. Para seguir, pague a taxa do curso.`);
    expect((await repliesOf(id)).find((r) => r.kind === "offer")).toMatchObject({ warnings: ["personal"] });
    await expect(paste(id, "oi")).rejects.toThrow("pelo menos uma frase");
    await expect(paste(id, INVITE, new Date(NOW.getTime() + DAY))).rejects.toThrow("futuro");
    const other = await makeUser("outra@example.com");
    await expect(addPastedReply(other, id, { text: INVITE, receivedAt: null }, META)).rejects.toThrow();
  });
});

describe("Outlook", () => {
  let account: FakeAccount;
  const PAGE = "/configuracoes/integracoes/respostas";
  const mail = (id: string, over: Partial<FakeMail> = {}): FakeMail => ({
    id,
    from: { name: "Acme Tecnologia", address: "rh@acme.com" },
    subject: "Convite para entrevista: Analista de Dados",
    at: ago(2 * 3_600_000),
    text: INVITE,
    headers: [["Authentication-Results", "spf=pass (sender IP is 192.0.2.1) smtp.mailfrom=acme.com; dkim=pass (signature was verified) header.d=acme.com;dmarc=pass action=none header.from=acme.com"]],
    ...over,
  });
  const callback = async (query: string | URLSearchParams) => {
    const res = await volta(new NextRequest(`http://localhost:3000/api/v1/integracoes/microsoft/retorno?${query}`), { params: Promise.resolve({ provedor: "microsoft" }) });
    const to = new URL(res.headers.get("location")!);
    return to.pathname + to.search;
  };
  const begin = () => beginAuthorization(p.userId, { profileId: p.profileId, provider: "microsoft", purpose: "mailbox", options: null });
  async function connect() {
    await saveOAuthApp(p.userId, p.profileId, "microsoft", MICROSOFT_APP, META);
    await grantMailboxConsent(p.userId, p.profileId, "microsoft", META);
    return callback(account.signIn(await begin()).searchParams);
  }
  const read = async () => readMailbox((await mailboxIdOf(p.profileId, "microsoft"))!, { deadline: Date.now() + 60_000 });
  const wait = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));

  beforeEach(() => {
    account = fakeMicrosoftAccount();
    vi.stubGlobal("fetch", accountsFetch({ microsoft: account }));
  });

  it("conecta só com a permissão de leitura e abre apenas o que parece falar de um processo seletivo", async () => {
    const id = await sent();
    account.mail = [
      mail("m1"),
      mail("m2", { from: { name: "Loja", address: "contato@loja.example" }, subject: "Seu pedido chegou", text: "Particular" }),
      mail("m3", { folder: "sentitems" }),
      mail("m4", { folder: "deleteditems" }),
      mail("m5", { folder: "drafts" }),
      mail("m6", { folder: "junkemail", text: `${INVITE} Responda hoje.`, headers: [["Authentication-Results", "spf=fail; dkim=none; dmarc=fail header.from=acme.com"], ["Authentication-Results", "dmarc=pass"]] }),
      mail("m7", { from: { name: "Parabéns", address: "rh@outra.example" }, subject: "Sua candidatura foi recebida", text: "Recebemos a sua candidatura para outra empresa." }),
      mail("m8", { at: ago(20 * DAY) }),
    ];
    const scope = new URL(await (async () => (await saveOAuthApp(p.userId, p.profileId, "microsoft", MICROSOFT_APP, META), begin()))()).searchParams.get("scope");
    expect(scope).toBe("offline_access Mail.Read");
    expect(await connect()).toBe(`${PAGE}?volta=conectada`);
    expect(await mailboxViews(p.profileId)).toMatchObject({ microsoft: { status: "waiting", working: true } });
    await flush();

    expect(account.opened.sort()).toEqual(["m1", "m6", "m7"]);
    const replies = await pending();
    expect(replies).toHaveLength(2);
    expect(replies.find((r) => !r.warnings.length)).toMatchObject({ source: "microsoft", kind: "interview", application: { id }, evidence: expect.arrayContaining(["domain"]), content: { url: "https://outlook.live.com/owa/?ItemID=m1" } });
    // O cabeçalho que vale é o do servidor que recebeu, não o que veio junto da mensagem.
    expect(replies.find((r) => r.warnings.length)).toMatchObject({ warnings: ["spam", "unverified"] });
    expect(await mailboxViews(p.profileId)).toMatchObject({ microsoft: { status: "ok", working: false, checked: 4, recognized: 2 } });
  });

  it("continua de onde parou e não repete o que já leu, nem quando a mensagem muda de pasta", async () => {
    await sent();
    account.mail = [mail("m1")];
    await connect();
    await flush();
    wait(30 * MINUTE);
    // Movida para outra pasta, a mensagem ganha outro endereço na API.
    account.mail = [mail("m1-movida", { messageId: "<m1@example.com>" }), mail("m2", { at: new Date(Date.now() - 5 * MINUTE), text: `${INVITE} Confirme, por favor.` })];
    expect(await read()).toEqual({ status: "ok", checked: 1, recognized: 1 });
    expect(account.opened).toEqual(["m1", "m2"]);
    wait(30 * MINUTE);
    expect(await readDueMailboxes({ deadline: Date.now() + 60_000 })).toEqual({ read: 1, recognized: 0, failed: 0 });
    expect(await readDueMailboxes({ deadline: Date.now() + 60_000 })).toEqual({ read: 0, recognized: 0, failed: 0 });
    expect(account.opened).toEqual(["m1", "m2"]);
  });

  it("lê caixa cheia em páginas, mesmo com muitas mensagens no mesmo segundo", async () => {
    await sent();
    const same = ago(3 * DAY);
    account.mail = [
      ...Array.from({ length: 230 }, (_, i) => mail(`lote-${i}`, { from: { address: "loja@loja.example" }, subject: "Oferta", at: same })),
      ...Array.from({ length: 60 }, (_, i) => mail(`resto-${i}`, { from: { address: "loja@loja.example" }, subject: "Oferta", at: ago(2 * DAY - i * MINUTE) })),
      mail("m1"),
    ];
    await connect();
    await flush();
    expect(await pending()).toHaveLength(1);
    expect(account.count("GET", /messages$/)).toBeLessThan(8);
  });

  it("sem candidatura à espera de resposta, a caixa nem é consultada", async () => {
    account.mail = [mail("m1")];
    await connect();
    await flush();
    expect(account.calls).toEqual([]);
    expect(await mailboxViews(p.profileId)).toMatchObject({ microsoft: { status: "ok", checked: 0 } });
    // A candidatura registrada depois ainda acha a resposta dos últimos dias.
    await sent();
    wait(30 * MINUTE);
    expect(await read()).toMatchObject({ recognized: 1 });
  });

  it("autorização retirada: avisa uma vez, e conectar de novo recupera o que ficou para trás", async () => {
    await sent();
    await connect();
    await flush();
    account.expireAccess();
    account.refresh.clear();
    wait(30 * MINUTE);
    expect(await read()).toMatchObject({ status: "failed" });
    expect(await read()).toMatchObject({ status: "off" });
    expect(await mailboxViews(p.profileId)).toMatchObject({ microsoft: { status: "expired", error: expect.stringContaining("Conecte de novo") } });
    expect(await notices()).toEqual([expect.objectContaining({ title: "O Outlook precisa ser conectado de novo", link: PAGE })]);
    wait(20 * DAY);
    account.mail = [mail("m1", { at: new Date(Date.now() - 10 * DAY) })];
    expect(await connect()).toBe(`${PAGE}?volta=conectada`);
    await flush();
    expect(await mailboxViews(p.profileId)).toMatchObject({ microsoft: { status: "ok", recognized: 1 } });
  });

  it("serviço fora do ar: espera cada vez mais e avisa depois de um dia", async () => {
    await sent();
    await connect();
    await flush();
    account.before = () => Response.json({ error: { code: "ServiceNotAvailable" } }, { status: 503 });
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      wait(13 * 3_600_000);
      expect(await read()).toMatchObject({ status: "failed" });
      const { nextReadAt } = await prisma.replyMailbox.findFirstOrThrow();
      waits.push(Math.round((nextReadAt!.getTime() - Date.now()) / MINUTE));
    }
    expect(waits).toEqual([30, 60, 180, 360, 720]);
    expect(await notices()).toMatchObject([{ title: "O Farol não está conseguindo ler o Outlook" }]);
    account.before = null;
    wait(13 * 3_600_000);
    expect(await read()).toMatchObject({ status: "ok" });
    expect(await mailboxViews(p.profileId)).toMatchObject({ microsoft: { status: "ok", error: null } });
  });

  it("permissão recusada, conta sem caixa e pedido vencido voltam para a tela das respostas", async () => {
    await saveOAuthApp(p.userId, p.profileId, "microsoft", MICROSOFT_APP, META);
    const state = new URL(await begin()).searchParams.get("state")!;
    expect(await callback(`error=access_denied&state=${state}`)).toBe(`${PAGE}?volta=negada`);
    expect(await callback(`code=x&state=${state}`)).toBe(`${PAGE}?volta=vencida`);
    account.grants = "offline_access User.Read";
    expect(await connect()).toBe(`${PAGE}?volta=permissao`);
    // Sem o consentimento no Farol, a volta não conecta.
    account.grants = null;
    const back = account.signIn(await begin()).searchParams;
    await prisma.consent.updateMany({ data: { revokedAt: new Date() }, where: { kind: "mailbox_microsoft" } });
    expect(await callback(back)).toBe(`${PAGE}?volta=vencida`);
    expect(await prisma.replyMailbox.count()).toBe(0);
  });

  it("a agenda e a caixa são autorizações separadas, e desligar uma não derruba a outra", async () => {
    await sent();
    account.mail = [mail("m1")];
    await connect();
    await flush();
    await prisma.oAuthGrant.create({ data: { profileId: p.profileId, provider: "microsoft", purpose: "calendar", clientId: MICROSOFT_APP.clientId, scope: "offline_access Calendars.ReadWrite", refreshTokenEnc: "v1.x" } });
    expect(await disconnectMailbox(p.userId, p.profileId, "microsoft", { deletePending: true }, META)).toEqual({ deleted: 1 });
    expect(await prisma.oAuthGrant.findMany({ select: { purpose: true } })).toEqual([{ purpose: "calendar" }]);
    expect(await prisma.replyMailbox.count()).toBe(0);
    expect(await hasMailboxConsent(p.userId, p.profileId, "microsoft")).toBe(false);
  });
});

describe("dados da pessoa", () => {
  it("exporta as respostas legíveis, sem token; excluir a conta leva tudo", async () => {
    const id = await sent();
    const token = await connectGmail();
    await post(token, { mensagens: [raw("a1"), raw("a2", { assunto: "Recebemos a sua candidatura", texto: RECEIPT })] });
    const [first] = await pending();
    await dismissReply(p.userId, first!.id, META);
    const data = await exportAccountData(p.userId, META);
    expect(data.profiles[0]).toMatchObject({
      companyReplies: [{ candidatura: id, tipo: "Confirmação de recebimento", conteudo: { fromAddress: "rh@acme.com" } }],
      replyMailboxes: [{ provider: "google", checked: 2, recognized: 2 }],
    });
    const text = JSON.stringify(data);
    for (const secret of [token, token.slice(-20), "tokenHash", "contentEnc", "messageKey"]) expect(text).not.toContain(secret);

    expect(await deleteAccount(p.userId, PASSWORD, "EXCLUIR", META)).toEqual({ ok: true });
    expect([await prisma.companyReply.count(), await prisma.replyMailbox.count()]).toEqual([0, 0]);
  });

  it("o que não foi conferido sai em 90 dias; o descartado, em 60", async () => {
    const id = await sent();
    const token = await connectGmail();
    await post(token, { mensagens: [raw("a1"), raw("a2", { texto: `${INVITE} 2` }), raw("a3", { texto: `${INVITE} 3` })] });
    const [a, b] = await pending();
    await dismissReply(p.userId, a!.id, META);
    await confirmReply(p.userId, b!.id, { applicationId: id, stage: "INTERVIEW", sentAt: null, interview: null }, META);
    const after = (days: number) => new Date(NOW.getTime() + days * DAY + MINUTE);
    expect(await cleanupReplies(after(59))).toBe(0);
    expect(await cleanupReplies(after(60))).toBe(1);
    expect(await cleanupReplies(after(90))).toBe(1);
    expect(await prisma.companyReply.findMany({ select: { status: true } })).toEqual([{ status: "CONFIRMED" }]);
  });
});
