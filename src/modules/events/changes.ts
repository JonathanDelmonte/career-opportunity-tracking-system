import "server-only";
import { prisma } from "@/lib/db";
import { notify } from "@/modules/notifications/service";
import { CHANGE_ORDER, changeLabel, changeSentence, type EventChangeData } from "./diff";
import { syncReminders } from "./reminders";

/** Leva as mudanças de um evento a quem o salvou: refaz os lembretes e avisa. */

export interface ChangedEvent {
  eventId: string;
  changes: EventChangeData[];
}

/** A mesma mudança lida em outra fonte do grupo, dentro deste prazo, não gera um segundo aviso. */
const SAME_NEWS_MS = 30 * 86_400_000;

export async function announceChanges(items: ChangedEvent[], now = new Date()): Promise<number> {
  let sent = 0;
  for (const item of items) {
    const event = await prisma.event.findUnique({ where: { id: item.eventId }, select: { id: true, title: true, source: true, canonicalId: true, lastsUntil: true } });
    if (!event) continue;
    const root = event.canonicalId ?? event.id;
    const group = await prisma.event.findMany({ where: { OR: [{ id: root }, { canonicalId: root }] }, select: { id: true, missingSince: true } });
    const ids = group.map((g) => g.id);
    const savers = await prisma.savedEvent.findMany({
      where: { eventId: { in: ids } },
      select: { id: true, eventId: true, profileId: true, status: true, profile: { select: { userId: true, calendarSettings: { select: { notifyChanges: true } } } } },
    });
    if (!savers.length) continue;
    for (const s of savers) if (s.eventId === event.id) await syncReminders(s.id, { now });
    if (event.lastsUntil <= now) continue;

    // O que já foi contado por outra fonte do mesmo evento não se repete.
    const others = await prisma.eventChange.findMany({
      where: { eventId: { in: ids.filter((id) => id !== event.id) }, detectedAt: { gt: new Date(now.getTime() - SAME_NEWS_MS) } },
      select: { kind: true, after: true },
    });
    const known = new Set(others.map((c) => `${c.kind}|${c.after ?? ""}`));
    const stillListed = group.some((g) => g.missingSince === null);
    const news = item.changes
      .filter((c) => c.kind !== "back" && !(c.kind === "missing" && stillListed) && !known.has(`${c.kind}|${c.after ?? ""}`))
      .sort((a, b) => CHANGE_ORDER.indexOf(a.kind) - CHANGE_ORDER.indexOf(b.kind));
    if (!news.length) continue;

    for (const s of savers) {
      if (s.profile.calendarSettings?.notifyChanges === false || s.status === "ATTENDED") continue;
      await notify({
        userId: s.profile.userId,
        profileId: s.profileId,
        kind: "event_change",
        title: `${changeLabel(news[0]!, event.source)}: ${event.title}`.slice(0, 200),
        body: news.map((c) => changeSentence(c, event.source)).join(" ").slice(0, 600),
        link: `/eventos/${s.eventId}`,
      });
      sent++;
    }
  }
  return sent;
}
