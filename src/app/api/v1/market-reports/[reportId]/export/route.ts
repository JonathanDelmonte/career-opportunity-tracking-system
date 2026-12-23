import { type NextRequest } from "next/server";
import { DEFAULT_TIME_ZONE, todayParts } from "@/lib/dates";
import { fileHeaders } from "@/lib/download";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { getAuthenticatedUser } from "@/modules/auth/dal";
import { reportCsv, withFullLinks } from "@/modules/market/reports/model";
import { renderReportPdf } from "@/modules/market/reports/render-pdf";
import { findReport } from "@/modules/market/reports/service";

/** Relatório de mercado em PDF ou em planilha (CSV). */
export async function GET(request: NextRequest, ctx: { params: Promise<{ reportId: string }> }) {
  const user = await getAuthenticatedUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  if (!(await hasCurrentPrivacyConsent(user.id)))
    return new Response("Aceite a política de privacidade para continuar: abra o Farol e entre novamente.", { status: 403 });
  const { reportId } = await ctx.params;
  const format = request.nextUrl.searchParams.get("format") === "csv" ? "csv" : "pdf";
  try {
    const found = await findReport(user.id, reportId);
    if (!found) return new Response("Relatório não encontrado", { status: 404 });
    const report = { ...found, data: withFullLinks(found.data, env().APP_URL) };
    const data = format === "csv" ? Buffer.from(reportCsv(report.data), "utf8") : await renderReportPdf(report);
    await audit({ action: "market.report.export", userId: user.id, profileId: report.profile.id, entityType: "marketReport", entityId: report.id, metadata: { format }, ...(await requestMeta()) });
    const { year, month, day } = todayParts(DEFAULT_TIME_ZONE, report.createdAt);
    const name = `Relatório - ${report.title.replace(/[\\/:*?"<>|]+/g, " -")} - ${[year, month, day].map((n) => String(n).padStart(2, "0")).join("-")}.${format}`;
    return new Response(new Uint8Array(data), { headers: fileHeaders({ name, mimeType: format === "csv" ? "text/csv; charset=utf-8" : "application/pdf", size: data.length }) });
  } catch (err) {
    logger.error({ err, reportId, format }, "falha ao gerar o arquivo do relatório");
    return new Response("Falha ao gerar o arquivo", { status: 500 });
  }
}
