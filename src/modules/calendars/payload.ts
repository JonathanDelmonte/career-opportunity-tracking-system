import { sha256Hex } from "@/lib/crypto";
import { utcParts } from "@/lib/dates";
import { zonedTimeToUtc } from "@/lib/timezone";
import { endOf, type IcsEntry } from "@/modules/events/ical/write";
import type { OAuthProvider } from "@/modules/oauth/catalog";

/** Um compromisso do Farol no formato de cada serviço. Só os campos que o Farol controla: o resto é da pessoa. */

export interface PayloadOptions {
  timeZone: string;
  reminders: boolean;
}

/** Quatro semanas: o máximo que o Google aceita. */
const LEAD_MAX = 40_320;
/** O Google aceita até cinco lembretes; o Outlook, um. */
const GOOGLE_REMINDERS_MAX = 5;

/** Antecedência dos lembretes, em minutos, do mais perto do compromisso para o mais longe. */
export function leadMinutes(e: IcsEntry, o: PayloadOptions): number[] {
  if (!o.reminders) return [];
  const start = e.allDay ? zonedTimeToUtc(utcParts(e.start), 0, o.timeZone) : e.start;
  const minutes = e.alarms.map((a) => Math.round((start.getTime() - a.at.getTime()) / 60_000)).filter((m) => m >= 0 && m <= LEAD_MAX);
  return [...new Set(minutes)].sort((a, b) => a - b);
}

/** No arquivo .ics, o endereço tem campo próprio; aqui, vai no fim do texto. */
const textOf = (e: IcsEntry) => [e.description, e.url && !e.description?.includes(e.url) ? e.url : null].filter(Boolean).join("\n");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const isoSeconds = (d: Date) => d.toISOString().slice(0, 19);
/** O Google mostra a descrição como HTML; os textos do Farol são simples. */
const noTags = (s: string) => s.replace(/</g, "‹").replace(/>/g, "›");

export function googleBody(e: IcsEntry, o: PayloadOptions): Record<string, unknown> {
  const when = (d: Date) => (e.allDay ? { date: isoDay(d) } : { dateTime: `${isoSeconds(d)}Z` });
  return {
    summary: e.title,
    description: noTags(textOf(e)),
    location: e.location ?? "",
    start: when(e.start),
    end: when(endOf(e)),
    // Lá, "cancelled" quer dizer apagado. O cancelamento já vai escrito no título e na descrição.
    status: e.status === "TENTATIVE" ? "tentative" : "confirmed",
    transparency: e.busy ? "opaque" : "transparent",
    reminders: {
      useDefault: false,
      overrides: leadMinutes(e, o)
        .slice(0, GOOGLE_REMINDERS_MAX)
        .map((minutes) => ({ method: "popup", minutes })),
    },
  };
}

export function outlookBody(e: IcsEntry, o: PayloadOptions): Record<string, unknown> {
  // Dia inteiro vai da meia-noite à meia-noite do fuso da pessoa; o resto, em UTC.
  const when = (d: Date) => (e.allDay ? { dateTime: `${isoDay(d)}T00:00:00`, timeZone: o.timeZone } : { dateTime: isoSeconds(d), timeZone: "UTC" });
  const [nearest] = leadMinutes(e, o);
  return {
    subject: e.title,
    body: { contentType: "text", content: textOf(e) },
    location: { displayName: e.location ?? "" },
    start: when(e.start),
    end: when(endOf(e)),
    isAllDay: e.allDay,
    showAs: e.busy ? "busy" : e.status === "TENTATIVE" ? "tentative" : "free",
    isReminderOn: nearest !== undefined,
    ...(nearest === undefined ? {} : { reminderMinutesBeforeStart: nearest }),
  };
}

export const payloadFor = (provider: OAuthProvider, e: IcsEntry, o: PayloadOptions) => (provider === "google" ? googleBody(e, o) : outlookBody(e, o));
export const hashOf = (body: Record<string, unknown>) => sha256Hex(JSON.stringify(body));
