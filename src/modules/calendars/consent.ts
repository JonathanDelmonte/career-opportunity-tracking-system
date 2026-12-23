import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import type { OAuthProvider } from "@/modules/oauth/catalog";
import { CALENDARS } from "./catalog";

/**
 * Autorização para gravar numa agenda, por perfil e por serviço (LGPD, art. 7º, I). O texto aceito fica
 * registrado, e a versão muda quando mudar o que é feito com os dados.
 */

const WHAT =
  "Vão o título, as datas, o lugar, os endereços oficiais, a organização, o preço, o resumo de cada evento e a minha situação nele e, se eu deixar ligado, os lembretes. Com a opção de candidaturas, vão também as entrevistas e tarefas, com a vaga e a empresa. As minhas observações nunca vão.";
const END = "O Farol guarda a autorização criptografada. Posso desconectar quando quiser; o que já foi gravado fica na minha conta, a não ser que eu peça para apagar.";

export const CALENDAR_CONSENTS: Record<OAuthProvider, { version: string; label: string; terms: string }> = {
  google: {
    version: "2026-12",
    label: "Gravação no Google Agenda",
    terms: `Autorizo o Farol a criar um calendário próprio na minha conta do Google e a gravar nele os eventos salvos deste perfil. ${WHAT} A permissão pedida ao Google alcança só os calendários criados pelo aplicativo: o Farol não vê nem muda o resto da minha agenda. ${END}`,
  },
  microsoft: {
    version: "2026-12",
    label: "Gravação no Outlook",
    terms: `Autorizo o Farol a criar um calendário próprio na minha conta da Microsoft e a gravar nele os eventos salvos deste perfil. ${WHAT} A Microsoft não oferece uma permissão menor: a autorização alcança todos os meus calendários, mas o Farol só lê e muda o que ele mesmo criou. ${END}`,
  },
};

export async function hasCalendarConsent(userId: string, profileId: string, provider: OAuthProvider): Promise<boolean> {
  return (await prisma.consent.count({ where: { userId, profileId, kind: CALENDARS[provider].consent, version: CALENDAR_CONSENTS[provider].version, revokedAt: null } })) > 0;
}

export async function grantCalendarConsent(userId: string, profileId: string, provider: OAuthProvider, meta: RequestMeta): Promise<void> {
  if (await hasCalendarConsent(userId, profileId, provider)) return;
  const { version, terms } = CALENDAR_CONSENTS[provider];
  const kind = CALENDARS[provider].consent;
  await prisma.consent.create({ data: { userId, profileId, kind, version, metadata: { terms } } });
  await audit({ action: `consent.${kind}.grant`, userId, profileId, metadata: { version }, ...meta });
}

export async function endCalendarConsent(userId: string, profileId: string, provider: OAuthProvider, meta: RequestMeta): Promise<void> {
  const kind = CALENDARS[provider].consent;
  const { count } = await prisma.consent.updateMany({ where: { userId, profileId, kind, revokedAt: null }, data: { revokedAt: new Date() } });
  if (count) await audit({ action: `consent.${kind}.revoke`, userId, profileId, ...meta });
}
