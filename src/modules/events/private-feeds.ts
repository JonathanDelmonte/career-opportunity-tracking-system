import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

/**
 * O controle de leitura de uma agenda .ics guarda o nome do calendário e não pertence a nenhum perfil no
 * banco: sai junto com o perfil ou a conta, antes que as agendas sejam apagadas em cascata.
 */
export async function deletePrivateFeeds(profile: Prisma.ProfileWhereInput): Promise<void> {
  const mine = await prisma.eventAgenda.findMany({ where: { kind: "ics", profile }, select: { feedKey: true } });
  await prisma.sourceFeed.deleteMany({ where: { key: { in: mine.map((a) => a.feedKey) } } });
}
