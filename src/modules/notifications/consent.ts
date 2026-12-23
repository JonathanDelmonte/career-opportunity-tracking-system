import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import type { Channel } from "./catalog";
import { NoticeError } from "./errors";

/**
 * Autorização de cada canal fora do Farol, por conta (LGPD, art. 7º, I). O texto aceito fica registrado e
 * a versão muda quando mudar o que é feito com os dados. Revogar desliga o canal e apaga o que ele guardava.
 */

export const NOTICE_CONSENTS: Record<Channel, { version: string; label: string; terms: string }> = {
  push: {
    version: "2026-12",
    label: "Avisos no celular e no computador",
    terms:
      "Autorizo o Farol a mandar os avisos que eu escolher para os aparelhos que eu ligar. Cada aviso vai criptografado até o navegador pelo serviço de entrega dele (Google, Apple, Mozilla ou Microsoft), que vê o endereço do aparelho, o horário e o tamanho da mensagem, mas não o texto. O Farol guarda esse endereço criptografado. Posso desligar cada aparelho quando quiser.",
  },
  email: {
    version: "2026-12",
    label: "Avisos por e-mail",
    terms:
      "Autorizo o Farol a mandar os avisos que eu escolher para o e-mail da minha conta, pelo mesmo script do Gmail que envia as minhas candidaturas. O texto do aviso (vagas, empresas, eventos e datas) passa pelo Google como qualquer e-mail e conta no limite diário da conta que envia. Posso desligar quando quiser.",
  },
  telegram: {
    version: "2026-12",
    label: "Avisos no Telegram",
    terms:
      "Autorizo o Farol a mandar os avisos que eu escolher para a minha conversa com o bot que eu criei no Telegram. As mensagens com bots ficam nos servidores do Telegram, sem criptografia de ponta a ponta. O Farol guarda o token do bot e o número da conversa criptografados e, no que o bot recebe, procura só o código que liga esta conta: não guarda nem usa o resto. Posso desligar quando quiser, o que apaga os dois.",
  },
};

const kindOf = (channel: Channel) => `notice_${channel}` as const;

export async function hasNoticeConsent(userId: string, channel: Channel): Promise<boolean> {
  return (await prisma.consent.count({ where: { userId, kind: kindOf(channel), version: NOTICE_CONSENTS[channel].version, revokedAt: null } })) > 0;
}

/** Registra a autorização, se ainda não houver. `accepted` é o que a pessoa marcou agora na tela. */
export async function grantNoticeConsent(userId: string, channel: Channel, accepted: boolean, meta: RequestMeta): Promise<void> {
  if (await hasNoticeConsent(userId, channel)) return;
  if (!accepted) throw new NoticeError("Para continuar, marque a autorização.");
  const { version, terms } = NOTICE_CONSENTS[channel];
  await prisma.consent.create({ data: { userId, kind: kindOf(channel), version, metadata: { terms } } });
  await audit({ action: `consent.notice_${channel}.grant`, userId, metadata: { version }, ...meta });
}

/** Revoga e desliga na hora: aparelhos, bot ou e-mail, e o que ainda não tinha saído por ali. */
export async function revokeNoticeConsent(userId: string, channel: Channel, meta: RequestMeta): Promise<void> {
  await prisma.$transaction([
    prisma.consent.updateMany({ where: { userId, kind: kindOf(channel), revokedAt: null }, data: { revokedAt: new Date() } }),
    channel === "push"
      ? prisma.pushDevice.deleteMany({ where: { userId } })
      : channel === "telegram"
        ? prisma.telegramLink.deleteMany({ where: { userId } })
        : prisma.noticeSettings.updateMany({ where: { userId }, data: { emailProfileId: null } }),
    prisma.noticeDelivery.updateMany({ where: { userId, channel, status: "PENDING" }, data: { status: "SKIPPED", error: "O canal foi desligado." } }),
  ]);
  await audit({ action: `consent.notice_${channel}.revoke`, userId, ...meta });
}
