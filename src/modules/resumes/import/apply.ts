import "server-only";
import { z } from "zod";
import { toDateInput } from "@/lib/dates";
import { fieldErrorsFrom, withoutNull, type FieldErrors } from "@/lib/forms";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { assertProfileOwner } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { saveCollectionItem } from "@/modules/profiles/collections-service";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { personalSchema } from "@/modules/profiles/schemas";
import { completeItem, IMPORT_KINDS, PERSONAL_IMPORT_FIELDS, type PersonalImportField } from "./items";

// Folgados de propósito: quem confere cada campo, com a mensagem certa, são as regras do perfil.
const text = (max: number) => z.string().max(max).overwrite(withoutNull);
const value = z.union([text(20_000), z.number(), z.boolean(), z.null(), z.array(text(5_000)).max(200)]);

export const importPayloadSchema = z.object({
  profileId: z.string().min(1).max(40),
  personal: z.partialRecord(z.enum(PERSONAL_IMPORT_FIELDS), text(3000)).default({}),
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
      result.personalError = { message: "Revise os dados pessoais destacados.", fieldErrors: fieldErrorsFrom(parsed.error) };
    }
  }

  // 2. Itens, na ordem em que dependem uns dos outros (competências antes das experiências).
  const order = new Map(IMPORT_KINDS.map((k, i) => [k, i]));
  const items = [...payload.items].sort((a, b) => order.get(a.kind)! - order.get(b.kind)!);
  for (const item of items) {
    const r = await saveCollectionItem({ userId, profileId, kind: item.kind, itemId: null, raw: completeItem(item.kind, item.data), meta });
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
