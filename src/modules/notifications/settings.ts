import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import type { Prisma } from "@/generated/prisma/client";
import { CHANNELS, NOTICE_KINDS, OUTSIDE_KINDS, parseChoices, type Channel, type Choices } from "./catalog";
import { grantNoticeConsent, NOTICE_CONSENTS } from "./consent";
import { NoticeError } from "./errors";
import { DEFAULT_RULES, type NoticeRules } from "./plan";

/** Como cada conta recebe avisos fora do Farol: canais ligados, assuntos por canal, horários e discrição. */

export interface NoticeState {
  rules: NoticeRules;
  discreet: boolean;
  searchReport: boolean;
  emailProfileId: string | null;
  choices: Choices;
  /** Canais autorizados e funcionando agora. */
  available: Set<Channel>;
}

export async function noticeState(userId: string): Promise<NoticeState> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      noticeSettings: { include: { emailProfile: { select: { emailSender: { select: { status: true, url: true } } } } } },
      telegram: { select: { status: true, chatEnc: true } },
      _count: { select: { pushDevices: true } },
      consents: { where: { kind: { in: CHANNELS.map((c) => `notice_${c}`) }, revokedAt: null }, select: { kind: true, version: true } },
    },
  });
  const s = user.noticeSettings;
  const allowed = (c: Channel) => user.consents.some((x) => x.kind === `notice_${c}` && x.version === NOTICE_CONSENTS[c].version);
  const working: Record<Channel, boolean> = {
    push: user._count.pushDevices > 0,
    telegram: Boolean(user.telegram?.chatEnc) && user.telegram?.status === "ok",
    email: s?.emailProfile?.emailSender?.status === "ok" && Boolean(s.emailProfile.emailSender.url),
  };
  return {
    rules: s
      ? { emailMode: s.emailMode === "now" ? "now" : "digest", digestMinutes: s.digestMinutes, quietFrom: s.quietFrom, quietTo: s.quietTo, timeZone: s.timeZone }
      : DEFAULT_RULES,
    discreet: s?.discreet ?? false,
    searchReport: s?.searchReport ?? false,
    emailProfileId: s?.emailProfileId ?? null,
    choices: parseChoices(s?.choices),
    available: new Set(CHANNELS.filter((c) => allowed(c) && working[c])),
  };
}

export async function profileChoices(profileId: string): Promise<Choices | null> {
  const row = await prisma.profileNotices.findUnique({ where: { profileId }, select: { choices: true } });
  return row ? parseChoices(row.choices) : null;
}

export interface NoticeSettingsInput extends NoticeRules {
  discreet: boolean;
  searchReport: boolean;
}

export async function saveNoticeSettings(userId: string, input: NoticeSettingsInput, meta: RequestMeta, now = new Date()): Promise<void> {
  const before = await prisma.noticeSettings.findUnique({ where: { userId }, select: { searchReport: true } });
  // Ao ligar o resumo diário, o primeiro sai no próximo horário, e não na hora.
  const data = { ...input, ...(input.searchReport && !before?.searchReport ? { lastReportAt: now } : {}) };
  await prisma.noticeSettings.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  await audit({ action: "notice.settings.update", userId, ...meta });
}

/** Guarda por onde sai cada assunto, da conta ou de um perfil. No perfil, só o que ele pode mudar. */
export async function saveChoices(userId: string, profileId: string | null, choices: Choices, meta: RequestMeta): Promise<void> {
  const kept = Object.fromEntries(
    OUTSIDE_KINDS.filter((k) => choices[k] && !(profileId && "account" in NOTICE_KINDS[k])).map((k) => [k, choices[k]!]),
  ) as Prisma.InputJsonObject;
  if (profileId) await prisma.profileNotices.upsert({ where: { profileId }, create: { profileId, choices: kept }, update: { choices: kept } });
  else await prisma.noticeSettings.upsert({ where: { userId }, create: { userId, choices: kept }, update: { choices: kept } });
  await audit({ action: "notice.settings.update", userId, profileId, metadata: { choices: true }, ...meta });
}

/** O perfil volta a seguir a escolha da conta. */
export async function clearProfileChoices(userId: string, profileId: string, meta: RequestMeta): Promise<void> {
  await prisma.profileNotices.deleteMany({ where: { profileId } });
  await audit({ action: "notice.settings.update", userId, profileId, metadata: { choices: false }, ...meta });
}

/** Liga os avisos por e-mail pelo Gmail de um dos perfis da conta. */
export async function connectEmailNotices(userId: string, profileId: string, opts: { consent: boolean }, meta: RequestMeta): Promise<void> {
  const profile = await prisma.profile.findFirst({ where: { id: profileId, userId }, select: { emailSender: { select: { status: true, url: true } } } });
  if (profile?.emailSender?.status !== "ok" || !profile.emailSender.url) throw new NoticeError("O envio pelo Gmail deste perfil ainda não está funcionando. Conecte primeiro em Envio pelo Gmail.");
  await grantNoticeConsent(userId, "email", opts.consent, meta);
  await prisma.noticeSettings.upsert({ where: { userId }, create: { userId, emailProfileId: profileId }, update: { emailProfileId: profileId } });
  await audit({ action: "notice.email.connect", userId, profileId, ...meta });
}
