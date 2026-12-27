import { readFileSync } from "node:fs";
import { prisma } from "@/lib/db";
import { encryptField } from "@/lib/crypto";
import { grantApplicationConsent } from "@/modules/applications/consent";
import { senderSecretContext } from "@/modules/applications/crypto-context";
import { storeApplicationFile } from "@/modules/applications/files";
import { addReminder } from "@/modules/applications/reminders";
import { changeStage, createApplication, encodeValues, setDocuments, setNotes } from "@/modules/applications/service";
import type { Stage } from "@/modules/applications/stages";
import { upsertPostings } from "@/modules/search/store";
import { normalizePosting } from "@/modules/sources/normalize";
import type { SourceKey } from "@/modules/sources/types";
import { META } from "../../integration/helpers";
import { ago, at } from "../dates";
import type { Account } from "./accounts";

/** Vagas inventadas, uma em cada situação de candidatura. As empresas não existem, e os endereços não são abertos. */

interface Job {
  title: string;
  company: string;
  source: SourceKey;
  url: string;
  score: number;
  /** Sem lugar, a vaga é remota no Brasil. */
  place?: string;
  description?: string;
}

const JOBS: Record<string, Job> = {
  a1: { title: "Pessoa Desenvolvedora Front-end Júnior", company: "Studio Fictício", source: "greenhouse", url: "https://job-boards.greenhouse.io/studioficticio/jobs/1001", score: 88, place: "São Paulo, SP" },
  a2: { title: "Estágio em Desenvolvimento Web", company: "Cooperativa Modelo", source: "lever", url: "https://jobs.lever.co/cooperativamodelo/0a1b2c3d-1111-4a4a-8b8b-000000000001", score: 82 },
  a3: { title: "Analista de Suporte Técnico", company: "Loja Fictícia", source: "ashby", url: "https://jobs.ashbyhq.com/lojaficticia/0a1b2c3d-1111-4a4a-8b8b-000000000002", score: 71, place: "Campinas, SP" },
  a4: { title: "Assistente de Dados", company: "Banco de Teste", source: "link", url: "https://bancodeteste.gupy.io/jobs/7001", score: 77, place: "São Paulo, SP" },
  a5: { title: "Desenvolvedor(a) React Pleno", company: "TechFicção", source: "link", url: "https://www.linkedin.com/jobs/view/4000000001", score: 64, place: "Remoto (LATAM)" },
  a6: { title: "Auxiliar Administrativo com TI", company: "Clínica Exemplo", source: "link", url: "https://clinicaexemplo.test/vagas/auxiliar", score: 58, place: "Santo André, SP", description: "Buscamos auxiliar administrativo com conhecimento de TI. Envie seu currículo para vagas@clinicaexemplo.test com o assunto “Auxiliar TI”." },
  b1: { title: "Pessoa Desenvolvedora Back-end Júnior", company: "Escola Modelo", source: "himalayas", url: "https://escolamodelo.test/carreiras/11", score: 74 },
  b2: { title: "QA Júnior", company: "Agência Fantasia", source: "remotive", url: "https://agenciafantasia.test/jobs/12", score: 69 },
  b3: { title: "Estágio em Dados e BI com foco em relatórios para a área comercial", company: "Logística Teste Brasil Transportes e Armazéns", source: "adzuna", url: "https://logisticateste.test/vaga/13", score: 80, place: "Guarulhos, SP" },
  b4: { title: "Desenvolvedor(a) JavaScript", company: "Instituto Exemplo", source: "greenhouse", url: "https://job-boards.greenhouse.io/institutoexemplo/jobs/1002", score: 76 },
  b5: { title: "Analista de Sistemas Júnior", company: "Seguros Modelo", source: "lever", url: "https://jobs.lever.co/segurosmodelo/0a1b2c3d-1111-4a4a-8b8b-000000000003", score: 81 },
  b6: { title: "Técnico de TI", company: "Mercado Exemplo", source: "link", url: "https://mercadoexemplo.gupy.io/jobs/7002", score: 66 },
  b7: { title: "Desenvolvedor(a) Mobile Júnior", company: "App Fictício", source: "ashby", url: "https://jobs.ashbyhq.com/appficticio/0a1b2c3d-1111-4a4a-8b8b-000000000004", score: 72 },
  b8: { title: "Estágio em Segurança da Informação", company: "Cofre Teste", source: "greenhouse", url: "https://job-boards.greenhouse.io/cofreteste/jobs/1003", score: 84 },
  b9: { title: "Analista de Produto Júnior", company: "Horizonte Exemplo", source: "himalayas", url: "https://horizonteexemplo.test/jobs/15", score: 61 },
  c1: { title: "Suporte a Clientes em Português", company: "Ajuda Modelo", source: "remotive", url: "https://ajudamodelo.test/jobs/16", score: 55 },
  c2: { title: "Desenvolvedor(a) WordPress", company: "Editora Fictícia", source: "arbeitnow", url: "https://editoraficticia.test/jobs/17", score: 63 },
  c3: { title: "Aprendiz de Tecnologia", company: "Indústria Teste", source: "link", url: "https://industriateste.test/vagas/18", score: 79 },
  // Só na lista de vagas, sem candidatura.
  d1: { title: "Pessoa Desenvolvedora Full Stack Júnior", company: "Nuvem Exemplo", source: "greenhouse", url: "https://job-boards.greenhouse.io/nuvemexemplo/jobs/1004", score: 86, place: "Curitiba, PR" },
  d2: { title: "Estágio em Infraestrutura", company: "Rede Fictícia", source: "himalayas", url: "https://redeficticia.test/jobs/19", score: 73 },
  // Para os formulários que a extensão preenche (tests/extension/forms).
  e1: { title: "Pessoa Desenvolvedora Júnior", company: "Empresa Exemplo Digital", source: "link", url: "https://carreiras.empresaexemplo.test/vagas/101", score: 73 },
  e2: { title: "Estágio em Front-end", company: "Empresa Exemplo Digital", source: "link", url: "https://carreiras.empresaexemplo.test/vagas/102", score: 74 },
  e3: { title: "Auxiliar de Suporte", company: "Empresa Exemplo Digital", source: "link", url: "https://carreiras.empresaexemplo.test/vagas/103", score: 75 },
  e4: { title: "Analista de Dados Júnior", company: "Outra Empresa", source: "link", url: "https://carreiras.outraempresa.test/vagas/7", score: 76 },
};

/** Perguntas de um formulário, uma em cada situação. */
const QUESTIONS = [
  { key: "como conheceu a vaga", question: "Como você conheceu esta vaga?", fieldType: "SELECT", options: ["LinkedIn", "Site da empresa", "Indicação", "Outro"], required: true, status: "PERSON", note: "Falta a sua resposta." },
  { key: "pretensao salarial", question: "Qual a sua pretensão salarial?", fieldType: "NUMBER", required: true, status: "PERSON", note: "Falta a sua resposta." },
  { key: "por que quer trabalhar", question: "Por que você quer trabalhar no Studio Fictício?", fieldType: "LONG_TEXT", required: true, status: "REVIEW", origin: "AI", note: "Rascunho da IA: confira antes de enviar.", answer: "Quero crescer num time que cuida da experiência de quem usa. Nos meus projetos com React e TypeScript, aprendi a medir desempenho e a testar acessibilidade, e vi no anúncio que isso faz parte do dia a dia da equipe." },
  { key: "nivel de ingles", question: "Nível de inglês", fieldType: "SELECT", options: ["Básico", "Intermediário", "Avançado", "Fluente"], required: true, status: "REVIEW", origin: "PROFILE", note: "Confira: o formulário usa uma escala diferente da do seu perfil.", answer: "Intermediário" },
  { key: "autorizacao trabalho", question: "Você tem autorização para trabalhar no Brasil?", fieldType: "YES_NO", required: true, status: "READY", origin: "PROFILE", answer: "Sim" },
  { key: "linkedin", question: "Perfil do LinkedIn", fieldType: "TEXT", status: "READY", origin: "PROFILE", answer: "https://www.linkedin.com/in/ana-teste-farol" },
  { key: "experiencia react", question: "Quantos anos de experiência com React?", fieldType: "NUMBER", required: true, status: "READY", origin: "PERSON", answer: "2" },
  { key: "portfolio", question: "Link do seu portfólio", fieldType: "TEXT", status: "PERSON" },
  { key: "aceite", question: "Li e aceito o aviso de privacidade", fieldType: "CHECKBOX", required: true, status: "PAGE", note: "Aceites são sempre seus, na página." },
  { key: "raca", question: "Como você se identifica em relação à raça/cor?", fieldType: "SELECT", status: "SENSITIVE", note: "Dado sensível: o Farol não responde nem guarda." },
];

type Ids = Record<string, string>;

async function seedJobs(profileId: string, operationId: string): Promise<Ids> {
  const ids: Ids = {};
  for (const [i, [key, j]] of Object.entries(JOBS).entries()) {
    const found = ago(80 - i);
    const posting = normalizePosting(j.source, {
      externalId: `vaga-${key}`, url: j.url, title: j.title, company: j.company, locationText: j.place ?? "Remoto (Brasil)", workMode: j.place ? "HYBRID" : "REMOTE", countryCodes: j.place?.startsWith("Remoto") ? [] : ["BR"],
      employmentFields: j.title.startsWith("Estágio") ? ["Estágio"] : ["CLT"], description: j.description ?? "Vaga fictícia para testes, com React e TypeScript.", postedAt: found,
    });
    const [stored] = await upsertPostings([posting!], { now: found });
    const saved = key.startsWith("e");
    const match = await prisma.opportunityMatch.create({
      data: { profileId, opportunityId: stored!.id, eligibilityStatus: "ELIGIBLE", aiScore: j.score, aiRecommendation: j.score >= 75 ? "STRONG" : j.score >= 60 ? "GOOD" : "PARTIAL", operationIds: saved ? [] : [operationId], foundVia: [j.source], status: saved ? "SAVED" : "NEW", firstMatchedAt: found },
    });
    ids[key] = match.id;
  }
  return ids;
}

export async function seedApplications({ userId, profileId, resumeId }: Account & { resumeId: string }, operationId: string): Promise<{ jobs: Ids; applications: Ids }> {
  const jobs = await seedJobs(profileId, operationId);
  const apps: Ids = {};
  for (const [key, matchId] of Object.entries(jobs)) if (/^[abc]/.test(key)) apps[key] = (await createApplication(userId, profileId, matchId, META)).id;
  const id = (key: string) => apps[key]!;
  const update = (key: string, data: Parameters<typeof prisma.application.update>[0]["data"]) => prisma.application.update({ where: { id: id(key) }, data });

  const letter = await prisma.coverLetter.create({
    data: {
      profileId, matchId: jobs.a1!, title: "Carta — Studio Fictício", language: "pt-BR",
      body: "Olá, equipe do Studio Fictício.\n\nTrabalho com React e TypeScript em projetos acadêmicos e me identifiquei com a vaga de front-end júnior. Gosto de interfaces rápidas e acessíveis e quero crescer num time que revisa código.\n\nFico à disposição para conversar.\n\nAna Beatriz Teste",
    },
  });
  const documents = (key: string, withLetter = false) => setDocuments(userId, id(key), { resumeId, coverLetterId: withLetter ? letter.id : null }, META);
  const ask = async (key: string, questions: typeof QUESTIONS) => {
    await prisma.applicationAnswer.createMany({
      data: questions.map(({ answer, options, ...q }, position) => ({ ...q, options: options ?? [], position, applicationId: id(key), answerEnc: answer ? encodeValues(id(key), q.key, [answer]) : null })),
    });
    await update(key, { questionsAt: ago(1) });
  };
  const ready = QUESTIONS.filter((q) => q.status === "READY");

  // Em preparação: com perguntas a responder, na fila de envio, à espera da aprovação e com o canal por e-mail.
  await documents("a1", true);
  await ask("a1", QUESTIONS);
  await documents("a2", true);
  await ask("a2", ready);
  for (const key of ["a3", "a4", "a5"]) await documents(key);
  await documents("a6", true);
  for (const key of ["a2", "a3", "a4"]) await changeStage(userId, id(key), "AWAITING_APPROVAL", META);
  await prisma.applicationSubmission.create({ data: { applicationId: id("a2"), profileId, method: "EXTENSION", status: "QUEUED" } });
  await update("a4", { origin: "AUTO" });

  // Enviadas nos últimos meses, em cada etapa do processo.
  const sent = async (key: string, days: number, to: Stage = "SENT", milestones: { interviewedAt?: Date; respondedAt?: Date } = {}) => {
    await documents(key, key === "b1");
    if (key === "b1") await ask(key, ready);
    await changeStage(userId, id(key), "SENT", META, { sentAt: ago(days, 3) });
    if (to !== "SENT") await changeStage(userId, id(key), to, META);
    await update(key, milestones);
  };
  const interviewed = (days: number) => ({ interviewedAt: ago(days), respondedAt: ago(days) });
  await sent("b1", 3, "INTERVIEW", interviewed(1));
  await sent("b2", 2);
  await sent("b3", 6, "UNDER_REVIEW", { respondedAt: ago(4) });
  await sent("b4", 12, "INTERVIEW", interviewed(8));
  await sent("b5", 17, "CONFIRMED");
  await sent("b6", 20, "REJECTED", { respondedAt: ago(11) });
  await sent("b7", 33, "REJECTED", interviewed(24));
  await sent("b8", 41, "APPROVED", interviewed(30));
  await sent("b9", 55, "CLOSED");
  await sent("c1", 62, "EXPIRED");
  await sent("c2", 70, "REJECTED", { respondedAt: ago(64) });

  // Um envio que ninguém sabe se saiu.
  await documents("c3");
  await update("c3", { stage: "AWAITING_APPROVAL" });
  await prisma.applicationSubmission.create({ data: { applicationId: id("c3"), profileId, method: "EXTENSION", status: "UNCERTAIN", sentAt: ago(0, 2), url: JOBS.c3!.url, error: "A aba foi fechada antes de o site confirmar." } });

  const picture = await storeApplicationFile({ userId, profileId, kind: "SCREENSHOT", name: "pagina.png", mimeType: "image/png", data: readFileSync("public/icones/farol-512.png") });
  await prisma.applicationSubmission.updateMany({ where: { applicationId: id("b1") }, data: { method: "EXTENSION", evidence: "confirmation_page", url: JOBS.b1!.url, screenshotFileId: picture.id } });
  await addReminder(userId, id("b1"), { kind: "INTERVIEW", title: "Entrevista", dueAt: at(1, "14:00"), leadMinutes: 1440, place: "https://meet.exemplo.test/abc-defg", notes: "Com a líder técnica. Levar o projeto da biblioteca." }, META);
  await addReminder(userId, id("b1"), { kind: "TASK", title: "Fazer o teste de lógica", dueAt: at(-1, "09:00"), leadMinutes: 180, place: null, notes: null }, META);
  await setNotes(userId, id("b1"), "A recrutadora respondeu no mesmo dia.", META);

  // Gmail conectado a um script que não existe.
  await prisma.emailSender.create({
    data: { profileId, secretEnc: encryptField("segredo-ficticio", senderSecretContext(profileId)), url: "https://script.google.com/macros/s/AKfycbFICTICIOFICTICIOFICTICIO/exec", status: "ok", verifiedAt: new Date(), remainingQuota: 96, sentCount: 4, lastSentAt: ago(2) },
  });
  await grantApplicationConsent(userId, profileId, "email_sending", META);
  return { jobs, applications: apps };
}
