import { after } from "next/server";
import { logger } from "@/lib/logger";

/** Perfis com uma gravação já marcada para depois desta resposta. */
const marked = new Set<string>();

/**
 * Leva a mudança de um perfil às agendas ligadas a ele logo depois da resposta. Fora de uma requisição (linha
 * de comando, agendador) não há "depois": a próxima rodada grava.
 */
export function syncCalendarsSoon(profileId: string): void {
  if (marked.has(profileId)) return;
  try {
    after(async () => {
      marked.delete(profileId);
      try {
        const { syncProfileCalendars } = await import("./sync");
        await syncProfileCalendars(profileId, { deadline: Date.now() + 45_000 });
      } catch (err) {
        logger.error({ err }, "falha ao gravar nas agendas");
      }
    });
    marked.add(profileId);
  } catch {
    // Sem requisição em andamento.
  }
}
