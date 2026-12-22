import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

/** Campos de controle interno, que não dizem nada a quem lê a exportação. */
const INTERNAL = {
  ownerProfileId: true, feedKey: true, seriesKey: true, cityKey: true, searchText: true, pageFacts: true, nextCheckAt: true,
  dedupKey: true, urlKey: true, contentHash: true, canonicalId: true, createdAt: true, updatedAt: true,
} as const satisfies Prisma.EventOmit;

/**
 * Eventos de um perfil para a exportação da conta: os salvos (com observações e lembretes), os que só ele
 * vê, os encontrados pelas buscas, as páginas da web, as agendas e o calendário. Os endereços das agendas
 * .ics e o da assinatura ficam de fora: quem tem um deles lê o calendário.
 */
export async function exportEvents(profileId: string) {
  const [savedEvents, privateEvents, eventMatches, eventWebPages, eventAgendas, calendarSettings, calendarFeed] = await Promise.all([
    prisma.savedEvent.findMany({
      where: { profileId },
      orderBy: { createdAt: "asc" },
      omit: { profileId: true },
      include: { event: { omit: INTERNAL }, reminders: { orderBy: { remindAt: "asc" }, omit: { id: true, savedEventId: true } } },
    }),
    prisma.event.findMany({ where: { ownerProfileId: profileId }, orderBy: { startsAt: "asc" }, omit: INTERNAL }),
    prisma.eventMatch.findMany({ where: { profileId }, orderBy: { firstMatchedAt: "asc" }, omit: { id: true, profileId: true }, include: { event: { omit: INTERNAL } } }),
    prisma.eventWebPage.findMany({ where: { profileId }, orderBy: { foundAt: "asc" }, omit: { id: true, profileId: true, queryKey: true } }),
    prisma.eventAgenda.findMany({ where: { profileId }, orderBy: { createdAt: "asc" }, omit: { profileId: true, feedKey: true, urlEnc: true } }),
    prisma.calendarSettings.findUnique({ where: { profileId }, omit: { profileId: true } }),
    prisma.calendarFeed.findUnique({ where: { profileId }, omit: { id: true, profileId: true, tokenHash: true } }),
  ]);
  return { savedEvents, privateEvents, eventMatches, eventWebPages, eventAgendas, calendarSettings, calendarFeed };
}
