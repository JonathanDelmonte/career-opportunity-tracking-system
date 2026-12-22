import "server-only";
import { prisma } from "@/lib/db";
import { encryptField } from "@/lib/crypto";
import { checkPublicUrl, SafeFetchError } from "@/lib/safe-fetch";
import type { Prisma } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { NotFoundError } from "@/modules/profiles/access";
import { claimFeedIfDue, recordFeedSuccess } from "@/modules/search/feed-state";
import { SourceError } from "@/modules/sources/types";
import { recognizeAgenda, type AgendaRef } from "./agenda-ref";
import { fetchMeetupGroup } from "./connectors/ics";
import { agendaContext } from "./crypto-context";
import { ensureEventFeeds, eventFeedSpec, readCalendarUrl, refreshEventFeed, storeFeedContents } from "./feeds";
import { lumaCity } from "./places";
import { EVENT_SOURCE_INFO } from "./registry";
import { EventError } from "./saved";
import { profileTimeZone } from "./settings";

/** Agendas que um perfil acompanha: cidade do Luma, grupo do Meetup ou um calendário .ics qualquer. */

export const AGENDAS_MAX = 20;
const FOLLOWS_PER_HOUR = 30;

export interface FollowResult {
  id: string;
  label: string;
  feedKey: string;
  /** Eventos futuros lidos agora; null quando a agenda já estava em dia. */
  events: number | null;
}

/** Acompanha uma agenda. A primeira leitura confirma que o endereço funciona. */
export async function followAgenda(userId: string, profileId: string, input: string, meta: RequestMeta, now = new Date()): Promise<FollowResult> {
  const ref = recognizeAgenda(input);
  if ("error" in ref) throw new EventError(ref.error, "address");
  if ((await prisma.eventAgenda.count({ where: { profileId } })) >= AGENDAS_MAX) throw new EventError(`Cada perfil pode acompanhar até ${AGENDAS_MAX} agendas.`, "address");
  const recent = await prisma.auditLog.count({ where: { userId, action: "agenda.follow", createdAt: { gt: new Date(now.getTime() - 3_600_000) } } });
  if (recent >= FOLLOWS_PER_HOUR) throw new EventError("Muitas agendas adicionadas na última hora. Tente de novo mais tarde.", "address");
  const result = ref.kind === "ics" ? await followCalendar(profileId, ref.url, now) : await followPublic(profileId, ref, now);
  // O endereço de um .ics pode ter um código de acesso: a auditoria guarda só o tipo.
  await audit({ action: "agenda.follow", userId, profileId, entityType: "eventAgenda", entityId: result.id, metadata: { kind: ref.kind }, ...meta });
  return result;
}

async function rejectRepeated(profileId: string, feedKey: string): Promise<void> {
  if (await prisma.eventAgenda.count({ where: { profileId, feedKey } })) throw new EventError("Este perfil já acompanha essa agenda.", "address");
}

async function followPublic(profileId: string, ref: Exclude<AgendaRef, { kind: "ics" }>, now: Date): Promise<FollowResult> {
  const feedKey = ref.kind === "luma" ? `luma:${ref.slug}` : `meetup:${ref.group}`;
  await rejectRepeated(profileId, feedKey);
  let label = ref.kind === "luma" ? lumaCity(ref.slug)!.name : ref.group;
  let events: number | null = null;
  const known = await prisma.sourceFeed.findUnique({ where: { key: feedKey } });
  if (known?.lastSuccessAt) label = known.label ?? label;
  else if (ref.kind === "meetup") {
    // Grupo ainda não lido: uma resposta de "não existe" não pode virar uma agenda vazia.
    try {
      const data = await fetchMeetupGroup(ref.group, now);
      label = data.name?.slice(0, 120) || label;
      await ensureEventFeeds([feedKey], { [feedKey]: label });
      const stored = await storeFeedContents(feedKey, eventFeedSpec(feedKey)!, { ...data, ownerProfileId: null }, now);
      await recordFeedSuccess(feedKey, { now, intervalMinutes: EVENT_SOURCE_INFO.meetup.intervalMinutes!, itemCount: stored.fetched });
      events = stored.fetched;
    } catch (err) {
      if (!(err instanceof SourceError)) throw err;
      throw new EventError(err.kind === "not_found" ? "Esse grupo não existe no Meetup ou não tem calendário público." : err.message, "address");
    }
  } else {
    await ensureEventFeeds([feedKey]);
    if (await claimFeedIfDue(feedKey, now)) {
      const read = await refreshEventFeed(feedKey, now);
      if (read.status === "ok") events = read.fetched;
    }
  }
  const row = await prisma.eventAgenda.create({ data: { profileId, kind: ref.kind, feedKey, label } });
  return { id: row.id, label, feedKey, events };
}

async function followCalendar(profileId: string, url: string, now: Date): Promise<FollowResult> {
  let host: string;
  try {
    host = checkPublicUrl(url).hostname.replace(/^www\./, "");
  } catch (err) {
    throw new EventError(err instanceof SafeFetchError ? err.message : "Endereço inválido.", "address");
  }
  // A linha nasce antes da leitura: o id dela é a chave da agenda e parte da identificação dos eventos.
  const row = await prisma.eventAgenda.create({ data: { profileId, kind: "ics", feedKey: `rascunho:${now.getTime()}`, label: host, urlHint: host } });
  const feedKey = `ics:${row.id}`;
  try {
    const defaultTimeZone = await profileTimeZone(profileId);
    const read = await readCalendarUrl(url, row.id, defaultTimeZone, now);
    const label = read.name?.slice(0, 120) || host;
    await prisma.eventAgenda.update({ where: { id: row.id }, data: { feedKey, label, urlEnc: encryptField(url, agendaContext(row.id)) } });
    await ensureEventFeeds([feedKey], { [feedKey]: label });
    const stored = await storeFeedContents(feedKey, eventFeedSpec(feedKey)!, { events: read.events, complete: read.truncated === 0, ownerProfileId: profileId, defaultTimeZone }, now);
    await recordFeedSuccess(feedKey, { now, intervalMinutes: EVENT_SOURCE_INFO.ics.intervalMinutes!, itemCount: stored.fetched });
    return { id: row.id, label, feedKey, events: stored.fetched };
  } catch (err) {
    await prisma.event.deleteMany({ where: { feedKey, ownerProfileId: profileId } });
    await prisma.sourceFeed.deleteMany({ where: { key: feedKey } });
    await prisma.eventAgenda.delete({ where: { id: row.id } });
    if (err instanceof SourceError) throw new EventError(err.message, "address");
    throw err;
  }
}

async function ownedAgenda(userId: string, id: string) {
  const agenda = id && typeof id === "string" ? await prisma.eventAgenda.findFirst({ where: { id, profile: { userId } } }) : null;
  if (!agenda) throw new NotFoundError("Agenda não encontrada");
  return agenda;
}

/** Deixa de acompanhar. Os eventos salvos ficam; os demais de uma agenda privada saem junto com ela. */
export async function unfollowAgenda(userId: string, id: string, meta: RequestMeta): Promise<{ label: string; kept: number }> {
  const agenda = await ownedAgenda(userId, id);
  let kept = 0;
  if (agenda.kind === "ics") {
    const mine: Prisma.EventWhereInput = { feedKey: agenda.feedKey, ownerProfileId: agenda.profileId };
    await prisma.event.deleteMany({ where: { ...mine, saved: { none: {} } } });
    kept = (await prisma.event.updateMany({ where: mine, data: { feedKey: null } })).count;
    await prisma.sourceFeed.deleteMany({ where: { key: agenda.feedKey } });
  }
  await prisma.eventAgenda.delete({ where: { id: agenda.id } });
  await audit({ action: "agenda.unfollow", userId, profileId: agenda.profileId, entityType: "eventAgenda", entityId: agenda.id, metadata: { kind: agenda.kind }, ...meta });
  return { label: agenda.label, kept };
}

/** Relê uma agenda a pedido da pessoa, respeitando um intervalo mínimo. */
export async function refreshAgenda(userId: string, id: string, now = new Date()): Promise<{ events: number }> {
  const agenda = await ownedAgenda(userId, id);
  await ensureEventFeeds([agenda.feedKey], { [agenda.feedKey]: agenda.label });
  const feed = await prisma.sourceFeed.findUniqueOrThrow({ where: { key: agenda.feedKey } });
  if (feed.lastAttemptAt && now.getTime() - feed.lastAttemptAt.getTime() < 10 * 60_000) throw new EventError("Esta agenda foi lida há menos de dez minutos.");
  await prisma.sourceFeed.updateMany({ where: { key: agenda.feedKey, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] }, data: { nextFetchAt: now } });
  if (!(await claimFeedIfDue(agenda.feedKey, now))) throw new EventError("Esta agenda já está sendo lida.");
  const result = await refreshEventFeed(agenda.feedKey, now);
  if (result.status !== "ok") throw new EventError(result.message ?? "Não foi possível ler a agenda agora.");
  return { events: result.fetched };
}

/** Agendas do perfil com a situação da última leitura. */
export async function listAgendas(profileId: string) {
  const agendas = await prisma.eventAgenda.findMany({ where: { profileId }, orderBy: [{ kind: "asc" }, { label: "asc" }] });
  const feeds = new Map((await prisma.sourceFeed.findMany({ where: { key: { in: agendas.map((a) => a.feedKey) } } })).map((f) => [f.key, f]));
  return agendas.map((a) => {
    const feed = feeds.get(a.feedKey);
    return {
      id: a.id,
      kind: a.kind as "luma" | "meetup" | "ics",
      feedKey: a.feedKey,
      label: a.kind === "luma" ? a.label : (feed?.label ?? a.label),
      hint: a.kind === "ics" ? a.urlHint : a.kind === "meetup" ? `meetup.com/${a.feedKey.slice("meetup:".length)}` : `luma.com/${a.feedKey.slice("luma:".length)}`,
      href: a.kind === "ics" ? null : a.kind === "meetup" ? `https://www.meetup.com/${a.feedKey.slice("meetup:".length)}/` : `https://luma.com/${a.feedKey.slice("luma:".length)}`,
      events: feed?.itemCount ?? 0,
      lastSuccessAt: feed?.lastSuccessAt ?? null,
      error: feed && feed.lastStatus !== "ok" ? feed.lastError : null,
    };
  });
}
export type AgendaView = Awaited<ReturnType<typeof listAgendas>>[number];
