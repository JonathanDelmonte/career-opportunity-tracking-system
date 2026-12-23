import { createHash, randomBytes } from "node:crypto";

/**
 * Google e Microsoft de mentira para os testes: login OAuth com PKCE e a parte das APIs de calendário e de
 * e-mail que o Farol usa, recusando o que a documentação das duas proíbe. Nenhuma conta de verdade é tocada.
 */

type Body = Record<string, unknown>;
interface StoredEvent {
  id: string;
  body: Body;
  deleted: boolean;
  transactionId?: string;
}
export interface FakeCalendar {
  id: string;
  name: string;
  timeZone?: string;
  events: Map<string, StoredEvent>;
}
interface ApiCall {
  method: string;
  path: string;
  body: Body | null;
  headers: Headers;
}

/** Mensagem na caixa do Outlook. */
export interface FakeMail {
  id: string;
  /** Cabeçalho Message-ID: continua o mesmo quando a mensagem muda de pasta. */
  messageId?: string;
  from: { name?: string; address: string };
  replyTo?: string;
  subject: string;
  at: Date;
  text: string;
  folder?: "inbox" | "junkemail" | "deleteditems" | "sentitems" | "drafts";
  /** Cabeçalhos na ordem em que chegaram: o primeiro é o de quem recebeu. */
  headers?: [string, string][];
  webLink?: string;
}

export const GOOGLE_APP = { clientId: "123456789012-exemplo.apps.googleusercontent.com", clientSecret: "GOCSPX-exemploDeSegredo01" };
export const MICROSOFT_APP = { clientId: "11111111-2222-4333-8444-555555555555", clientSecret: "Abc8Q~exemplo.de.segredo.da.microsoft" };

/** O que vale para as duas contas: o login, os calendários e os defeitos que um teste provoca. */
export class FakeAccount {
  calendars = new Map<string, FakeCalendar>();
  calls: ApiCall[] = [];
  /** Autorizações em vigor e o token de acesso de cada uma. */
  refresh = new Set<string>();
  access = new Set<string>();
  /** O que cada token de acesso alcança. */
  scopes = new Map<string, string>();
  mail: FakeMail[] = [];
  /** Mensagens cujo texto foi aberto. */
  opened: string[] = [];
  revoked: string[] = [];
  /** Permissões que a pessoa deixa marcadas; nulo aceita o que foi pedido. */
  grants: string | null = null;
  /** Antes de cada chamada à API: uma resposta pronta, "lost" (executa e perde a resposta) ou nada. */
  before: ((call: ApiCall) => Response | "lost" | null) | null = null;
  private codes = new Map<string, URLSearchParams>();
  private n = 0;

  constructor(
    readonly app: { clientId: string; clientSecret: string },
    private readonly rotates: boolean,
    private readonly api: (account: FakeAccount, call: ApiCall, query: URLSearchParams, scope: string) => Response,
  ) {}

  id = (prefix: string) => `${prefix}${++this.n}-${randomBytes(4).toString("hex")}`;

  /** A pessoa aceita na página de login: devolve o endereço para onde o navegador volta. */
  signIn(authorizeUrl: string): URL {
    const p = new URL(authorizeUrl).searchParams;
    for (const k of ["client_id", "redirect_uri", "response_type", "scope", "state", "code_challenge"]) if (!p.get(k)) throw new Error(`faltou ${k} no pedido de login`);
    if (p.get("client_id") !== this.app.clientId || p.get("response_type") !== "code" || p.get("code_challenge_method") !== "S256") throw new Error("pedido de login recusado");
    const code = this.id("codigo");
    this.codes.set(code, p);
    const back = new URL(p.get("redirect_uri")!);
    back.searchParams.set("code", code);
    back.searchParams.set("state", p.get("state")!);
    return back;
  }

  /** Derruba os tokens de acesso, como quando vencem antes da hora. */
  expireAccess = () => this.access.clear();

  token(form: URLSearchParams): Response {
    const refuse = (error: string, status = 400) => Response.json({ error, error_description: "recusado" }, { status });
    if (form.get("client_id") !== this.app.clientId || form.get("client_secret") !== this.app.clientSecret) return refuse("invalid_client", 401);
    let scope: string;
    let refresh = form.get("refresh_token") ?? "";
    if (form.get("grant_type") === "authorization_code") {
      const p = this.codes.get(form.get("code") ?? "");
      this.codes.delete(form.get("code") ?? "");
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (!p || p.get("redirect_uri") !== form.get("redirect_uri") || p.get("code_challenge") !== challenge) return refuse("invalid_grant");
      scope = this.grants ?? p.get("scope")!;
      refresh = this.id("renova-");
      this.refresh.add(refresh);
    } else {
      if (!this.refresh.has(refresh)) return refuse("invalid_grant");
      scope = form.get("scope") ?? "";
      if (this.rotates) {
        this.refresh.delete(refresh);
        refresh = this.id("renova-");
        this.refresh.add(refresh);
      }
    }
    const access = this.id("acesso-");
    this.access.add(access);
    this.scopes.set(access, scope);
    const first = form.get("grant_type") === "authorization_code";
    return Response.json({ access_token: access, expires_in: 3599, token_type: "Bearer", scope, ...(first || this.rotates ? { refresh_token: refresh } : {}) });
  }

  revoke(form: URLSearchParams): Response {
    const token = form.get("token") ?? "";
    this.revoked.push(token);
    this.refresh.delete(token);
    this.access.clear();
    return new Response(null, { status: 200 });
  }

  answer(url: URL, init: RequestInit): Response {
    const headers = new Headers(init.headers);
    const call: ApiCall = { method: init.method ?? "GET", path: url.pathname, body: init.body ? (JSON.parse(String(init.body)) as Body) : null, headers };
    const token = (headers.get("authorization") ?? "").replace(/^Bearer /, "");
    if (!this.access.has(token)) return Response.json({ error: { code: 401, message: "Invalid Credentials" } }, { status: 401 });
    this.calls.push(call);
    const forced = this.before?.(call) ?? null;
    if (forced && forced !== "lost") return forced;
    const res = this.api(this, call, url.searchParams, this.scopes.get(token) ?? "");
    if (forced === "lost") throw new TypeError("fetch failed");
    return res;
  }

  /** O calendário criado pelo Farol, quando só existe um. */
  get only(): FakeCalendar {
    if (this.calendars.size !== 1) throw new Error(`esperava 1 calendário, há ${this.calendars.size}`);
    return [...this.calendars.values()][0]!;
  }
  /** Compromissos em vigor, em ordem de início. */
  live(calendar = this.only): Body[] {
    const start = (b: Body) => JSON.stringify(b.start);
    return [...calendar.events.values()].filter((e) => !e.deleted).map((e) => e.body).sort((a, b) => start(a).localeCompare(start(b)));
  }
  count = (method: string, path: RegExp) => this.calls.filter((c) => c.method === method && path.test(c.path)).length;
}

// ───────────────────────────── Google Calendar API v3 ─────────────────────────────

const googleError = (status: number, reason: string) => Response.json({ error: { code: status, message: reason, errors: [{ domain: "global", reason, message: reason }] } }, { status });

function googleProblem(b: Body): string | null {
  const [start, end] = [b.start, b.end] as { date?: string; dateTime?: string }[];
  if (!start || !end) return "required";
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (start.date || end.date) {
    if (!day.test(start.date ?? "") || !day.test(end.date ?? "") || start.dateTime || end.dateTime) return "invalid";
    if (end.date! <= start.date!) return "timeRangeEmpty";
  } else {
    const rfc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/;
    if (!rfc.test(start.dateTime ?? "") || !rfc.test(end.dateTime ?? "")) return "invalid";
    if (Date.parse(end.dateTime!) < Date.parse(start.dateTime!)) return "timeRangeEmpty";
  }
  const r = b.reminders as { useDefault?: boolean; overrides?: { method: string; minutes: number }[] } | undefined;
  if (r?.overrides && (r.useDefault || r.overrides.length > 5 || r.overrides.some((o) => !["popup", "email"].includes(o.method) || !Number.isInteger(o.minutes) || o.minutes < 0 || o.minutes > 40_320))) return "invalid";
  return ["confirmed", "tentative", "cancelled", undefined].includes(b.status as string) ? null : "invalid";
}

function googleApi(a: FakeAccount, { method, path, body }: ApiCall, query: URLSearchParams): Response {
  const [, calendarId, events, eventId] = /^\/calendar\/v3\/calendars(?:\/([^/]+))?(\/events)?(?:\/([^/]+))?$/.exec(path)?.map((s) => (s ? decodeURIComponent(s) : s)) ?? [];
  if (!calendarId) {
    if (method !== "POST" || !body?.summary) return googleError(400, "required");
    const calendar: FakeCalendar = { id: `${a.id("agenda")}@group.calendar.google.com`, name: String(body.summary), timeZone: String(body.timeZone), events: new Map() };
    a.calendars.set(calendar.id, calendar);
    return Response.json({ kind: "calendar#calendar", id: calendar.id, ...body });
  }
  const calendar = a.calendars.get(calendarId);
  if (!calendar) return googleError(404, "notFound");
  if (!events) {
    if (method === "DELETE") a.calendars.delete(calendarId);
    return method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ id: calendar.id, summary: calendar.name });
  }
  if (method !== "GET" && query.get("sendUpdates") !== "none") return googleError(400, "sendUpdates");
  if (!eventId) {
    const id = String(body?.id ?? "");
    if (!/^[a-v0-9]{5,1024}$/.test(id)) return googleError(400, "invalid");
    if (calendar.events.has(id)) return googleError(409, "duplicate");
    const problem = googleProblem(body!);
    if (problem) return googleError(400, problem);
    const stored = { ...body!, id, htmlLink: `https://www.google.com/calendar/event?eid=${id}`, created: "2026-12-22T15:00:00.000Z" };
    calendar.events.set(id, { id, body: stored, deleted: false });
    return Response.json(stored);
  }
  const event = calendar.events.get(eventId);
  if (!event) return googleError(404, "notFound");
  if (method === "GET") return Response.json({ ...event.body, status: event.deleted ? "cancelled" : event.body.status });
  if (method === "DELETE") {
    if (event.deleted) return googleError(410, "deleted");
    event.deleted = true;
    return new Response(null, { status: 204 });
  }
  if (method !== "PUT") return googleError(405, "method");
  const problem = googleProblem(body!);
  if (problem) return googleError(400, problem);
  // Substitui tudo: o que não veio no pedido se perde.
  event.body = { ...body!, id: eventId };
  event.deleted = body!.status === "cancelled";
  return Response.json(event.body);
}

export const fakeGoogleAccount = () => new FakeAccount(GOOGLE_APP, false, googleApi);

// ───────────────────────────── Microsoft Graph ─────────────────────────────

const graphError = (status: number, code: string) => Response.json({ error: { code, message: code } }, { status });
/** Só alguns fusos são aceitos para gravar; Fortaleza e Manaus, por exemplo, não estão na lista da Microsoft. */
const GRAPH_ZONES = new Set(["UTC", "America/Sao_Paulo", "America/Bahia", "America/Cuiaba", "Europe/London"]);

function graphProblem(b: Body): string | null {
  const [start, end] = [b.start, b.end] as { dateTime: string; timeZone: string }[];
  if (!start || !end || !b.subject) return "ErrorInvalidRequest";
  if (!GRAPH_ZONES.has(start.timeZone) || !GRAPH_ZONES.has(end.timeZone)) return "TimeZoneNotSupported";
  if (![start, end].every((d) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(d.dateTime)) || end.dateTime <= start.dateTime) return "ErrorPropertyValidationFailure";
  if (b.isAllDay && (start.timeZone !== end.timeZone || !start.dateTime.endsWith("T00:00:00") || !end.dateTime.endsWith("T00:00:00"))) return "ErrorInvalidAllDay";
  return b.reminderMinutesBeforeStart === undefined || Number.isInteger(b.reminderMinutesBeforeStart) ? null : "ErrorInvalidRequest";
}

/** A parte do Graph que lê mensagens (https://learn.microsoft.com/en-us/graph/api/user-list-messages). */
function graphMail(a: FakeAccount, path: string, headers: Headers, query: URLSearchParams): Response {
  const folder = /^\/v1\.0\/me\/mailFolders\/(\w+)$/.exec(path)?.[1];
  if (folder) return Response.json({ id: `pasta-${folder}` });
  const select = (query.get("$select") ?? "").split(",");
  const shown = (m: FakeMail) => {
    const person = (address: string, name = "") => ({ emailAddress: { name, address } });
    const all: Record<string, unknown> = {
      internetMessageId: m.messageId ?? `<${m.id}@example.com>`,
      subject: m.subject,
      from: person(m.from.address, m.from.name),
      replyTo: m.replyTo ? [person(m.replyTo)] : [],
      receivedDateTime: m.at.toISOString().replace(/\.\d+Z$/, "Z"),
      parentFolderId: `pasta-${m.folder ?? "inbox"}`,
      isDraft: m.folder === "drafts",
      body: { contentType: "text", content: m.text },
      webLink: m.webLink ?? `https://outlook.live.com/owa/?ItemID=${m.id}`,
      internetMessageHeaders: (m.headers ?? []).map(([name, value]) => ({ name, value })),
    };
    return { id: m.id, ...Object.fromEntries(select.filter((f) => f in all).map((f) => [f, all[f]])) };
  };
  const one = /^\/v1\.0\/me\/messages\/([^/]+)$/.exec(path)?.[1];
  if (one) {
    const m = a.mail.find((x) => x.id === decodeURIComponent(one));
    if (!m) return graphError(404, "ErrorItemNotFound");
    if (headers.get("prefer") !== 'outlook.body-content-type="text"') return graphError(400, "faltou pedir o texto");
    a.opened.push(m.id);
    return Response.json(shown(m));
  }
  const since = /^receivedDateTime ge (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/.exec(query.get("$filter") ?? "")?.[1];
  const top = Number(query.get("$top"));
  // A lista não pode trazer o texto de mensagens que não têm a ver com candidaturas.
  if (path !== "/v1.0/me/messages" || !since || query.get("$orderby") !== "receivedDateTime asc" || !(top >= 1 && top <= 1000) || select.some((f) => /body|headers|unique/i.test(f))) return graphError(400, "ErrorInvalidUrlQuery");
  const found = a.mail.filter((m) => Math.floor(m.at.getTime() / 1000) >= Date.parse(since) / 1000).sort((x, y) => x.at.getTime() - y.at.getTime());
  return Response.json({ value: found.slice(0, top).map(shown), ...(found.length > top ? { "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/messages?$skip=…" } : {}) });
}

function graphApi(a: FakeAccount, { method, path, body, headers }: ApiCall, query: URLSearchParams, scope: string): Response {
  if (/^\/v1\.0\/me\/(messages|mailFolders)/.test(path)) return method === "GET" && /\bMail\.Read\b/.test(scope) ? graphMail(a, path, headers, query) : graphError(403, "ErrorAccessDenied");
  if (headers.get("prefer") !== 'IdType="ImmutableId"') return graphError(400, "faltou pedir o identificador estável");
  const single = /^\/v1\.0\/me\/events\/([^/]+)$/.exec(path)?.[1];
  if (single) {
    const id = decodeURIComponent(single);
    const event = [...a.calendars.values()].flatMap((c) => [...c.events.values()]).find((e) => e.id === id && !e.deleted);
    if (!event) return graphError(404, "ErrorItemNotFound");
    if (method === "DELETE") {
      event.deleted = true;
      return new Response(null, { status: 204 });
    }
    if (method !== "PATCH" || body?.transactionId) return graphError(400, "ErrorInvalidRequest");
    const next = { ...event.body, ...body };
    const problem = graphProblem(next);
    if (problem) return graphError(400, problem);
    event.body = next;
    return Response.json(next);
  }
  const [, calendarId, events] = /^\/v1\.0\/me\/calendars(?:\/([^/]+))?(\/events)?$/.exec(path)?.map((s) => (s ? decodeURIComponent(s) : s)) ?? [];
  if (!calendarId) {
    if (method !== "POST" || !body?.name) return graphError(400, "ErrorInvalidRequest");
    const calendar: FakeCalendar = { id: a.id("AAMk"), name: String(body.name), events: new Map() };
    a.calendars.set(calendar.id, calendar);
    return Response.json({ id: calendar.id, name: calendar.name }, { status: 201 });
  }
  const calendar = a.calendars.get(calendarId);
  if (!calendar) return graphError(404, "ErrorItemNotFound");
  if (!events) {
    if (method === "DELETE") a.calendars.delete(calendarId);
    return method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ id: calendar.id });
  }
  const live = [...calendar.events.values()].filter((e) => !e.deleted);
  if (method === "GET") {
    // Páginas pequenas, para a leitura ter de seguir o @odata.nextLink.
    const from = Number(query.get("$skip") ?? 0);
    const next = from + 2 < live.length ? { "@odata.nextLink": `https://graph.microsoft.com${path}?$select=id,transactionId&$top=100&$skip=${from + 2}` } : {};
    return Response.json({ value: live.slice(from, from + 2).map((e) => ({ id: e.id, transactionId: e.transactionId ?? null })), ...next });
  }
  if (live.some((e) => e.transactionId === body?.transactionId)) return graphError(409, "ErrorDuplicateTransactionId");
  const problem = graphProblem(body!);
  if (problem) return graphError(400, problem);
  const id = a.id("AAMkEvento");
  const { transactionId, ...rest } = body!;
  calendar.events.set(id, { id, body: { ...rest, id }, deleted: false, transactionId: String(transactionId) });
  return Response.json({ ...rest, id, transactionId }, { status: 201 });
}

export const fakeMicrosoftAccount = () => new FakeAccount(MICROSOFT_APP, true, graphApi);

/** `fetch` que só conhece as duas contas; o resto vai para `other` ou falha. */
export function accountsFetch(accounts: { google?: FakeAccount; microsoft?: FakeAccount; other?: typeof fetch }): typeof fetch {
  return async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const form = () => new URLSearchParams(String(init.body));
    const { google, microsoft } = accounts;
    if (google && url.hostname === "oauth2.googleapis.com") return url.pathname === "/revoke" ? google.revoke(form()) : google.token(form());
    if (google && url.hostname === "www.googleapis.com") return google.answer(url, init);
    if (microsoft && url.hostname === "login.microsoftonline.com") return microsoft.token(form());
    if (microsoft && url.hostname === "graph.microsoft.com") return microsoft.answer(url, init);
    if (accounts.other) return accounts.other(input, init);
    throw new Error(`endereço inesperado no teste: ${url.origin}`);
  };
}
