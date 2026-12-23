import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { CalendarEntry, Prisma } from "@/generated/prisma/client";
import { sourceOfUid } from "@/modules/events/ical/entries";
import { endOf, type IcsEntry } from "@/modules/events/ical/write";
import { profileTimeZone } from "@/modules/events/settings";
import { calendarEntries } from "@/modules/events/subscription";
import { notify } from "@/modules/notifications/service";
import type { OAuthProvider } from "@/modules/oauth/catalog";
import { OAuthError } from "@/modules/oauth/errors";
import { accountCall, markExpired } from "@/modules/oauth/tokens";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import type { CalendarApi, CalendarApiFactory } from "./api";
import { calendarPage, CALENDARS } from "./catalog";
import { googleCalendar } from "./google";
import { outlookCalendar } from "./outlook";
import { hashOf, payloadFor } from "./payload";

/**
 * Mantém o calendário do Farol, na conta da pessoa, igual ao que está salvo aqui: cria, atualiza e apaga só o
 * que mudou desde a última vez. Quem conta o que já foi gravado é o banco do Farol, então nada é lido da
 * agenda além do próprio compromisso que vai mudar. Uma reserva por conexão impede duas gravações ao mesmo tempo.
 */

export const API: Record<OAuthProvider, CalendarApiFactory> = { google: googleCalendar, microsoft: outlookCalendar };

/** Mudou o formato do que é gravado? Aumente: tudo é conferido de novo. */
const FORMAT = 1;
const LEASE_MS = 4 * 60_000;
const NEXT_MS = 20 * 60_000;
/** Minutos até tentar de novo, conforme quantas falhas seguidas houve. */
const BACKOFF_MINUTES = [30, 60, 180, 360, 720];
/** Falhas seguidas até avisar a pessoa: cerca de um dia. */
const NOTIFY_AT = 5;
/** Esperas curtas acontecem na própria rodada. */
const SHORT_WAIT_MS = 8_000;
const TRIES = 3;

export interface SyncResult {
  /** busy: outra gravação está em andamento; off: não há o que fazer nesta conexão. */
  status: "ok" | "partial" | "failed" | "busy" | "off";
  written: number;
  removed: number;
  refused: number;
}

const loaded = { include: { grant: { include: { profile: { select: { userId: true, label: true } } } } } } satisfies Prisma.CalendarSyncDefaultArgs;
type Loaded = Prisma.CalendarSyncGetPayload<typeof loaded>;

/** Impressão de tudo o que influencia o calendário, calculada no banco: em geral, nada mudou e a rodada acaba aqui. */
async function currentPrint(s: Loaded): Promise<string> {
  const { profileId } = s.grant;
  const [timeZone, [row]] = await Promise.all([
    profileTimeZone(profileId),
    prisma.$queryRaw<{ print: string }[]>`
      SELECT md5(coalesce(string_agg(t.k, '|' ORDER BY t.k), '')) AS "print" FROM (
        SELECT concat_ws('~', s."eventId", s."status", s."updatedAt", e."updatedAt",
          (SELECT string_agg(concat_ws('~', r."kind", r."lead", r."remindAt"), ',' ORDER BY r."remindAt", r."id") FROM "CalendarReminder" r WHERE r."savedEventId" = s."id")) AS k
        FROM "SavedEvent" s JOIN "Event" e ON e."id" = s."eventId"
        WHERE s."profileId" = ${profileId}
        UNION ALL
        SELECT concat_ws('~', r."id", r."updatedAt", a."title", a."company") AS k
        FROM "ApplicationReminder" r JOIN "Application" a ON a."id" = r."applicationId"
        WHERE ${s.includeApplications} AND a."profileId" = ${profileId}
      ) t`,
  ]);
  return sha256Hex([FORMAT, env().APP_URL, timeZone, s.includeApplications, s.reminders, row!.print].join("|"));
}

/** Compromissos passados cuja origem ainda existe: são história da pessoa e ficam no calendário dela. */
async function keptAsHistory(profileId: string, rows: CalendarEntry[], includeApplications: boolean, now: Date): Promise<Set<string>> {
  const past = rows.filter((r) => r.endsAt < now).map((r) => ({ uid: r.uid, ...sourceOfUid(r.uid) }));
  const ids = (kind: string) => past.filter((p) => p.kind === kind).map((p) => p.id);
  const [events, appointments] = await Promise.all([
    prisma.savedEvent.findMany({ where: { profileId, eventId: { in: ids("event") } }, select: { eventId: true } }),
    includeApplications ? prisma.applicationReminder.findMany({ where: { id: { in: ids("appointment") }, application: { profileId } }, select: { id: true } }) : [],
  ]);
  const alive = new Set([...events.map((e) => `event:${e.eventId}`), ...appointments.map((a) => `appointment:${a.id}`)]);
  return new Set(past.filter((p) => alive.has(`${p.kind}:${p.id}`)).map((p) => p.uid));
}

class CalendarGone extends Error {}
class OutOfTime extends Error {}

/** Repete na hora as falhas curtas ("espere um pouco"); as longas ficam para a próxima rodada. */
async function patiently<T>(deadline: number, work: () => Promise<T>): Promise<T> {
  for (let tried = 1; ; tried++) {
    if (Date.now() > deadline) throw new OutOfTime();
    try {
      return await work();
    } catch (err) {
      const wait = err instanceof OAuthError && err.kind === "retry" ? (err.retryAfter ?? 1000 * 2 ** (tried - 1)) : Infinity;
      if (tried >= TRIES || wait > SHORT_WAIT_MS || Date.now() + wait > deadline) throw err;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/** Cria o calendário do Farol na conta. O que tenha sobrado de um calendário anterior não vale para este. */
async function createCalendar(s: Loaded, api: CalendarApi): Promise<string> {
  const calendarId = await api.create(`Farol: ${s.grant.profile.label}`, await profileTimeZone(s.grant.profileId));
  await prisma.$transaction([prisma.calendarEntry.deleteMany({ where: { syncId: s.grantId } }), prisma.calendarSync.update({ where: { grantId: s.grantId }, data: { calendarId, fingerprint: null } })]);
  s.fingerprint = null;
  return calendarId;
}

async function writeChanges(s: Loaded, api: CalendarApi, calendarId: string, out: SyncResult, opts: { deadline: number; now: Date }): Promise<void> {
  const { grantId: syncId, includeApplications, reminders } = s;
  const { profileId, provider } = s.grant;
  const { deadline, now } = opts;
  const { timeZone, entries } = await calendarEntries(profileId, { includeApplications, now, everyAlarm: true });
  const known = new Map((await prisma.calendarEntry.findMany({ where: { syncId } })).map((r) => [r.uid, r]));
  const wanted = new Set(entries.map((e) => e.uid));

  const missing = [...known.values()].filter((r) => !wanted.has(r.uid));
  const history = await keptAsHistory(profileId, missing, includeApplications, now);
  const leaving = missing.filter((r) => !history.has(r.uid));
  const planned = entries.map((e) => ({ e, body: payloadFor(provider as OAuthProvider, e, { timeZone, reminders }), row: known.get(e.uid) }));
  const changed = planned.filter(({ body, row }) => row && row.state !== "removed" && (row.state === "pending" || row.hash !== hashOf(body)));
  // O que já passou antes de conectar não entra: o calendário começa do que ainda vem.
  const fresh = planned.filter(({ e, row }) => !row && endOf(e) > now).sort((a, b) => a.e.start.getTime() - b.e.start.getTime());

  for (const row of leaving) {
    if (row.state !== "removed" && (row.externalId || row.state === "pending")) {
      await patiently(deadline, () => api.remove(calendarId, row));
      out.removed++;
    }
    await prisma.calendarEntry.deleteMany({ where: { syncId, uid: row.uid } });
  }

  const put = async (e: IcsEntry, body: Record<string, unknown>, row: Pick<CalendarEntry, "key" | "externalId">) => {
    const where = { syncId_uid: { syncId, uid: e.uid } };
    const result = await patiently(deadline, () => api.write(calendarId, row, body));
    if (result.kind === "missing") {
      if (!(await patiently(deadline, () => api.exists(calendarId)))) throw new CalendarGone();
      // A pessoa apagou este compromisso por lá: a escolha dela vale.
      await prisma.calendarEntry.update({ where, data: { state: "removed" } });
      return;
    }
    const ok = result.kind === "ok";
    await prisma.calendarEntry.update({ where, data: { state: ok ? "ok" : "refused", hash: hashOf(body), endsAt: endOf(e), ...(ok ? { externalId: result.id } : {}) } });
    if (ok) out.written++;
    else {
      out.refused++;
      logger.warn({ provider, reason: result.message }, "compromisso recusado pelo calendário");
    }
  };
  for (const { e, body, row } of changed) await put(e, body, row!);
  for (const { e, body } of fresh) {
    if (Date.now() > deadline) throw new OutOfTime();
    await put(e, body, await prisma.calendarEntry.create({ data: { syncId, uid: e.uid, key: randomBytes(16).toString("hex"), endsAt: endOf(e) } }));
  }
}

/** Avisa que a gravação parou e o que fazer. Uma vez por motivo. */
async function tell(s: Loaded, title: string, body: string, key: string): Promise<void> {
  const provider = s.grant.provider as OAuthProvider;
  await notify({ userId: s.grant.profile.userId, profileId: s.grant.profileId, kind: "connection", title, body: body.slice(0, 600), link: calendarPage(provider), dedupeKey: `agenda:${s.grantId}:${key}` });
}

async function failed(s: Loaded, err: unknown, now: Date): Promise<void> {
  const provider = s.grant.provider as OAuthProvider;
  const { at, The } = CALENDARS[provider];
  // A pessoa desconectou enquanto o Farol gravava.
  if (!(await prisma.calendarSync.count({ where: { grantId: s.grantId } }))) return;
  if (err instanceof CalendarGone) {
    await prisma.calendarSync.updateMany({ where: { grantId: s.grantId }, data: { goneAt: now, fingerprint: null } });
    await tell(s, `O calendário do Farol foi apagado ${at}`, "Nada mais é gravado lá até você decidir: criar o calendário de novo ou desconectar.", `apagado:${now.toISOString().slice(0, 10)}`);
    return;
  }
  if (err instanceof OAuthError && err.kind !== "retry") {
    await markExpired(s.grant, err.message);
    if (await prisma.oAuthGrant.count({ where: { id: s.grantId, status: "expired" } }))
      await tell(s, `${The} precisa ser conectado de novo`, `${err.message} O que já foi gravado continua lá; os eventos novos esperam.`, `vencida:${s.grant.createdAt.getTime()}`);
    return;
  }
  if (!(err instanceof OAuthError)) logger.error({ err, provider }, "falha ao gravar no calendário");
  const message = err instanceof OAuthError ? err.message : `Não deu para gravar ${at}. O Farol tenta de novo.`;
  const failures = s.failures + 1;
  const wait = Math.max(BACKOFF_MINUTES[Math.min(failures, BACKOFF_MINUTES.length) - 1]! * 60_000, err instanceof OAuthError ? (err.retryAfter ?? 0) : 0);
  await prisma.calendarSync.updateMany({ where: { grantId: s.grantId }, data: { failures, lastError: message, nextSyncAt: new Date(now.getTime() + wait) } });
  if (failures === NOTIFY_AT) await tell(s, `Os eventos não estão chegando ${at}`, message, `falhas:${now.toISOString().slice(0, 10)}`);
}

/** Grava o que mudou numa conexão. `check` confere também se o calendário continua lá (a pessoa pediu para gravar agora). */
export async function syncCalendar(grantId: string, opts: { deadline: number; check?: boolean; now?: Date }): Promise<SyncResult> {
  const now = opts.now ?? new Date();
  const out: SyncResult = { status: "ok", written: 0, removed: 0, refused: 0 };
  const { count } = await prisma.calendarSync.updateMany({
    where: { grantId, goneAt: null, grant: { status: "ok" }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    data: { leaseUntil: new Date(now.getTime() + LEASE_MS), nextSyncAt: new Date(now.getTime() + NEXT_MS) },
  });
  if (!count) {
    // Quem está gravando agora confere de novo antes de terminar; se já conferiu, a próxima rodada pega.
    const { count: running } = await prisma.calendarSync.updateMany({ where: { grantId, leaseUntil: { gte: now } }, data: { nextSyncAt: now } });
    return { ...out, status: running ? "busy" : "off" };
  }
  try {
    const s = await prisma.calendarSync.findUniqueOrThrow({ where: { grantId }, ...loaded });
    if (await minorWithoutGuardian(s.grant.profileId)) return { ...out, status: "off" };
    const api = API[s.grant.provider as OAuthProvider](accountCall(s.grant));
    try {
      const calendarId = s.calendarId ?? (await createCalendar(s, api));
      if (opts.check && s.calendarId && !(await patiently(opts.deadline, () => api.exists(calendarId)))) throw new CalendarGone();
      // O que mudar enquanto grava entra na volta seguinte.
      for (let round = 0; round < 3; round++) {
        const print = await currentPrint(s);
        if (print === s.fingerprint) break;
        await writeChanges(s, api, calendarId, out, { deadline: opts.deadline, now });
        s.fingerprint = print;
      }
      await prisma.calendarSync.updateMany({ where: { grantId }, data: { fingerprint: s.fingerprint, failures: 0, lastError: null, lastSyncAt: new Date() } });
    } catch (err) {
      if (err instanceof OutOfTime) {
        // Muita coisa de uma vez: o que falta sai na próxima rodada.
        await prisma.calendarSync.updateMany({ where: { grantId }, data: { nextSyncAt: now, lastSyncAt: new Date() } });
        return { ...out, status: "partial" };
      }
      await failed(s, err, now);
      return { ...out, status: "failed" };
    }
    return out;
  } finally {
    await prisma.calendarSync.updateMany({ where: { grantId }, data: { leaseUntil: null } });
  }
}

export interface CalendarsTick {
  synced: number;
  written: number;
  failed: number;
}

/** Conexões cuja hora chegou. */
export async function syncDueCalendars(opts: { deadline: number }): Promise<CalendarsTick> {
  const out: CalendarsTick = { synced: 0, written: 0, failed: 0 };
  const due = await prisma.calendarSync.findMany({
    where: { goneAt: null, grant: { status: "ok" }, nextSyncAt: { lte: new Date() } },
    orderBy: { nextSyncAt: "asc" },
    select: { grantId: true },
    take: 200,
  });
  for (const { grantId } of due) {
    if (Date.now() > opts.deadline - 5_000) break;
    const r = await syncCalendar(grantId, { deadline: opts.deadline });
    out.synced++;
    out.written += r.written + r.removed;
    if (r.status === "failed") out.failed++;
  }
  return out;
}

/** Depois de uma mudança num perfil: grava agora nas agendas ligadas a ele, se houver. */
export async function syncProfileCalendars(profileId: string, opts: { deadline: number }): Promise<void> {
  const rows = await prisma.calendarSync.findMany({
    // Uma conexão com falha espera a vez dela.
    where: { goneAt: null, grant: { profileId, status: "ok" }, OR: [{ failures: 0 }, { nextSyncAt: { lte: new Date() } }] },
    select: { grantId: true },
  });
  await Promise.all(rows.map((r) => syncCalendar(r.grantId, opts)));
}
