import "server-only";
import { z } from "zod";
import { toDateInput } from "@/lib/dates";
import type { FieldErrors } from "@/lib/forms";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { assertProfileOwner } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { saveCollectionItem } from "@/modules/profiles/collections-service";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { personalSchema } from "@/modules/profiles/schemas";

export const PERSONAL_IMPORT_FIELDS = [
  "fullName",
  "contactEmail",
  "phone",
  "linkedinUrl",
  "githubUrl",
  "websiteUrl",
  "city",
  "state",
  "headline",
  "summary",
] as const;
export type PersonalImportField = (typeof PERSONAL_IMPORT_FIELDS)[number];

export const IMPORT_KINDS = ["skill", "language", "education", "experience", "project", "certification"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

const DEFAULTS: Record<ImportKind, Record<string, unknown>> = {
  skill: { level: null, evidence: null, group: null },
  language: { certificate: null, notes: null },
  education: {
    degree: null, currentPeriod: null, shift: null, city: null, state: null, countryCode: null, description: null, highlights: [], translations: null,
  },
  experience: {
    workMode: null, projectName: null, client: null, location: null, description: null, highlights: [], technologies: [], url: null,
    repositoryUrl: null, skillIds: [], translations: null, isCurrent: false,
  },
  project: {
    role: null, url: null, repositoryUrl: null, isLive: false, technologies: [], description: null, highlights: [], skillIds: [], translations: null,
    isOngoing: false,
  },
  certification: { workloadHours: null, credentialId: null, credentialUrl: null, description: null, skillIds: [], translations: null },
};

const value = z.union([z.string().max(5000), z.number(), z.boolean(), z.null(), z.array(z.string().max(600)).max(30)]);

export const importPayloadSchema = z.object({
  profileId: z.string().min(1).max(40),
  personal: z.partialRecord(z.enum(PERSONAL_IMPORT_FIELDS), z.string().max(3000)).default({}),
  items: z
    .array(
      z.object({
        key: z.string().min(1).max(40),
        kind: z.enum(IMPORT_KINDS),
        data: z.record(z.string().max(40), value),
      }),
    )
    .max(300)
    .default([]),
});
export type ImportPayload = z.infer<typeof importPayloadSchema>;

export interface ApplyResult {
  applied: string[];
  failed: { key: string; message: string; fieldErrors?: FieldErrors }[];
  personalApplied: PersonalImportField[];
  personalError: { message: string; fieldErrors?: FieldErrors } | null;
}

function clean(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) out[k] = typeof v === "string" && v.trim() === "" ? null : v;
  return out;
}

/** Aplica ao perfil somente o que o usuário revisou e selecionou. Cada item passa pelas mesmas validações dos formulários. */
export async function applyImport(userId: string, payload: ImportPayload, meta: RequestMeta): Promise<ApplyResult> {
  const { profileId } = payload;
  await assertProfileOwner(userId, profileId);
  const result: ApplyResult = { applied: [], failed: [], personalApplied: [], personalError: null };

  // 1. Dados pessoais: mescla os campos escolhidos sobre os atuais e valida o conjunto.
  const fields = Object.keys(payload.personal) as PersonalImportField[];
  if (fields.length) {
    const p = await loadProfileAggregate(userId, profileId);
    const cur = p.personal;
    const merged = {
      fullName: cur?.fullName ?? "",
      preferredName: cur?.preferredName ?? null,
      birthDate: cur?.birthDate ? toDateInput(cur.birthDate) : null,
      countryOfResidence: cur?.countryOfResidence ?? null,
      state: cur?.state ?? null,
      city: cur?.city ?? null,
      contactEmail: cur?.contactEmail ?? null,
      phone: cur?.phone ?? null,
      address: cur?.address ?? null,
      linkedinUrl: cur?.linkedinUrl ?? null,
      githubUrl: cur?.githubUrl ?? null,
      portfolioUrl: cur?.portfolioUrl ?? null,
      websiteUrl: cur?.websiteUrl ?? null,
      headline: cur?.headline ?? null,
      summary: cur?.summary ?? null,
      translations: (cur?.translations as Record<string, Record<string, string>> | null) ?? null,
      ...payload.personal,
    };
    const parsed = personalSchema.safeParse(merged);
    if (parsed.success) {
      await updatePersonal(userId, profileId, parsed.data, meta);
      result.personalApplied = fields;
    } else {
      const fieldErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) (fieldErrors[issue.path.join(".")] ??= []).push(issue.message);
      result.personalError = { message: "Revise os dados pessoais destacados.", fieldErrors };
    }
  }

  // 2. Itens, na ordem em que dependem uns dos outros (competências antes das experiências).
  const order = new Map(IMPORT_KINDS.map((k, i) => [k, i]));
  const items = [...payload.items].sort((a, b) => order.get(a.kind)! - order.get(b.kind)!);
  for (const item of items) {
    const raw = { ...DEFAULTS[item.kind], ...clean(item.data) };
    const r = await saveCollectionItem({ userId, profileId, kind: item.kind, itemId: null, raw, meta });
    if (r.ok) result.applied.push(item.key);
    else result.failed.push({ key: item.key, message: r.message, fieldErrors: r.fieldErrors });
  }

  const counts: Record<string, number> = {};
  for (const item of payload.items) if (result.applied.includes(item.key)) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  await audit({
    action: "resume.import.apply",
    userId,
    profileId,
    entityType: "profile",
    entityId: profileId,
    metadata: { counts, personalFields: result.personalApplied, failed: result.failed.length },
    ...meta,
  });
  return result;
}
