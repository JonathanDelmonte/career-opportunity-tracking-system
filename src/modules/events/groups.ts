import "server-only";
import { prisma } from "@/lib/db";
import type { SavedEventStatus } from "@/generated/prisma/enums";
import { syncReminders } from "./reminders";

/**
 * O mesmo evento em fontes diferentes (ou cadastrado várias vezes na mesma) forma um grupo: a cópia vista
 * primeiro é a referência, e é ela que aparece nas listas, é salva e recebe os lembretes.
 */

const LINK = { id: true, dedupKey: true, urlKey: true, cityKey: true, format: true } as const;
type LinkRow = { id: string; dedupKey: string; urlKey: string | null; cityKey: string | null; format: string | null };

/** O mesmo site no mesmo dia só é o mesmo evento se as cidades não se contradizem. */
const compatible = (a: LinkRow, b: LinkRow) => !a.cityKey || !b.cityKey || a.cityKey === b.cityKey;

const RANK: Record<SavedEventStatus, number> = { SAVED: 0, INTERESTED: 1, REGISTERED: 2, ATTENDED: 3 };

/** Passa o que os perfis registraram num evento para outro do mesmo grupo. */
async function moveReferences(fromId: string, toId: string): Promise<void> {
  const [matches, saves] = await Promise.all([prisma.eventMatch.findMany({ where: { eventId: fromId } }), prisma.savedEvent.findMany({ where: { eventId: fromId } })]);
  for (const m of matches) {
    const target = await prisma.eventMatch.findUnique({ where: { profileId_eventId: { profileId: m.profileId, eventId: toId } } });
    if (!target) await prisma.eventMatch.update({ where: { id: m.id }, data: { eventId: toId } });
    else {
      await prisma.eventMatch.update({
        where: { id: target.id },
        data: {
          operationIds: [...new Set([...target.operationIds, ...m.operationIds])],
          firstMatchedAt: m.firstMatchedAt < target.firstMatchedAt ? m.firstMatchedAt : target.firstMatchedAt,
          seenAt: target.seenAt ?? m.seenAt,
          dismissedAt: target.dismissedAt ?? m.dismissedAt,
        },
      });
      await prisma.eventMatch.delete({ where: { id: m.id } });
    }
  }
  for (const s of saves) {
    const target = await prisma.savedEvent.findUnique({ where: { profileId_eventId: { profileId: s.profileId, eventId: toId } } });
    if (!target) {
      await prisma.savedEvent.update({ where: { id: s.id }, data: { eventId: toId } });
      await syncReminders(s.id);
    } else {
      // Salvo duas vezes: fica o registro mais adiantado, com as observações dos dois.
      const notes = [target.notes, s.notes].filter(Boolean).join("\n\n") || null;
      await prisma.savedEvent.update({ where: { id: target.id }, data: { notes, ...(RANK[s.status] > RANK[target.status] ? { status: s.status, statusChangedAt: s.statusChangedAt } : {}) } });
      await prisma.savedEvent.delete({ where: { id: s.id } });
    }
  }
}

/** Torna `rootId` a referência dos eventos dados e das cópias deles. */
async function linkTo(rootId: string, ids: string[]): Promise<void> {
  for (const id of ids) await moveReferences(id, rootId);
  await prisma.event.updateMany({ where: { canonicalId: { in: ids } }, data: { canonicalId: rootId } });
  await prisma.event.updateMany({ where: { id: { in: ids } }, data: { canonicalId: rootId } });
}

/** Procura duplicatas dos eventos recém-gravados e as liga à cópia mais antiga. */
export async function linkDuplicates(ids: string[]): Promise<number> {
  let linked = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await prisma.event.findMany({ where: { id: { in: ids.slice(i, i + 500) }, ownerProfileId: null, canonicalId: null }, select: LINK });
    if (!rows.length) continue;
    const dedupKeys = [...new Set(rows.map((r) => r.dedupKey))];
    const urlKeys = [...new Set(rows.map((r) => r.urlKey).filter((k): k is string => k !== null))];
    // Os próprios eventos entram na lista: o mais antigo de cada grupo vira a referência.
    const candidates = await prisma.event.findMany({
      where: { ownerProfileId: null, canonicalId: null, missingSince: null, OR: [{ dedupKey: { in: dedupKeys } }, { urlKey: { in: urlKeys } }] },
      select: LINK,
      orderBy: [{ firstSeenAt: "asc" }, { startsAt: "asc" }, { id: "asc" }],
    });
    const byDedup = new Map<string, LinkRow>();
    const byUrl = new Map<string, { root: LinkRow; row: LinkRow }[]>();
    const groups = new Map<string, string[]>();
    for (const c of candidates) {
      const root = byDedup.get(c.dedupKey) ?? (c.urlKey ? byUrl.get(c.urlKey)?.find((x) => compatible(x.row, c))?.root : undefined) ?? c;
      if (root !== c) groups.set(root.id, [...(groups.get(root.id) ?? []), c.id]);
      if (!byDedup.has(c.dedupKey)) byDedup.set(c.dedupKey, root);
      if (c.urlKey) byUrl.set(c.urlKey, [...(byUrl.get(c.urlKey) ?? []), { root, row: c }]);
    }
    for (const [rootId, list] of groups) {
      await linkTo(rootId, list);
      linked += list.length;
    }
  }
  return linked;
}

/**
 * A referência do grupo saiu da fonte dela, mas outra fonte ainda mostra o evento: essa cópia assume o
 * lugar, com o que as pessoas tinham registrado.
 */
export async function promoteDuplicate(rootId: string): Promise<string | null> {
  const next = await prisma.event.findFirst({ where: { canonicalId: rootId, missingSince: null }, orderBy: [{ firstSeenAt: "asc" }, { id: "asc" }], select: { id: true } });
  if (!next) return null;
  await prisma.event.update({ where: { id: next.id }, data: { canonicalId: null } });
  await linkTo(next.id, [rootId]);
  return next.id;
}
