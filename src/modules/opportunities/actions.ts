"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { echoValues, fail, optStr, str, success, type FormState } from "@/lib/forms";
import { requireUser } from "@/modules/auth/dal";
import { requestMeta } from "@/modules/audit/request-meta";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { LinkError, registerLink } from "./link";
import { setMatchStatus } from "./service";

const STATUSES = new Set(["NEW", "SAVED", "DISCARDED"]);

export async function setMatchStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const status = str(fd, "status");
  if (!STATUSES.has(status)) return fail("Situação inválida.");
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    await setMatchStatus(user.id, profile.id, str(fd, "_matchId"), status as "NEW" | "SAVED" | "DISCARDED", await requestMeta());
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
  revalidatePath("/oportunidades", "layout");
  revalidatePath("/painel");
  return success(status === "SAVED" ? "Vaga salva." : status === "DISCARDED" ? "Vaga descartada." : "Vaga de volta às novas.");
}

export async function registerLinkAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = { url: str(fd, "url").slice(0, 2000), title: optStr(fd, "title")?.slice(0, 240) ?? null, company: optStr(fd, "company")?.slice(0, 160) ?? null };
  const values = echoValues(input);
  if (!input.url) return fail("Cole o endereço da vaga.", { url: ["Cole o endereço da vaga"] }, values);
  let target: string;
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const result = await registerLink(user.id, profile.id, input, await requestMeta());
    target = `/oportunidades/${result.matchId}?registrada=${result.existing ? "existente" : result.read ? "1" : "sem-dados"}`;
  } catch (err) {
    if (err instanceof LinkError) return fail(err.message, { [err.field]: [err.message] }, values);
    if (err instanceof NotFoundError) return fail(err.message, undefined, values);
    throw err;
  }
  revalidatePath("/oportunidades", "layout");
  redirect(target);
}
