import "server-only";
import { prisma } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { GUARDIAN_MESSAGE, grantApplicationConsent, hasApplicationConsent, minorWithoutGuardian } from "../consent";
import { ApplicationError } from "../errors";
import { EXTENSION_TOKEN_PREFIX } from "./protocol";

/**
 * Navegadores conectados a um perfil. O código de conexão só existe na extensão (o banco guarda a
 * impressão SHA-256) e só vale para as candidaturas daquele perfil: não abre o Farol nem outros perfis.
 */

export const CONNECTIONS_MAX = 5;
const CONNECTIONS_PER_HOUR = 20;
/** De quanto em quanto tempo a data do último uso é atualizada. */
const SEEN_EVERY_MS = 5 * 60_000;

/** "Chrome no Windows": nome da conexão na lista, para a pessoa saber qual desligar. */
export function browserLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const browser = /\bEdg\//.test(ua) ? "Edge" : /\bOPR\//.test(ua) ? "Opera" : /\bVivaldi\//.test(ua) ? "Vivaldi" : /\bChrome\//.test(ua) ? "Chrome" : "Navegador";
  const system = /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "ChromeOS" : /Macintosh|Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  return system ? `${browser} no ${system}` : browser;
}

export const listConnections = (profileId: string) =>
  prisma.extensionConnection.findMany({ where: { profileId }, orderBy: { createdAt: "asc" }, omit: { tokenHash: true, profileId: true } });

/** Conecta um navegador ao perfil. O código volta só nesta chamada. */
export async function connectExtension(userId: string, profileId: string, opts: { consent: boolean }, meta: RequestMeta): Promise<string> {
  if (await minorWithoutGuardian(profileId)) throw new ApplicationError(GUARDIAN_MESSAGE, "consent");
  const recent = await prisma.auditLog.count({ where: { userId, action: "extension.connect", createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
  if (recent >= CONNECTIONS_PER_HOUR) throw new ApplicationError("Muitas conexões na última hora. Tente de novo mais tarde.");
  if (!(await hasApplicationConsent(userId, profileId, "browser_extension"))) {
    if (!opts.consent) throw new ApplicationError("Para conectar, marque a autorização da extensão.", "consent");
    await grantApplicationConsent(userId, profileId, "browser_extension", meta);
  }
  if ((await prisma.extensionConnection.count({ where: { profileId } })) >= CONNECTIONS_MAX)
    throw new ApplicationError(`O limite é de ${CONNECTIONS_MAX} navegadores por perfil. Desconecte um que você não usa mais.`);
  const token = `${EXTENSION_TOKEN_PREFIX}${randomToken(32)}`;
  const connection = await prisma.extensionConnection.create({ data: { profileId, label: browserLabel(meta.userAgent ?? null), tokenHash: sha256Hex(token), tokenHint: token.slice(-4) }, select: { id: true } });
  await audit({ action: "extension.connect", userId, profileId, entityType: "extension", entityId: connection.id, ...meta });
  return token;
}

export async function disconnectExtension(userId: string, connectionId: string, meta: RequestMeta): Promise<boolean> {
  const connection = await prisma.extensionConnection.findFirst({ where: { id: connectionId, profile: { userId } }, select: { id: true, profileId: true } });
  if (!connection) return false;
  await prisma.extensionConnection.deleteMany({ where: { id: connection.id } });
  await audit({ action: "extension.disconnect", userId, profileId: connection.profileId, entityType: "extension", entityId: connection.id, ...meta });
  return true;
}

export interface ExtensionSession {
  connectionId: string;
  userId: string;
  profileId: string;
  profileLabel: string;
  personName: string | null;
  meta: RequestMeta;
}

export type SessionResult = { ok: true; session: ExtensionSession } | { ok: false; status: 401 | 403; code: "disconnected" | "policy" | "guardian"; error: string };

/** Confere o código a cada chamada: desconectar, revogar ou apagar o perfil vale na hora. */
export async function extensionSession(token: string, meta: RequestMeta, version: string | null): Promise<SessionResult> {
  const gone = { ok: false, status: 401, code: "disconnected", error: "Este navegador não está mais conectado ao Farol. Conecte de novo em Configurações › Extensão do navegador." } as const;
  if (!token.startsWith(EXTENSION_TOKEN_PREFIX)) return gone;
  const connection = await prisma.extensionConnection.findUnique({
    where: { tokenHash: sha256Hex(token) },
    include: { profile: { select: { userId: true, label: true, personal: { select: { fullName: true } } } } },
  });
  if (!connection) return gone;
  const { userId, label, personal } = connection.profile;
  if (!(await hasApplicationConsent(userId, connection.profileId, "browser_extension"))) return gone;
  if (!(await hasCurrentPrivacyConsent(userId))) return { ok: false, status: 403, code: "policy", error: "A política de privacidade do Farol mudou. Abra o Farol, leia e aceite para continuar." };
  if (await minorWithoutGuardian(connection.profileId)) return { ok: false, status: 403, code: "guardian", error: GUARDIAN_MESSAGE };
  const now = new Date();
  if (!connection.lastSeenAt || now.getTime() - connection.lastSeenAt.getTime() > SEEN_EVERY_MS || (version && version !== connection.version))
    await prisma.extensionConnection.updateMany({ where: { id: connection.id }, data: { lastSeenAt: now, ...(version ? { version: version.slice(0, 20) } : {}) } });
  return { ok: true, session: { connectionId: connection.id, userId, profileId: connection.profileId, profileLabel: label, personName: personal?.fullName ?? null, meta } };
}
