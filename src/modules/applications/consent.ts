import "server-only";
import { calculateAge, todayParts } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { minorWithoutGuardian } from "@/modules/operations/consent";
import { cancelQueued, lockSending } from "./queue";
import { applicationSettings } from "./settings";

/**
 * Consentimentos da Fase 4, por perfil (LGPD, art. 7º, I; art. 14 para menores): conectar a extensão do
 * navegador, enviar e-mails pelo Gmail da pessoa e preparar candidaturas sozinho. O texto aceito fica
 * registrado junto com o consentimento, e a versão muda quando o que é feito com os dados mudar.
 */

export type ApplicationConsentKind = "browser_extension" | "email_sending" | "automation";

export const APPLICATION_CONSENTS: Record<ApplicationConsentKind, { version: string; label: string; terms: string }> = {
  browser_extension: {
    version: "2026-12",
    label: "Extensão do navegador",
    terms:
      "Autorizo conectar a extensão do Farol deste navegador a este perfil. Quando eu pedir para preencher uma candidatura, a extensão recebe do Farol os dados que o formulário pede (contato, currículo, carta e respostas) e os escreve na página. Ela envia ao Farol o endereço da página, o texto das perguntas e das opções e, quando a candidatura é enviada, as respostas que ficaram no formulário, o arquivo do currículo anexado e uma imagem da página de confirmação. Alguns sites já recebem o currículo e as respostas enquanto o formulário é preenchido, antes do Enviar. Ela não lê senhas, não guarda respostas sobre dados sensíveis (como raça, gênero, deficiência ou religião), não passa por CAPTCHA e só clica em Enviar nas candidaturas que eu aprovar, se eu ligar essa opção. Posso desconectar quando quiser.",
  },
  email_sending: {
    version: "2026-12",
    label: "Envio pelo seu Gmail",
    terms:
      "Autorizo o Farol a enviar candidaturas por e-mail pela minha conta do Gmail, por meio do script que eu mesmo instalo nela. Para cada e-mail que eu aprovar, o Farol passa ao script o destinatário, o assunto, o texto, o currículo e, se houver, a carta. O script só tem permissão para enviar: o Farol não recebe acesso à minha conta e não lê meus e-mails. Posso revogar quando quiser, o que cancela os e-mails que ainda não saíram.",
  },
  automation: {
    version: "2026-12",
    label: "Modo automático",
    terms:
      "Autorizo o Farol a preparar candidaturas sozinho para este perfil: escolher, entre as vagas encontradas e analisadas, as que atendem aos critérios que defini, criar a candidatura e pedir à IA que já autorizei o currículo e a carta. Cada candidatura preparada espera a minha aprovação. A única exceção são as vagas que pedem currículo por e-mail, se eu também ligar o envio sem confirmação, sempre dentro dos limites que escolhi. Posso desligar quando quiser.",
  },
};

export const APPLICATION_CONSENT_KINDS = Object.keys(APPLICATION_CONSENTS) as ApplicationConsentKind[];
export const isApplicationConsent = (kind: string): kind is ApplicationConsentKind => kind in APPLICATION_CONSENTS;

export async function hasApplicationConsent(userId: string, profileId: string, kind: ApplicationConsentKind): Promise<boolean> {
  const found = await prisma.consent.findFirst({
    where: { userId, profileId, kind, version: APPLICATION_CONSENTS[kind].version, revokedAt: null },
    select: { id: true },
  });
  return Boolean(found);
}

export async function grantApplicationConsent(userId: string, profileId: string, kind: ApplicationConsentKind, meta: RequestMeta): Promise<void> {
  if (await hasApplicationConsent(userId, profileId, kind)) return;
  const { version, terms } = APPLICATION_CONSENTS[kind];
  await prisma.consent.create({ data: { userId, profileId, kind, version, metadata: { terms } } });
  await audit({ action: `consent.${kind}.grant`, userId, profileId, metadata: { version }, ...meta });
}

/**
 * O envio sem confirmação vale agora? Só com o modo automático e a opção ligados, a autorização em dia e
 * pessoa adulta. É conferido ao entrar na fila e de novo na hora de sair.
 */
export async function unattendedAllowed(userId: string, profileId: string, now = new Date()): Promise<boolean> {
  const settings = await applicationSettings(profileId);
  if (!settings.autoEnabled || !settings.autoSendEmail) return false;
  const profile = await prisma.profile.findUnique({ where: { id: profileId }, select: { personal: { select: { birthDate: true } } } });
  const birthDate = profile?.personal?.birthDate;
  if (!birthDate || calculateAge(birthDate, todayParts(settings.timeZone, now)) < 18) return false;
  return hasApplicationConsent(userId, profileId, "automation");
}

export const UNATTENDED_OFF = "O envio sem confirmação foi desligado.";

/** Revoga e desfaz na hora o que dependia do consentimento. */
export async function revokeApplicationConsent(userId: string, profileId: string, kind: ApplicationConsentKind, meta: RequestMeta): Promise<void> {
  const owned = await prisma.profile.count({ where: { id: profileId, userId } });
  if (!owned) return;
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await lockSending(tx, profileId);
    await tx.consent.updateMany({ where: { userId, profileId, kind, revokedAt: null }, data: { revokedAt: now } });
    if (kind === "browser_extension") {
      await tx.extensionConnection.deleteMany({ where: { profileId } });
    } else if (kind === "email_sending") {
      await tx.emailSender.deleteMany({ where: { profileId } });
      await cancelQueued(tx, { profileId, method: "EMAIL" }, "A autorização de envio por e-mail foi revogada.");
      await tx.applicationSettings.updateMany({ where: { profileId }, data: { autoSendEmail: false } });
    } else {
      await cancelQueued(tx, { profileId, approvedBy: "RULE" }, UNATTENDED_OFF);
      await tx.applicationSettings.updateMany({ where: { profileId }, data: { autoEnabled: false, autoSendEmail: false } });
    }
  });
  await audit({ action: `consent.${kind}.revoke`, userId, profileId, ...meta });
}

export { minorWithoutGuardian };

export const GUARDIAN_MESSAGE =
  "Perfil de menor de idade sem a autorização do responsável registrada. Registre em Perfil › Dados pessoais para usar candidaturas automáticas, a extensão e o envio por e-mail.";
