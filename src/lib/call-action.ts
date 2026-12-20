import { unstable_rethrow } from "next/navigation";
import type { FormState } from "./forms";

/** Chama uma ação do servidor sem derrubar a página (e o que a pessoa já fez nela) se a conexão falhar. */
export async function callAction<T>(run: () => Promise<FormState<T>>): Promise<NonNullable<FormState<T>>> {
  try {
    const state = await run();
    if (state) return state;
  } catch (err) {
    unstable_rethrow(err);
  }
  return { ok: false, message: "Não deu para falar com o servidor. Confira a internet e tente de novo.", nonce: Date.now() };
}
