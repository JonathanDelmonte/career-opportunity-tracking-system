import { type NextRequest } from "next/server";
import { asTemplate, type ResumeTemplateKey } from "@/modules/resumes/config";
import { getAuthenticatedUser } from "@/modules/auth/dal";
import { hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { NotFoundError } from "@/modules/profiles/access";
import { getVersion, snapshotResume } from "@/modules/resumes/service";
import { renderResumePdf } from "@/modules/resumes/render-pdf";
import { renderResumeDocx } from "@/modules/resumes/render-docx";
import { audit } from "@/modules/audit/audit";
import { logger } from "@/lib/logger";
import type { ResumeModel } from "@/modules/resumes/model";

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

function filename(name: string, language: string, ext: string) {
  const ascii = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `Curriculo-${ascii || "perfil"}-${language}.${ext}`;
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ resumeId: string }> }) {
  const user = await getAuthenticatedUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  // Mesma regra das páginas: sem o aceite da política vigente, nada é processado (exportação de
  // dados e download de documentos continuam livres, por serem direitos do titular).
  if (!(await hasCurrentPrivacyConsent(user.id)))
    return new Response("Aceite a política de privacidade para continuar: abra o Farol e entre novamente.", { status: 403 });
  const { resumeId } = await ctx.params;
  const sp = request.nextUrl.searchParams;
  const format = sp.get("format") === "docx" ? "docx" : "pdf";
  const versionId = sp.get("version");
  const inline = sp.get("inline") === "1" && format === "pdf";
  const meta = {
    ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: request.headers.get("user-agent"),
  };

  try {
    let model: ResumeModel;
    let template: ResumeTemplateKey;
    let profileId: string;
    let versionNumber: number;
    if (versionId) {
      const v = await getVersion(user.id, resumeId, versionId);
      model = v.content.model;
      template = asTemplate(v.content.template);
      profileId = v.resume.profileId;
      versionNumber = v.version.number;
    } else {
      // Exportar o estado atual registra uma versão imutável (sem duplicar conteúdo idêntico).
      const snap = await snapshotResume(user.id, resumeId, { origin: "EXPORT", label: format === "pdf" ? "PDF baixado" : "Word baixado" }, meta);
      model = snap.model;
      template = snap.resume.template;
      profileId = snap.resume.profileId;
      versionNumber = snap.version.number;
    }
    const body = format === "pdf" ? await renderResumePdf(model, template) : await renderResumeDocx(model, template);
    await audit({
      action: "resume.export",
      userId: user.id,
      profileId,
      entityType: "resume",
      entityId: resumeId,
      metadata: { format, version: versionNumber, inline },
      ...meta,
    });
    const name = filename(model.name, model.language, format);
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": MIME[format],
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Não encontrado", { status: 404 });
    logger.error({ err }, "falha ao exportar currículo");
    return new Response("Falha ao gerar o arquivo", { status: 500 });
  }
}
