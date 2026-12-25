import path from "node:path";
import { prisma } from "@/lib/db";
import { jsonStream } from "@/lib/json-stream";
import type { RequestMeta } from "@/modules/audit/audit";
import { createAccount } from "@/modules/auth/service";
import { eventOperationSchema } from "@/modules/operations/event-schemas";
import { operationSchema } from "@/modules/operations/schemas";
import { createProfile } from "@/modules/profiles/profile-service";
import { createProfileSchema, personalSchema } from "@/modules/profiles/schemas";
import { assertTestDatabaseUrl } from "../test-env";

/** IP reservado para documentação (RFC 5737): nunca um endereço real. */
export const META: RequestMeta = { ipAddress: "203.0.113.10", userAgent: "vitest/integration" };

/** Frase-senha de teste (14+ caracteres, aceita pela política). */
export const PASSWORD = "Correnteza de vidro 42";

/** Apaga todas as tabelas do banco de testes (nunca roda fora de um banco "*test*"). */
export async function resetDatabase(): Promise<void> {
  assertTestDatabaseUrl(process.env.DATABASE_URL);
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (rows.length === 0) return;
  const tables = rows.map((r) => `"public"."${r.tablename.replaceAll('"', '""')}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables} CASCADE`);
}

export async function makeUser(email: string, name = "Pessoa de Teste"): Promise<string> {
  const r = await createAccount({ email, name, password: PASSWORD }, META);
  if (!r.ok) throw new Error(r.error);
  return r.userId;
}

export async function makeProfile(
  userId: string,
  overrides: Partial<Record<"label" | "fullName" | "birthDate" | "city" | "state", string>> = {},
) {
  const input = createProfileSchema.parse({
    label: "Perfil de teste",
    relation: "SELF",
    fullName: "Ana Beatriz Teste",
    birthDate: "2000-05-10",
    countryOfResidence: "BR",
    state: "MG",
    city: "Belo Horizonte",
    nationalities: ["BR"],
    ...overrides,
  });
  return createProfile(userId, input, META);
}

/** Formulário de operação de vagas preenchido só com o nome e o que o teste pedir. */
export const jobOperation = (over: Record<string, unknown> = {}) =>
  operationSchema.parse({
    name: "Busca", objective: "", keywords: [], excludedKeywords: [], searchDescription: false, areas: [], countries: [], excludedCountries: [], cities: [], workModes: [], contractTypes: [], seniorities: [], languages: [],
    salaryMin: null, salaryCurrency: null, salaryPeriod: null, maxAgeDays: null, sources: ["remotive"], boards: [], intervalMinutes: 30, autoRun: false, notify: true, ...over,
  });

/** O mesmo, de eventos. */
export const eventOperation = (over: Record<string, unknown> = {}) =>
  eventOperationSchema.parse({
    name: "Eventos", objective: "", categories: [], keywords: [], excludedKeywords: [], places: [], cities: [], excludedCountries: [], formats: [], horizonDays: 180, freeOnly: false, languages: [],
    sources: ["agendatech"], intervalMinutes: 720, autoRun: true, notify: true, ...over,
  });

/** O arquivo que a pessoa baixa em "Exportar meus dados", já lido. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- o conteúdo é conferido campo a campo nos testes
export async function exportedAccount(userId: string): Promise<any> {
  // Só aqui: a exportação puxa quase todos os módulos, e a maioria dos testes não precisa dela.
  const { exportAccountData } = await import("@/modules/account/service");
  return new Response(jsonStream(await exportAccountData(userId, META))).json();
}

/** Dados pessoais fictícios (telefone e e-mail de exemplo). */
export function personalInput(overrides: Record<string, unknown> = {}) {
  return personalSchema.parse({
    fullName: "Ana Beatriz Teste",
    birthDate: "2000-05-10",
    countryOfResidence: "BR",
    state: "MG",
    city: "Belo Horizonte",
    contactEmail: "ana.contato@example.com",
    phone: "(31) 98888-7777",
    address: "Rua Exemplo, 100",
    headline: "Desenvolvedora em formação",
    summary: "Resumo profissional de teste.",
    ...overrides,
  });
}

/** Caminho do arquivo criptografado no armazenamento local (mesma regra do driver). */
export function storedFilePath(storageKey: string): string {
  return path.join(path.resolve(process.env.STORAGE_DIR ?? ""), storageKey.slice(0, 2), `${storageKey}.bin`);
}
