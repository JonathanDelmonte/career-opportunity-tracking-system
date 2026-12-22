"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { fail, str, success, type FormState } from "@/lib/forms";
import { pluralize } from "@/lib/utils";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { maxUploadBytes, megabytesLabel } from "@/modules/documents/limits";
import { DocumentRuleError, storeDocument } from "@/modules/documents/service";
import { NotFoundError } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { COLLECTIONS, readFields } from "@/modules/profiles/fields";
import { profileNames } from "@/modules/profiles/naming";
import { skillOptions } from "@/modules/profiles/present";
import { languageName } from "@/lib/languages";
import { readResumeWithAi } from "./ai/read";
import { applyImport, importPayloadSchema, type ApplyResult } from "./apply";
import { ExtractError, extractResumeText } from "./extract";
import { IMPORT_KINDS, itemErrors, reviewItems, reviewPersonal, type ImportItem, type ImportPersonal, type ItemData } from "./items";
import { knownItems } from "./known";
import { parseResumeText } from "./parse";

export interface ImportReviewData {
  profileId: string;
  profileName: string;
  /** O currículo principal do perfil, para ver o resultado no fim. */
  resumeId: string | null;
  fileName: string;
  pages: number | null;
  /** O arquivo ficou guardado em Documentos. */
  stored: boolean;
  /** Idioma do arquivo, quando não é o do perfil. */
  foreignLanguage: string | null;
  personal: ImportPersonal[];
  items: ImportItem[];
  /** Competências que o perfil já tem, para vincular a experiências e projetos. */
  skills: ReturnType<typeof skillOptions>;
  unclassified: string[];
  warnings: string[];
  /** Quem separou as informações: o modelo de IA ou, sem ele, a leitura simples do Farol. */
  reader: {
    model: string | null;
    /** Por que a IA pedida não leu. */
    problem: string | null;
    /** O problema costuma passar sozinho: vale tentar de novo. */
    canRetry: boolean;
  };
}

const PARSES_PER_HOUR = 30;
const UNREADABLE = "Não deu para entender o que foi enviado. Leia o arquivo de novo.";

export async function parseResumeImportAction(_prev: FormState<ImportReviewData>, fd: FormData): Promise<FormState<ImportReviewData>> {
  const user = await requireUser();
  const meta = await requestMeta();
  const profileId = str(fd, "profileId");
  const keepOriginal = fd.get("keepOriginal") === "on";
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Escolha o currículo em PDF ou Word (.docx).");
  const maxBytes = maxUploadBytes();
  if (file.size > maxBytes)
    return fail(`O arquivo passa do limite de ${megabytesLabel(maxBytes)}.`);

  const recent = await prisma.auditLog.count({
    where: { userId: user.id, action: "resume.import.parse", createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (recent >= PARSES_PER_HOUR) return fail("Foram muitas leituras na última hora. Tente de novo mais tarde.");

  let profile;
  try {
    profile = await loadProfileAggregate(user.id, profileId);
  } catch (err) {
    if (err instanceof NotFoundError) return fail("Perfil não encontrado.");
    throw err;
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  let extracted;
  try {
    extracted = await extractResumeText(buffer);
  } catch (err) {
    if (err instanceof ExtractError) return fail(err.message);
    logger.error({ err }, "falha inesperada ao ler currículo");
    return fail("Não deu para ler o arquivo.");
  }
  let parsed = parseResumeText(extracted.text);
  const reader: ImportReviewData["reader"] = { model: null, problem: null, canRetry: false };
  if (fd.get("useAi") === "on") {
    const read = await readResumeWithAi({ userId: user.id, profile, text: extracted.text, local: parsed });
    if (read.ok) {
      parsed = read.parsed;
      reader.model = read.model;
    } else Object.assign(reader, { problem: read.problem, canRetry: read.canRetry });
  }

  let stored = false;
  if (keepOriginal) {
    // Ler de novo o mesmo arquivo não cria outra cópia em Documentos.
    const sha256 = createHash("sha256").update(buffer).digest("hex");
    stored = (await prisma.document.count({ where: { profileId, kind: "RESUME_IMPORT", sha256 } })) > 0;
    if (!stored)
      try {
        await storeDocument({ userId: user.id, profileId, kind: "RESUME_IMPORT", fileName: file.name, data: buffer, meta });
        stored = true;
      } catch (err) {
        if (!(err instanceof DocumentRuleError)) throw err;
        parsed.warnings.push(`O arquivo não foi guardado em Documentos. ${err.message}`);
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
      keptOriginal: stored,
      ai: Boolean(reader.model),
    },
    ...meta,
  });

  const main = await prisma.resume.findFirst({ where: { profileId, kind: "MASTER" }, select: { id: true } });
  const language = parsed.detectedLanguage;

  return success<ImportReviewData>(undefined, {
    profileId,
    profileName: profileNames({ label: profile.label, fullName: profile.personal?.fullName }).name,
    resumeId: main?.id ?? null,
    fileName: file.name.slice(0, 120),
    pages: extracted.pages,
    stored,
    foreignLanguage: language && !profile.primaryLanguage.startsWith(language) ? languageName(language).toLowerCase() : null,
    personal: reviewPersonal(parsed, profile.personal ?? {}),
    items: reviewItems(parsed, knownItems(profile)),
    skills: skillOptions(profile),
    unclassified: parsed.unclassified,
    warnings: parsed.warnings,
    reader,
  });
}

/** Confere um item corrigido na revisão, com as regras do perfil. Não grava nada. */
export async function checkImportItemAction(_prev: FormState<ItemData>, fd: FormData): Promise<FormState<ItemData>> {
  await requireUser();
  const kind = IMPORT_KINDS.find((k) => k === str(fd, "_kind"));
  if (!kind) return fail("Este tipo de item não é aceito.");
  const data = readFields(fd, COLLECTIONS[kind].fields);
  const errors = itemErrors(kind, data);
  return errors ? fail("Revise os campos destacados.", errors, data) : success(undefined, data);
}

export async function applyResumeImportAction(_prev: FormState<ApplyResult>, fd: FormData): Promise<FormState<ApplyResult>> {
  const user = await requireUser();
  const raw = str(fd, "payload");
  if (!raw || raw.length > 1_000_000) return fail(UNREADABLE);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return fail(UNREADABLE);
  }
  const parsed = importPayloadSchema.safeParse(json);
  if (!parsed.success) return fail(UNREADABLE);
  if (!parsed.data.items.length && !Object.keys(parsed.data.personal).length) return fail("Escolha pelo menos um item.");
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
  const message = problems ? `${pluralize(total, "item adicionado", "itens adicionados")}. ${problems === 1 ? "Um precisa" : `${problems} precisam`} de ajuste.` : undefined;
  return { ok: problems === 0, message, data: result, nonce: Date.now() };
}
