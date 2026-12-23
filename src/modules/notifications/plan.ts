import { addDays, zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import { channelsFor, noticeInfo, type Channel, type Choices, type NoticeKind, type OutsideKind } from "./catalog";

/** Quando e por onde cada aviso sai. Só contas: quem lê o banco e manda é o deliver.ts. */

export interface NoticeRules {
  emailMode: "digest" | "now";
  digestMinutes: number;
  quietFrom: number | null;
  quietTo: number | null;
  timeZone: string;
}

export const DEFAULT_RULES: NoticeRules = { emailMode: "digest", digestMinutes: 480, quietFrom: null, quietTo: null, timeZone: "America/Sao_Paulo" };

export interface PlannedDelivery {
  channel: Channel;
  digest: boolean;
  notBefore: Date;
}

/** Próxima vez que o relógio do fuso marca aquele horário, sempre depois de agora. */
export function nextAt(minutes: number, timeZone: string, now: Date): Date {
  const today = zonedParts(now, timeZone);
  const first = zonedTimeToUtc(today, minutes, timeZone);
  return first > now ? first : zonedTimeToUtc(addDays(today, 1), minutes, timeZone);
}

/** Está no horário de silêncio? O período pode atravessar a meia-noite (22h às 7h). */
export function isQuiet(rules: Pick<NoticeRules, "quietFrom" | "quietTo" | "timeZone">, now: Date): boolean {
  const { quietFrom: from, quietTo: to } = rules;
  if (from === null || to === null || from === to) return false;
  const { hour, minute } = zonedParts(now, rules.timeZone);
  const at = hour * 60 + minute;
  return from < to ? at >= from && at < to : at >= from || at < to;
}

export function planDeliveries(input: {
  kind: NoticeKind;
  account: Choices;
  profile?: Choices | null;
  /** Canais que a pessoa ligou e que estão funcionando. */
  available: ReadonlySet<Channel>;
  rules: NoticeRules;
  now: Date;
}): PlannedDelivery[] {
  const info = noticeInfo(input.kind);
  if (!info) return [];
  const { rules, now } = input;
  return channelsFor(input.kind as OutsideKind, input.account, input.profile)
    .filter((c) => input.available.has(c))
    .map((channel) => {
      const digest = channel === "email" && rules.emailMode === "digest" && !info.urgent;
      if (digest) return { channel, digest, notBefore: info.daily ? now : nextAt(rules.digestMinutes, rules.timeZone, now) };
      // O e-mail não toca o celular de ninguém: o silêncio vale para os outros canais.
      const held = channel !== "email" && !info.urgent && isQuiet(rules, now);
      return { channel, digest, notBefore: held ? nextAt(rules.quietTo!, rules.timeZone, now) : now };
    });
}
