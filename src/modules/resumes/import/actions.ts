"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { fail, str, success, type FormState } from "@/lib/forms";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { maxUploadBytes, megabytesLabel } from "@/modules/documents/limits";
import { DocumentRuleError, storeDocument } from "@/modules/documents/service";
import { NotFoundError } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { applyImport, importPayloadSchema, PERSONAL_IMPORT_FIELDS, type ApplyResult, type PersonalImportField } from "./apply";
import { ExtractError, extractResumeText } from "./extract";
import { toMonthInput } from "@/lib/dates";
import { importKey } from "./keys";
import { fold } from "./dates";
import { parseResumeText, type ParsedResume } from "./parse";

export interface ImportReviewData {
  profileId: string;
  fileName: string;
  fileType: "pdf" | "docx";
  pages: number | null;
  documentId: string | null;
  parsed: ParsedResume;
  current: Record<PersonalImportField, string>;
  existingSkills: string[];
  existingLanguages: string[];
  /** Chaves de itens que já existem no perfil (para sinalizar possíveis duplicatas). */
  existingKeys: string[];
}

const PARSES_PER_HOUR = 30;

export async function parseResumeImportAction(_prev: FormState<ImportReviewData>, fd: FormData): Promise<FormState<ImportReviewData>> {
  const user = await requireUser();
  const meta = await requestMeta();
  const profileId = str(fd, "profileId");
  const keepOriginal = fd.get("keepOriginal") === "on";
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Selecione um arquivo PDF ou DOCX.", { file: ["Selecione um arquivo"] });
  const maxBytes = maxUploadBytes();
  if (file.size > maxBytes)
    return fail(`O arquivo excede o limite de ${megabytesLabel(maxBytes)}.`, { file: [`Máximo de ${megabytesLabel(maxBytes)}`] });

  const recent = await prisma.auditLog.count({
    where: { userId: user.id, action: "resume.import.parse", createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (recent >= PARSES_PER_HOUR) return fail("Muitas importações na última hora. Tente novamente mais tarde.");

  let profile;
  try {
    profile = await loadProfileAggregate(user.id, profileId);
  } catch (err) {
    if (err instanceof NotFoundError) return fail("Perfil não encontrado.", { profileId: ["Selecione um perfil"] });
    throw err;
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  let extracted;
  try {
    extracted = await extractResumeText(buffer);
  } catch (err) {
    if (err instanceof ExtractError) return fail(err.message, { file: [err.message] });
    logger.error({ err }, "falha inesperada ao ler currículo");
    return fail("Não foi possível ler o arquivo.");
  }
  const parsed = parseResumeText(extracted.text);

  let documentId: string | null = null;
  if (keepOriginal) {
    try {
      const doc = await storeDocument({
        userId: user.id,
        profileId,
        kind: "RESUME_IMPORT",
        fileName: file.name,
        data: buffer,
        notes: "Arquivo original enviado na importação de currículo.",
        meta,
      });
      documentId = doc.id;
    } catch (err) {
      if (!(err instanceof DocumentRuleError)) throw err;
      parsed.warnings.push(`O arquivo original não foi guardado: ${err.message}`);
    }
  }

  await audit({
    action: "resume.import.parse",
    userId: user.id,
    profileId,
    entityType: "profile",
    entityId: profileId,
    metadata: {
      type: extracted.type,
      pages: extracted.pages,
      sections: parsed.sectionsFound,
      counts: {
        experiences: parsed.experiences.length,
        education: parsed.education.length,
        projects: parsed.projects.length,
        certifications: parsed.certifications.length,
        skills: parsed.skills.length,
        languages: parsed.languages.length,
      },
      keptOriginal: Boolean(documentId),
    },
    ...meta,
  });

  const per = profile.personal;
  const current = Object.fromEntries(
    PERSONAL_IMPORT_FIELDS.map((f) => [f, String((per as Record<string, unknown> | null)?.[f] ?? "")]),
  ) as Record<PersonalImportField, string>;

  return success<ImportReviewData>("Arquivo lido. Revise os itens antes de aplicar.", {
    profileId,
    fileName: file.name.slice(0, 120),
    fileType: extracted.type,
    pages: extracted.pages,
    documentId,
    parsed,
    current,
    existingSkills: profile.skills.map((s) => fold(s.name)),
    existingLanguages: profile.languages.map((l) => l.language),
    existingKeys: [
      ...profile.experiences.map((e) => importKey.experience(e.title, e.organization, toMonthInput(e.startDate))),
      ...profile.educations.map((e) => importKey.education(e.institution, e.course ?? "")),
      ...profile.projects.map((p) => importKey.project(p.name)),
      ...profile.certifications.map((c) => importKey.certification(c.name, c.issuer)),
    ],
  });
}

export async function applyResumeImportAction(_prev: FormState<ApplyResult>, fd: FormData): Promise<FormState<ApplyResult>> {
  const user = await requireUser();
  const raw = str(fd, "payload");
  if (!raw || raw.length > 1_000_000) return fail("Dados de importação inválidos.");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return fail("Dados de importação inválidos.");
  }
  const parsed = importPayloadSchema.safeParse(json);
  if (!parsed.success) return fail("Dados de importação inválidos.");
  if (!parsed.data.items.length && !Object.keys(parsed.data.personal).length) return fail("Selecione ao menos um item para aplicar.");
  let result: ApplyResult;
  try {
    result = await applyImport(user.id, parsed.data, await requestMeta());
  } catch (err) {
    if (err instanceof NotFoundError) return fail("Perfil não encontrado.");
    throw err;
  }
  revalidatePath("/", "layout");
  const total = result.applied.length + result.personalApplied.length;
  const problems = result.failed.length + (result.personalError ? 1 : 0);
  const message = problems
    ? `${total} ${total === 1 ? "item aplicado" : "itens aplicados"}; ${problems} ${problems === 1 ? "precisa" : "precisam"} de revisão.`
    : `${total} ${total === 1 ? "item aplicado" : "itens aplicados"} ao perfil.`;
  return { ok: problems === 0, message, data: result, nonce: Date.now() };
}
