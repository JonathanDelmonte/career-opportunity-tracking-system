import "server-only";
import { z } from "zod";
import type { MarketReport, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/modules/profiles/access";
import { marketContext } from "../context";
import { MAX_COMPARED } from "../markets";
import { occupationBySlug } from "../occupations";
import { comparedCountries } from "../params";
import { countriesReport, occupationReport } from "./build";
import { readReport, type ReportData } from "./model";
import type { Reading } from "./reading";

/** Relatórios salvos de um perfil. */

/** Um relatório ocupa cerca de 30 KB: o limite protege o banco gratuito. */
export const REPORTS_MAX = 50;

const occupation = z.string().refine((slug) => occupationBySlug(slug), "Escolha uma profissão da lista.");
/** Só códigos que as fontes acompanham, sem repetição. */
const countries = z
  .array(z.string())
  .transform((codes) => (codes.length ? comparedCountries(codes.join(",")) : []))
  .pipe(z.array(z.string()).min(2, "Escolha pelo menos dois países.").max(MAX_COMPARED));

export const reportInput = z.discriminatedUnion("kind", [z.object({ kind: z.literal("COUNTRIES"), countries, occupation }), z.object({ kind: z.literal("OCCUPATION"), occupation })]);
export type ReportInput = z.infer<typeof reportInput>;

export class ReportLimitError extends Error {
  constructor() {
    super(`Este perfil já tem ${REPORTS_MAX} relatórios. Exclua um para criar outro.`);
    this.name = "ReportLimitError";
  }
}

export async function createReport(userId: string, profileId: string, input: ReportInput, now = new Date()): Promise<{ id: string; title: string }> {
  const context = await marketContext(userId, profileId);
  if (!context) throw new NotFoundError("Perfil não encontrado");
  if ((await prisma.marketReport.count({ where: { profileId } })) >= REPORTS_MAX) throw new ReportLimitError();
  const { kind, ...params } = input;
  const chosen = occupationBySlug(input.occupation)!;
  const { title, data } = input.kind === "COUNTRIES" ? await countriesReport(input.countries, chosen, context, now) : await occupationReport(chosen, now);
  return prisma.marketReport.create({ data: { profileId, kind, title, params, data: data as unknown as Prisma.InputJsonValue }, select: { id: true, title: true } });
}

export interface ReportItem {
  id: string;
  kind: MarketReport["kind"];
  title: string;
  createdAt: Date;
  /** Já tem a leitura por IA. */
  read: boolean;
}

export async function listReports(profileId: string): Promise<ReportItem[]> {
  const rows = await prisma.marketReport.findMany({ where: { profileId }, orderBy: { createdAt: "desc" }, select: { id: true, kind: true, title: true, createdAt: true, analyzedAt: true } });
  return rows.map(({ analyzedAt, ...r }) => ({ ...r, read: analyzedAt !== null }));
}

export interface ReportView extends Omit<ReportItem, "read"> {
  profile: { id: string; label: string };
  input: ReportInput | null;
  data: ReportData;
  reading: Reading | null;
  readAt: Date | null;
}

/** Null quando o relatório não é da conta ou foi salvo em um formato que não se lê mais. */
export async function findReport(userId: string, id: string): Promise<ReportView | null> {
  const row = await prisma.marketReport.findFirst({ where: { id, profile: { userId } }, include: { profile: { select: { id: true, label: true } } } });
  const data = row && readReport(row.data);
  if (!data) return null;
  const input = reportInput.safeParse({ kind: row.kind, ...(row.params as object) });
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    createdAt: row.createdAt,
    profile: row.profile,
    input: input.success ? input.data : null,
    data,
    reading: row.analysis as unknown as Reading | null,
    readAt: row.analyzedAt,
  };
}

/** Exclui e devolve o perfil do relatório. */
export async function deleteReport(userId: string, id: string): Promise<{ profileId: string }> {
  const report = await prisma.marketReport.findFirst({ where: { id, profile: { userId } }, select: { profileId: true } });
  if (!report) throw new NotFoundError("Relatório não encontrado");
  await prisma.marketReport.deleteMany({ where: { id } });
  return report;
}
