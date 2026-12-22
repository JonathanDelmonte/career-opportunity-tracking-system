"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { bool, echoValues, fail, invalid, lines, optInt, optStr, str, strList, success, type FormState } from "@/lib/forms";
import { safeNext } from "@/lib/safe-next";
import { TRANSLATION_LANGS } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { requestMeta } from "@/modules/audit/request-meta";
import { assertProfileOwner, NotFoundError } from "./access";
import { COLLECTION_KINDS, COLLECTIONS, readFields, readTranslations, type CollectionKind } from "./fields";
import { deleteCollectionItem, saveCollectionItem } from "./collections-service";
import {
  activateProfile,
  createProfile,
  deleteProfile,
  followProfile,
  ProfileLimitError,
  revokeGuardianConsent,
  saveGuardian,
  updatePersonal,
  updatePreferences,
  updateProfileSettings,
} from "./profile-service";
import { createProfileSchema, guardianSchema, personalSchema, preferencesSchema, profileSettingsSchema } from "./schemas";

const PERSONAL_TRANSLATABLE = [
  { name: "headline", label: "Título", type: "text" as const },
  { name: "summary", label: "Resumo", type: "textarea" as const },
];

function flattenTranslations(tr: Record<string, Record<string, string | string[]>> | null) {
  const out: Record<string, string> = {};
  for (const [lang, fields] of Object.entries(tr ?? {}))
    for (const [k, v] of Object.entries(fields)) out[`tr.${lang}.${k}`] = Array.isArray(v) ? v.join("\n") : v;
  return out;
}

function refresh() {
  revalidatePath("/", "layout");
}

async function guard<T>(fn: () => Promise<T>, values?: Record<string, unknown>): Promise<T | FormState> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message, undefined, values);
    throw err;
  }
}

// ───── Perfil ─────

export async function createProfileAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = {
    label: optStr(fd, "label"),
    relation: str(fd, "relation"),
    fullName: str(fd, "fullName"),
    birthDate: optStr(fd, "birthDate"),
    countryOfResidence: optStr(fd, "countryOfResidence"),
    state: optStr(fd, "state"),
    city: optStr(fd, "city"),
    nationalities: strList(fd, "nationalities"),
  };
  const parsed = createProfileSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, echoValues(raw));
  let profileId: string;
  try {
    profileId = (await createProfile(user.id, parsed.data, await requestMeta())).id;
  } catch (err) {
    if (err instanceof ProfileLimitError) return fail(err.message, undefined, echoValues(raw));
    throw err;
  }
  refresh();
  redirect(`/perfis/${profileId}?criado=1`);
}

export async function updatePersonalAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "_profileId");
  const translations = readTranslations(fd, PERSONAL_TRANSLATABLE, TRANSLATION_LANGS);
  const raw = {
    fullName: str(fd, "fullName"),
    preferredName: optStr(fd, "preferredName"),
    birthDate: optStr(fd, "birthDate"),
    countryOfResidence: optStr(fd, "countryOfResidence"),
    state: optStr(fd, "state"),
    city: optStr(fd, "city"),
    contactEmail: optStr(fd, "contactEmail"),
    phone: optStr(fd, "phone"),
    address: optStr(fd, "address"),
    linkedinUrl: optStr(fd, "linkedinUrl"),
    githubUrl: optStr(fd, "githubUrl"),
    portfolioUrl: optStr(fd, "portfolioUrl"),
    websiteUrl: optStr(fd, "websiteUrl"),
    headline: optStr(fd, "headline"),
    summary: optStr(fd, "summary"),
    translations,
  };
  const values = { ...echoValues(raw, ["translations"]), ...flattenTranslations(translations) };
  const parsed = personalSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  const r = await guard(async () => updatePersonal(user.id, profileId, parsed.data, await requestMeta()), values);
  if (r) return r;
  refresh();
  return success("Dados pessoais salvos.");
}

export async function saveGuardianAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "_profileId");
  const raw = { guardianName: str(fd, "guardianName"), guardianContact: optStr(fd, "guardianContact"), consent: bool(fd, "consent") };
  const parsed = guardianSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, echoValues(raw));
  const r = await guard(async () => saveGuardian(user.id, profileId, parsed.data, await requestMeta()));
  if (r) return r;
  refresh();
  return success("Autorização do responsável registrada.");
}

export async function revokeGuardianAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const profileId = str(fd, "_profileId");
  await revokeGuardianConsent(user.id, profileId, await requestMeta());
  refresh();
}

export async function updatePreferencesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "_profileId");
  const raw = {
    desiredRoles: lines(fd, "desiredRoles"),
    desiredAreas: lines(fd, "desiredAreas"),
    workModes: strList(fd, "workModes"),
    contractTypes: strList(fd, "contractTypes"),
    openToRelocation: bool(fd, "openToRelocation"),
    relocationCountries: strList(fd, "relocationCountries"),
    availableFrom: optStr(fd, "availableFrom"),
    weeklyHoursMax: optInt(fd, "weeklyHoursMax"),
    availableShifts: strList(fd, "availableShifts"),
    salaryMin: optInt(fd, "salaryMin"),
    salaryMax: optInt(fd, "salaryMax"),
    salaryCurrency: optStr(fd, "salaryCurrency"),
    salaryPeriod: optStr(fd, "salaryPeriod"),
  };
  const values = echoValues({ ...raw, desiredRoles: raw.desiredRoles.join("\n"), desiredAreas: raw.desiredAreas.join("\n") }, [], fd);
  const parsed = preferencesSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  const r = await guard(async () => updatePreferences(user.id, profileId, parsed.data, await requestMeta()), values);
  if (r) return r;
  refresh();
  return success("Preferências salvas.");
}

export async function updateProfileSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "_profileId");
  const raw = {
    label: str(fd, "label"),
    relation: str(fd, "relation"),
    accentColor: str(fd, "accentColor"),
    primaryLanguage: str(fd, "primaryLanguage"),
  };
  const parsed = profileSettingsSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, echoValues(raw));
  const r = await guard(async () => updateProfileSettings(user.id, profileId, parsed.data, await requestMeta()), echoValues(raw));
  if (r) return r;
  refresh();
  return success("Configurações do perfil salvas.");
}

export async function activateProfileAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const profileId = str(fd, "profileId");
  try {
    await activateProfile(user.id, profileId, await requestMeta());
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
  }
  refresh();
  redirect(safeNext(str(fd, "next"), "/painel"));
}

/** Chamada pelo menu quando a página aberta é de um perfil diferente do ativo. */
export async function followProfileAction(profileId: string): Promise<void> {
  const user = await requireUser();
  try {
    await followProfile(user.id, profileId);
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
    return;
  }
  refresh();
}

export async function deleteProfileAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "_profileId");
  const confirmation = str(fd, "confirmation");
  try {
    const profile = await assertProfileOwner(user.id, profileId);
    if (confirmation !== profile.label)
      return fail("Digite o nome do perfil exatamente como aparece para confirmar.", { confirmation: ["Confirmação incorreta"] });
    await deleteProfile(user.id, profileId, await requestMeta());
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
  refresh();
  redirect("/perfis?excluido=1");
}

// ───── Coleções (formação, experiências, competências...) ─────

function readKind(fd: FormData): CollectionKind | null {
  const k = str(fd, "_kind");
  return (COLLECTION_KINDS as readonly string[]).includes(k) ? (k as CollectionKind) : null;
}

export async function saveCollectionItemAction(_prev: FormState, fd: FormData): Promise<FormState<{ id: string }>> {
  const user = await requireUser();
  const kind = readKind(fd);
  if (!kind) return fail("Seção inválida.");
  const spec = COLLECTIONS[kind];
  const profileId = str(fd, "_profileId");
  const itemId = optStr(fd, "_itemId");
  const raw = readFields(fd, spec.fields);
  const translations = readTranslations(fd, spec.translatable, TRANSLATION_LANGS);
  if (spec.translatable) raw.translations = translations;
  const values = { ...echoValues(raw, ["translations"]), ...flattenTranslations(translations) };
  for (const f of spec.fields) if (f.type === "lines" && Array.isArray(values[f.name])) values[f.name] = (values[f.name] as string[]).join("\n");

  try {
    const r = await saveCollectionItem({ userId: user.id, profileId, kind, itemId, raw, meta: await requestMeta() });
    if (!r.ok) return fail(r.message, r.fieldErrors, values);
    refresh();
    return success(itemId ? "Alterações salvas." : "Item adicionado.", { id: r.id });
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message, undefined, values);
    throw err;
  }
}

export async function deleteCollectionItemAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const kind = readKind(fd);
  if (!kind) return fail("Seção inválida.");
  try {
    const r = await deleteCollectionItem({
      userId: user.id,
      profileId: str(fd, "_profileId"),
      kind,
      itemId: str(fd, "_itemId"),
      meta: await requestMeta(),
    });
    if (!r.ok) return fail(r.message);
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
  refresh();
  return success("Item excluído.");
}
