import { prisma } from "@/lib/db";
import { connectExtension } from "@/modules/applications/extension/connections";
import { acceptPrivacyPolicy } from "@/modules/auth/consent";
import { createSession } from "@/modules/auth/session-store";
import { createOperation } from "@/modules/operations/service";
import { saveCollectionItem } from "@/modules/profiles/collections-service";
import type { CollectionKind } from "@/modules/profiles/fields";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { runOperation } from "@/modules/search/runner";
import { jobOperation, makeProfile, makeUser, META, personalInput } from "../../integration/helpers";
import { day } from "../dates";

/** Contas fictícias: Ana, com o perfil completo, e Caio, um menor sem a autorização do responsável. */

export interface Account {
  userId: string;
  profileId: string;
  /** Sessão já aberta, para os roteiros não passarem pelo login. */
  session: string;
}

async function account(name: string, email: string, birthDate: string, personal: Record<string, string>): Promise<Account> {
  const userId = await makeUser(email, name);
  const { id: profileId } = await makeProfile(userId, { label: name, fullName: name, birthDate });
  await acceptPrivacyPolicy(userId, META);
  await updatePersonal(userId, profileId, personalInput({ fullName: name, birthDate, contactEmail: email, ...personal }), META);
  return { userId, profileId, session: (await createSession(userId, META)).token };
}

const yearsFrom = (date: string, years: number) => `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;

/** 16 anos e meio, em qualquer dia em que o teste rode. */
export const seedMinor = () => account("Caio Teste", "caio@example.com", yearsFrom(day(-200), -16), {});

export async function seedAna(): Promise<Account & { resumeId: string; extensionToken: string }> {
  const ana = await account("Ana Beatriz Teste", "ana@example.com", "2001-04-12", { phone: "(11) 98888-0000", state: "SP", city: "São Paulo", linkedinUrl: "linkedin.com/in/ana-teste-farol", githubUrl: "github.com/ana-teste-farol" });
  const { userId, profileId } = ana;
  await fillProfile(userId, profileId);
  await prisma.profilePreferences.update({ where: { profileId }, data: { desiredAreas: ["Tecnologia", "Design"] } });
  // Sem espera entre envios nem horário: os roteiros mudam os limites que quiserem ver.
  await prisma.applicationSettings.create({ data: { profileId, dailyLimit: 50, weeklyLimit: 200, sourceDailyLimit: 50, operationDailyLimit: 50, minIntervalMinutes: 0, windowStart: 0, windowEnd: 0, formAutoSubmit: true } });
  const extensionToken = await connectExtension(userId, profileId, { consent: true }, { ipAddress: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36" });
  const resume = await prisma.resume.findFirstOrThrow({ where: { profileId, kind: "MASTER" }, select: { id: true } });
  return { ...ana, resumeId: resume.id, extensionToken };
}

async function fillProfile(userId: string, profileId: string): Promise<void> {
  const save = async (kind: CollectionKind, raw: Record<string, unknown>) => {
    const result = await saveCollectionItem({ userId, profileId, kind, itemId: null, raw, meta: META });
    if (!result.ok) throw new Error(`${kind}: ${result.message} ${JSON.stringify(result.fieldErrors)}`);
    return result.id;
  };
  const skill = (name: string, category: string, status: string, level: string | null, group: string, evidence = "") => save("skill", { name, category, status, level, group, evidence });
  const react = await skill("React", "TECHNOLOGY", "PRACTICED", "INTERMEDIATE", "Front-end");
  const typescript = await skill("TypeScript", "TECHNOLOGY", "PROVEN", "INTERMEDIATE", "Front-end", "Usado diariamente no estágio e no projeto Farolete.");
  const javascript = await skill("JavaScript", "TECHNOLOGY", "PRACTICED", "INTERMEDIATE", "Front-end");
  const node = await skill("Node.js", "TECHNOLOGY", "PRACTICED", "BASIC", "Back-end");
  const sql = await skill("SQL", "TECHNOLOGY", "PRACTICED", "BASIC", "Back-end");
  await skill("Python", "TECHNOLOGY", "LEARNING", "BASIC", "Back-end");
  await skill("Docker", "TOOL", "LEARNING", null, "Ferramentas");
  const git = await skill("Git", "TOOL", "PRACTICED", "INTERMEDIATE", "Ferramentas");
  await skill("Comunicação", "SOFT", "PRACTICED", null, "Comportamentais");
  await save("experience", {
    type: "INTERNSHIP", workMode: "HYBRID", title: "Estagiária de Desenvolvimento", organization: "Empresa Exemplo Ltda",
    location: "", startDate: "2025-03", endDate: null, isCurrent: true,
    description: "Desenvolvimento de telas internas em React e TypeScript com revisão de código da equipe.",
    highlights: ["Criei componentes reutilizáveis de formulário em React", "Escrevi testes automatizados para telas de cadastro"],
    technologies: ["React", "TypeScript", "Git"], url: "", repositoryUrl: "", skillIds: [react, typescript, git],
  });
  await save("experience", {
    type: "VOLUNTEER", workMode: "ONSITE", title: "Monitora de Informática", organization: "Biblioteca Comunitária Exemplo",
    location: "", startDate: "2023-02", endDate: "2024-12", isCurrent: false,
    description: "Apoio a pessoas da comunidade no uso de computadores e planilhas.",
    highlights: ["Organizei oficinas semanais de informática básica"], technologies: ["Excel"], url: "", repositoryUrl: "", skillIds: [],
  });
  await save("project", {
    name: "Farolete", kind: "PERSONAL", role: "Desenvolvedora", url: "", repositoryUrl: "", startDate: "2024-06", endDate: null, isOngoing: true, isLive: true,
    description: "Aplicação web para organizar listas de estudo, com API em Node.js e banco PostgreSQL.",
    highlights: ["API REST em Node.js com autenticação", "Interface em React com TypeScript"],
    technologies: ["Node.js", "PostgreSQL", "React", "TypeScript"], skillIds: [node, typescript, react, sql, javascript],
  });
  await save("education", {
    level: "GRADUACAO", status: "IN_PROGRESS", institution: "Universidade Exemplo", degree: "Bacharelado", course: "Ciência da Computação",
    currentPeriod: "5º semestre", startDate: "2023-02", endDate: yearsFrom(day(), 1).slice(0, 7), shift: "EVENING", city: "", state: "", countryCode: "BR", description: "", highlights: [],
  });
  await save("language", { language: "pt", level: "NATIVE", certificate: "", notes: "" });
  await save("language", { language: "en", level: "B1", certificate: "", notes: "" });
  await save("instruction", { title: "Tom das cartas", scope: "COVER_LETTER", isActive: true, content: "Escreva de forma direta e cordial, sem exageros, em no máximo quatro parágrafos." });
}

/** A busca de vagas da Ana, já com uma rodada feita sobre as fontes gravadas. */
export async function seedJobSearch({ userId, profileId }: Account): Promise<string> {
  const input = jobOperation({ name: "Desenvolvimento web", keywords: ["developer", "Junior Frontend Developer", "Estágio em Desenvolvimento"], countries: ["BR"], maxAgeDays: 30, sources: ["remotive", "arbeitnow", "himalayas"], autoRun: true });
  const operation = await createOperation(userId, profileId, input, { consent: true, meta: META });
  const run = await runOperation(operation.id, "SCHEDULE", { deadline: Date.now() + 60_000 });
  if (run.status !== "SUCCESS") throw new Error(`Busca de vagas: ${JSON.stringify(run)}`);
  return operation.id;
}
