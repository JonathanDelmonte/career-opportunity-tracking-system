import type { AccountCall } from "@/modules/oauth/tokens";

/** O que o Farol faz num calendário, igual para os dois serviços. Falhas de momento e de autorização são OAuthError. */

export type WriteResult =
  | { kind: "ok"; id: string }
  /** O compromisso (ou o calendário inteiro) não está mais lá. */
  | { kind: "missing" }
  /** O serviço não aceita este conteúdo: insistir daria no mesmo. */
  | { kind: "refused"; message: string };

export interface EntryRef {
  /** Escolhido pelo Farol antes de pedir a criação: é por ele que um pedido repetido é reconhecido. */
  key: string;
  externalId: string | null;
}

export interface CalendarApi {
  create(name: string, timeZone: string): Promise<string>;
  exists(calendarId: string): Promise<boolean>;
  destroy(calendarId: string): Promise<void>;
  write(calendarId: string, ref: EntryRef, body: Record<string, unknown>): Promise<WriteResult>;
  remove(calendarId: string, ref: EntryRef): Promise<void>;
}

export type CalendarApiFactory = (call: AccountCall) => CalendarApi;

export const CALENDAR_NOTE = "Eventos salvos no Farol. O Farol atualiza este calendário sozinho.";
export const isGone = (res: Response) => res.status === 404 || res.status === 410;
