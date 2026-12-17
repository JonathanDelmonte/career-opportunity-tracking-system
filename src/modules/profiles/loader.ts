import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/modules/auth/dal";
import { NotFoundError } from "./access";
import { loadProfileAggregate } from "./aggregate";

/** Carrega o perfil do usuário logado (memorizado por requisição); 404 se não pertencer a ele. */
export const getProfile = cache(async (profileId: string) => {
  const user = await requireUser();
  try {
    return await loadProfileAggregate(user.id, profileId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
});
