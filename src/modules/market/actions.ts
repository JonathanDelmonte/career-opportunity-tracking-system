"use server";

import { revalidatePath } from "next/cache";
import { fail, invalid, str, success, type FormState } from "@/lib/forms";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { occupationBySlug, occupationInText } from "./occupations";
import { saveOccupation, saveWeights } from "./preferences";
import { COMPONENT_KEYS, DEFAULT_WEIGHTS, weightsSchema } from "./ranking";

/** Ações da inteligência de mercado: pesos do ranking e profissão das comparações. */

async function guarded<T>(work: (userId: string, meta: RequestMeta) => Promise<FormState<T>>): Promise<FormState<T>> {
  const user = await requireUser();
  try {
    return await work(user.id, await requestMeta());
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
}

export async function saveWeightsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const restore = str(fd, "acao") === "padrao";
  const parsed = weightsSchema.safeParse(restore ? DEFAULT_WEIGHTS : Object.fromEntries(COMPONENT_KEYS.map((k) => [k, str(fd, k)])));
  if (!parsed.success) return invalid(parsed.error, parsed.error.issues[0]?.message ?? "Revise os pesos.");
  return guarded(async (userId, meta) => {
    const profile = await assertProfileOwner(userId, str(fd, "_profileId"));
    const standard = COMPONENT_KEYS.every((k) => parsed.data[k] === DEFAULT_WEIGHTS[k]);
    await saveWeights(profile.id, standard ? null : parsed.data);
    await audit({ action: "market.weights.update", userId, profileId: profile.id, metadata: { weights: standard ? "default" : parsed.data }, ...meta });
    revalidatePath("/inteligencia/paises", "layout");
    return success(standard ? "Pesos padrão de volta." : "Ranking refeito com os seus pesos.");
  });
}

export async function saveOccupationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const occupation = occupationBySlug(str(fd, "occupation"));
  if (!occupation) return fail("Escolha uma profissão da lista.");
  return guarded(async (userId, meta) => {
    const profile = await assertProfileOwner(userId, str(fd, "_profileId"));
    await saveOccupation(profile.id, occupation);
    await audit({ action: "market.occupation.update", userId, profileId: profile.id, metadata: { occupation: occupation.slug }, ...meta });
    revalidatePath("/inteligencia", "layout");
    return success(`As comparações passam a usar ${occupationInText(occupation)}.`);
  });
}
