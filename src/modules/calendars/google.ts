import "server-only";
import { z } from "zod";
import { OAuthError } from "@/modules/oauth/errors";
import { retryAfterMs } from "@/modules/oauth/tokens";
import { CALENDAR_NOTE, isGone, type CalendarApiFactory } from "./api";

/**
 * Google Calendar API v3 (https://developers.google.com/workspace/calendar/api/v3/reference), com a permissão
 * `calendar.app.created`: só alcança os calendários que o próprio aplicativo criou.
 */

const Failure = z.object({
  error: z.object({
    message: z.string().optional(),
    status: z.string().optional(),
    errors: z.array(z.object({ reason: z.string().optional() })).optional(),
    details: z.array(z.object({ reason: z.string().optional() }).loose()).optional(),
  }),
});
const Id = z.object({ id: z.string().min(1) });
const Event = z.looseObject({ id: z.string().min(1), status: z.string().optional() });

const BUSY = new Set(["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "RATE_LIMIT_EXCEEDED"]);
const DISABLED = new Set(["accessNotConfigured", "SERVICE_DISABLED"]);
const NO_SCOPE = new Set(["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"]);

async function reasonsOf(res: Response): Promise<string[]> {
  const parsed = Failure.safeParse(await res.json().catch(() => null));
  if (!parsed.success) return [];
  const { errors, details } = parsed.data.error;
  return [...(errors ?? []), ...(details ?? [])].flatMap((r) => (r.reason ? [r.reason] : []));
}

/** Separa o que passa sozinho do que precisa da pessoa. Devolve a mensagem quando só este conteúdo foi recusado. */
async function problem(res: Response): Promise<string> {
  const reasons = await reasonsOf(res);
  const has = (set: Set<string>) => reasons.some((r) => set.has(r));
  if (has(DISABLED)) throw new OAuthError("retry", "A Google Calendar API não está ativada no seu projeto do Google. Ative e tente de novo.");
  if (has(NO_SCOPE)) throw new OAuthError("expired", "A autorização no Google não inclui o calendário. Conecte de novo e aceite a permissão.");
  if (res.status === 429 || res.status >= 500 || has(BUSY)) throw new OAuthError("retry", "O Google Agenda pediu para esperar. O Farol tenta de novo.", retryAfterMs(res));
  return `O Google Agenda recusou (${reasons[0] ?? res.status}).`;
}

const calendarOf = (id: string) => `/calendar/v3/calendars/${encodeURIComponent(id)}`;

export const googleCalendar: CalendarApiFactory = (call) => {
  const quiet = "?sendUpdates=none";
  const events = (calendarId: string) => `${calendarOf(calendarId)}/events`;

  /** Muda só os campos do Farol: a cor e o que mais a pessoa ajustou lá continuam. */
  async function update(calendarId: string, id: string, body: Record<string, unknown>) {
    const path = `${events(calendarId)}/${encodeURIComponent(id)}`;
    const found = await call(path);
    if (isGone(found)) return { kind: "missing" } as const;
    if (!found.ok) return { kind: "refused", message: await problem(found) } as const;
    const current = Event.parse(await found.json());
    // Um compromisso apagado continua respondendo, com esta situação.
    if (current.status === "cancelled") return { kind: "missing" } as const;
    const res = await call(`${path}${quiet}`, { method: "PUT", json: { ...current, ...body } });
    if (isGone(res)) return { kind: "missing" } as const;
    return res.ok ? ({ kind: "ok", id } as const) : ({ kind: "refused", message: await problem(res) } as const);
  }

  return {
    async create(name, timeZone) {
      const res = await call("/calendar/v3/calendars", { method: "POST", json: { summary: name, description: CALENDAR_NOTE, timeZone } });
      if (!res.ok) throw new OAuthError("retry", await problem(res));
      return Id.parse(await res.json()).id;
    },
    async exists(calendarId) {
      const res = await call(calendarOf(calendarId));
      if (!res.ok && !isGone(res)) await problem(res);
      return res.ok;
    },
    async destroy(calendarId) {
      const res = await call(calendarOf(calendarId), { method: "DELETE" });
      if (!res.ok && !isGone(res)) throw new OAuthError("retry", await problem(res));
    },
    async write(calendarId, ref, body) {
      if (ref.externalId) return update(calendarId, ref.externalId, body);
      const res = await call(`${events(calendarId)}${quiet}`, { method: "POST", json: { id: ref.key, ...body } });
      // Já existe: um pedido anterior chegou lá e só a resposta se perdeu.
      if (res.status === 409) return update(calendarId, ref.key, body);
      if (isGone(res)) return { kind: "missing" };
      return res.ok ? { kind: "ok", id: Id.parse(await res.json()).id } : { kind: "refused", message: await problem(res) };
    },
    async remove(calendarId, ref) {
      const res = await call(`${events(calendarId)}/${encodeURIComponent(ref.externalId ?? ref.key)}${quiet}`, { method: "DELETE" });
      if (!res.ok && !isGone(res)) throw new OAuthError("retry", await problem(res));
    },
  };
};
