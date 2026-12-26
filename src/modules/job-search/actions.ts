"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, str, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { paramsOf } from "@/lib/search-params";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { profileHome } from "@/modules/events/settings";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { interpretJobs } from "./interpret";
import { jobSearchHref, parseJobParams, PHRASE_MAX } from "./params";
import { readJobSources } from "./refresh";
import { saveFoundJob } from "./search";

/** Entende a frase e abre a pesquisa. As fontes são consultadas depois, com a página já aberta. */
export async function searchJobsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const phrase = str(fd, "q").replace(/\s+/g, " ").slice(0, PHRASE_MAX);
  if (!phrase) redirect(jobSearchHref({}));
  let href: string;
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const { criteria } = interpretJobs(phrase, { home: (await profileHome(profile.id)).city });
    href = jobSearchHref({ criteria, phrase });
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
  redirect(href);
}

/**
 * Consulta, em segundo plano, as fontes da pesquisa aberta na página, que acompanha e mostra o que chegar.
 * `more`: a pessoa pediu também as combinações seguintes de palavras e lugares.
 */
export async function refreshJobSourcesAction(profileId: string, href: string, more = false): Promise<{ ok: boolean }> {
  const user = await requireUser();
  if (typeof profileId !== "string" || typeof href !== "string") return { ok: false };
  let id: string;
  try {
    id = (await assertProfileOwner(user.id, profileId)).id;
  } catch {
    return { ok: false };
  }
  const { criteria } = parseJobParams(paramsOf(href));
  const { country } = await profileHome(id);
  after(() =>
    readJobSources(criteria, { userId: user.id, residence: country }, { more: more === true, deadline: Date.now() + 120_000 }).catch((err) => logger.error({ err }, "falha ao consultar as fontes de vagas")),
  );
  return { ok: true };
}

export async function saveFoundJobAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    await saveFoundJob(user.id, profile.id, str(fd, "_opportunityId"), await requestMeta());
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
  revalidatePath("/oportunidades", "layout");
  revalidatePath("/painel");
  return success("Vaga salva nas suas oportunidades.");
}
