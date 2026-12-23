import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import type { OAuthProvider } from "@/modules/oauth/catalog";

/**
 * Autorização para reconhecer respostas na caixa de e-mail, por perfil e por serviço (LGPD, art. 7º, I). O
 * texto aceito fica registrado, e a versão muda quando mudar o que é feito com as mensagens.
 */

const KEPT =
  "O que não for reconhecido é descartado na hora, sem ser guardado. O que for reconhecido fica criptografado, com quem enviou, o assunto e um trecho do texto, até eu conferir. Se eu descartar, o conteúdo é apagado; se eu confirmar, fica no histórico da candidatura. Nada muda numa candidatura sem a minha confirmação, e nenhuma mensagem vai para uma IA.";

export const MAILBOX_CONSENTS: Record<OAuthProvider, { kind: "mailbox_google" | "mailbox_microsoft"; version: string; label: string; terms: string }> = {
  google: {
    kind: "mailbox_google",
    version: "2026-12",
    label: "Respostas das empresas no Gmail",
    terms: `Autorizo o Farol a receber, do script que eu instalo na minha conta do Google, as mensagens que combinam com as candidaturas deste perfil: quem enviou, o assunto, a data, a conferência do remetente feita pelo Google e o começo do texto. A permissão do script é só de leitura. Ele procura as empresas, os sistemas de recrutamento e os e-mails de candidatura que o Farol informa. ${KEPT} Posso desligar quando quiser, o que invalida o acesso do script na hora.`,
  },
  microsoft: {
    kind: "mailbox_microsoft",
    version: "2026-12",
    label: "Respostas das empresas no Outlook",
    terms: `Autorizo o Farol a ler a minha caixa de e-mail do Outlook para reconhecer respostas às candidaturas deste perfil. A Microsoft não oferece uma permissão menor: a autorização alcança todas as mensagens. O Farol confere só quem enviou, o assunto e a data das mensagens novas e abre o texto apenas das que parecem falar de um processo seletivo. ${KEPT} O Farol guarda a autorização criptografada, e posso desligar quando quiser.`,
  },
};

const now = (provider: OAuthProvider) => ({ kind: MAILBOX_CONSENTS[provider].kind, version: MAILBOX_CONSENTS[provider].version, revokedAt: null });

export async function hasMailboxConsent(userId: string, profileId: string, provider: OAuthProvider): Promise<boolean> {
  return (await prisma.consent.count({ where: { userId, profileId, ...now(provider) } })) > 0;
}

export async function grantMailboxConsent(userId: string, profileId: string, provider: OAuthProvider, meta: RequestMeta): Promise<void> {
  if (await hasMailboxConsent(userId, profileId, provider)) return;
  const { kind, version, terms } = MAILBOX_CONSENTS[provider];
  await prisma.consent.create({ data: { userId, profileId, kind, version, metadata: { terms } } });
  await audit({ action: `consent.${kind}.grant`, userId, profileId, metadata: { version }, ...meta });
}

export async function endMailboxConsent(userId: string, profileId: string, provider: OAuthProvider, meta: RequestMeta): Promise<void> {
  const { kind } = MAILBOX_CONSENTS[provider];
  const { count } = await prisma.consent.updateMany({ where: { userId, profileId, kind, revokedAt: null }, data: { revokedAt: new Date() } });
  if (count) await audit({ action: `consent.${kind}.revoke`, userId, profileId, ...meta });
}
