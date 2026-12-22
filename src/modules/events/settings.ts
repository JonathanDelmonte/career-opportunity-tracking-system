import "server-only";
import { findBrazilState } from "@/lib/brazil";
import { isCountryCode } from "@/lib/countries";
import { prisma } from "@/lib/db";
import { DEFAULT_TIME_ZONE } from "@/lib/dates";
import { isTimeZone } from "@/lib/timezone";
import type { Prisma } from "@/generated/prisma/client";
import { cityLabel, findCity } from "./places";
import { DEFAULT_PREFS, type CalendarPrefs } from "./reminder-plan";

export type { CalendarPrefs };

type Db = Prisma.TransactionClient | typeof prisma;

/** Fuso em que a pessoa lê os horários. */
export async function profileTimeZone(profileId: string, db: Db = prisma): Promise<string> {
  const row = await db.applicationSettings.findUnique({ where: { profileId }, select: { timeZone: true } });
  return row && isTimeZone(row.timeZone) ? row.timeZone : DEFAULT_TIME_ZONE;
}

export async function calendarPrefs(profileId: string, db: Db = prisma): Promise<CalendarPrefs> {
  const [row, timeZone] = await Promise.all([db.calendarSettings.findUnique({ where: { profileId } }), profileTimeZone(profileId, db)]);
  const { leadDays, deadlineLeadDays, remindAtMinutes, notifyChanges } = row ?? DEFAULT_PREFS;
  return { leadDays, deadlineLeadDays, remindAtMinutes, notifyChanges, timeZone };
}

export async function saveCalendarPrefs(profileId: string, input: CalendarPrefs, db: Db = prisma): Promise<void> {
  const { timeZone, ...data } = input;
  await db.calendarSettings.upsert({ where: { profileId }, create: { profileId, ...data }, update: data });
  await db.applicationSettings.upsert({ where: { profileId }, create: { profileId, timeZone }, update: { timeZone } });
}

/** Onde a pessoa mora: o filtro com que a página abre e o que "na minha cidade" quer dizer. */
export async function profileHome(profileId: string): Promise<{ country: string | null; city: string | null }> {
  const p = await prisma.personalInformation.findUnique({ where: { profileId }, select: { countryOfResidence: true, state: true, city: true } });
  const country = p?.countryOfResidence && isCountryCode(p.countryOfResidence) ? p.countryOfResidence : null;
  if (!p?.city) return { country, city: null };
  const known = findCity(p.city, { country, region: findBrazilState(p.state ?? "")?.code ?? null });
  return { country, city: known ? cityLabel(known) : p.city };
}
