import "server-only";
import { z } from "zod";
import { OAuthError } from "@/modules/oauth/errors";
import { retryAfterMs } from "@/modules/oauth/tokens";
import { isGone, type CalendarApiFactory } from "./api";

/**
 * Calendário do Outlook pelo Microsoft Graph v1.0 (https://learn.microsoft.com/en-us/graph/api/resources/calendar).
 * A permissão alcança todos os calendários da conta; o Farol só chama os endereços do que ele criou.
 */

/** Sem isto, o identificador muda quando o compromisso troca de pasta. */
const STABLE = { Prefer: 'IdType="ImmutableId"' };
const Failure = z.object({ error: z.object({ code: z.string().optional() }) });
const Id = z.object({ id: z.string().min(1) });
const Page = z.object({ value: z.array(z.object({ id: z.string(), transactionId: z.string().nullish() })), "@odata.nextLink": z.string().optional() });

async function problem(res: Response): Promise<string> {
  const code = Failure.safeParse(await res.json().catch(() => null)).data?.error.code ?? "";
  if (res.status === 403) throw new OAuthError("expired", "A autorização na Microsoft não inclui o calendário. Conecte de novo e aceite a permissão.");
  if (/MailboxNotEnabled/i.test(code)) throw new OAuthError("retry", "Esta conta da Microsoft não tem uma caixa do Outlook. Conecte outra conta.");
  if (res.status === 429 || res.status >= 500) throw new OAuthError("retry", "O Outlook pediu para esperar. O Farol tenta de novo.", retryAfterMs(res));
  return `O Outlook recusou (${code || res.status}).`;
}

/** Nem todo fuso é aceito para gravar. Num compromisso de dia inteiro, o UTC marca as mesmas datas. */
const dayInUtc = (body: Record<string, unknown>) => ({ ...body, start: { ...(body.start as object), timeZone: "UTC" }, end: { ...(body.end as object), timeZone: "UTC" } });

const calendarOf = (id: string) => `/v1.0/me/calendars/${encodeURIComponent(id)}`;
const eventOf = (id: string) => `/v1.0/me/events/${encodeURIComponent(id)}`;

export const outlookCalendar: CalendarApiFactory = (call) => {
  const send = (path: string, init: Parameters<typeof call>[1] = {}) => call(path, { ...init, headers: STABLE });
  const sendEvent = async (path: string, method: string, body: Record<string, unknown>) => {
    const res = await send(path, { method, json: body });
    return res.status === 400 && body.isAllDay ? send(path, { method, json: dayInUtc(body) }) : res;
  };

  async function update(id: string, body: Record<string, unknown>) {
    const res = await sendEvent(eventOf(id), "PATCH", body);
    if (isGone(res)) return { kind: "missing" } as const;
    return res.ok ? ({ kind: "ok", id } as const) : ({ kind: "refused", message: await problem(res) } as const);
  }

  /** Procura, no calendário do Farol, o compromisso de um pedido cuja resposta se perdeu. */
  async function find(calendarId: string, key: string): Promise<string | null> {
    let path: string | null = `${calendarOf(calendarId)}/events?$select=id,transactionId&$top=100`;
    for (let page = 0; path && page < 20; page++) {
      const res: Response = await send(path);
      if (isGone(res)) return null;
      if (!res.ok) throw new OAuthError("retry", await problem(res));
      const { value, "@odata.nextLink": next } = Page.parse(await res.json());
      const match = value.find((e) => e.transactionId === key);
      if (match) return match.id;
      const link = next ? new URL(next) : null;
      path = link && `${link.pathname}${link.search}`;
    }
    return null;
  }

  return {
    async create(name) {
      const res = await send("/v1.0/me/calendars", { method: "POST", json: { name } });
      if (!res.ok) throw new OAuthError("retry", await problem(res));
      return Id.parse(await res.json()).id;
    },
    async exists(calendarId) {
      const res = await send(`${calendarOf(calendarId)}?$select=id`);
      if (!res.ok && !isGone(res)) await problem(res);
      return res.ok;
    },
    async destroy(calendarId) {
      const res = await send(calendarOf(calendarId), { method: "DELETE" });
      if (!res.ok && !isGone(res)) throw new OAuthError("retry", await problem(res));
    },
    async write(calendarId, ref, body) {
      if (ref.externalId) return update(ref.externalId, body);
      const res = await sendEvent(`${calendarOf(calendarId)}/events`, "POST", { ...body, transactionId: ref.key });
      if (isGone(res)) return { kind: "missing" };
      if (res.ok) return { kind: "ok", id: Id.parse(await res.json()).id };
      const message = await problem(res);
      // A Microsoft não documenta como responde a um pedido repetido: antes de dar como recusado, confere se o
      // compromisso já está lá.
      const id = await find(calendarId, ref.key);
      return id ? update(id, body) : { kind: "refused", message };
    },
    async remove(calendarId, ref) {
      const id = ref.externalId ?? (await find(calendarId, ref.key));
      if (!id) return;
      const res = await send(eventOf(id), { method: "DELETE" });
      if (!res.ok && !isGone(res)) throw new OAuthError("retry", await problem(res));
    },
  };
};
