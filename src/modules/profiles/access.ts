import { prisma } from "@/lib/db";

export class NotFoundError extends Error {
  constructor(message = "Recurso não encontrado") {
    super(message);
    this.name = "NotFoundError";
  }
}

/**
 * Garante que o perfil pertence ao usuário. É o ponto único de controle de acesso a dados
 * pessoais — toda leitura/escrita de dados de perfil passa por aqui (ou filtra por userId).
 * Para acesso compartilhado no futuro (ex.: outra pessoa da família com login próprio), basta estender esta função.
 */
export async function assertProfileOwner(userId: string, profileId: string) {
  if (!profileId || typeof profileId !== "string") throw new NotFoundError("Perfil não encontrado");
  const profile = await prisma.profile.findFirst({ where: { id: profileId, userId } });
  if (!profile) throw new NotFoundError("Perfil não encontrado");
  return profile;
}

export async function listProfiles(userId: string) {
  return prisma.profile.findMany({
    where: { userId },
    orderBy: [{ relation: "asc" }, { createdAt: "asc" }],
    include: { personal: { select: { fullName: true, birthDate: true, city: true, state: true } } },
  });
}

/** Perfil ativo do usuário (ou o primeiro, que passa a ser o ativo). */
export async function resolveActiveProfileId(userId: string, activeProfileId: string | null): Promise<string | null> {
  if (activeProfileId) {
    const owned = await prisma.profile.findFirst({ where: { id: activeProfileId, userId }, select: { id: true } });
    if (owned) return owned.id;
  }
  const first = await prisma.profile.findFirst({ where: { userId }, orderBy: [{ relation: "asc" }, { createdAt: "asc" }], select: { id: true } });
  if (first) await prisma.user.update({ where: { id: userId }, data: { activeProfileId: first.id } });
  return first?.id ?? null;
}
