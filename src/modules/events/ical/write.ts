/**
 * Escrita de calendários iCalendar (RFC 5545), para baixar, assinar e importar em outros aplicativos.
 * Os horários saem em UTC: cada aplicativo mostra no fuso da pessoa, sem depender de definições de fuso.
 */

export interface IcsEntry {
  /** Identificação estável: importar de novo atualiza o compromisso em vez de repetir. */
  uid: string;
  title: string;
  /** Dia inteiro: datas (meia-noite UTC), com `end` no último dia. */
  start: Date;
  end: Date | null;
  allDay: boolean;
  status: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
  /** Aparece como "ocupado" na agenda. */
  busy: boolean;
  location: string | null;
  latitude?: number | null;
  longitude?: number | null;
  url: string | null;
  description: string | null;
  categories?: string[];
  updatedAt: Date;
  alarms: { at: Date; text: string }[];
}

const pad = (n: number) => String(n).padStart(2, "0");
export const icsDay = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
export const icsInstant = (d: Date) => `${icsDay(d)}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
export const nextDay = (d: Date) => new Date(d.getTime() + 86_400_000);

/** Barra, ponto e vírgula, vírgula e quebra de linha têm significado no formato. Outros controles são proibidos. */
const text = (value: string) =>
  value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");

const LINE_MAX = 75;
const encoder = new TextEncoder();

/** Uma linha tem até 75 bytes; a continuação começa com um espaço. Nenhum caractere é partido ao meio. */
export function foldLine(line: string): string {
  let out = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > LINE_MAX) {
      out += "\r\n ";
      size = 1;
    }
    out += char;
    size += bytes;
  }
  return out;
}

function entryLines(e: IcsEntry, now: Date): string[] {
  const date = (name: string, d: Date) => (e.allDay ? `${name};VALUE=DATE:${icsDay(d)}` : `${name}:${icsInstant(d)}`);
  // No formato, o fim de um dia inteiro é o dia seguinte ao último.
  const end = e.allDay ? nextDay(e.end ?? e.start) : e.end;
  const lines = [
    "BEGIN:VEVENT",
    `UID:${e.uid}`,
    `DTSTAMP:${icsInstant(now)}`,
    `LAST-MODIFIED:${icsInstant(e.updatedAt)}`,
    // Cresce a cada mudança: é por ela que o aplicativo sabe qual das versões é a mais nova.
    `SEQUENCE:${Math.floor(e.updatedAt.getTime() / 60_000)}`,
    date("DTSTART", e.start),
    ...(end ? [date("DTEND", end)] : []),
    `SUMMARY:${text(e.title)}`,
    `STATUS:${e.status}`,
    `TRANSP:${e.busy ? "OPAQUE" : "TRANSPARENT"}`,
  ];
  if (e.location) lines.push(`LOCATION:${text(e.location)}`);
  if (typeof e.latitude === "number" && typeof e.longitude === "number") lines.push(`GEO:${e.latitude};${e.longitude}`);
  if (e.url) lines.push(`URL:${e.url.replace(/\s/g, "%20")}`);
  if (e.description) lines.push(`DESCRIPTION:${text(e.description)}`);
  if (e.categories?.length) lines.push(`CATEGORIES:${e.categories.map(text).join(",")}`);
  for (const alarm of e.alarms) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `TRIGGER;VALUE=DATE-TIME:${icsInstant(alarm.at)}`, `DESCRIPTION:${text(alarm.text)}`, "END:VALARM");
  lines.push("END:VEVENT");
  return lines;
}

export interface CalendarFile {
  name: string;
  timeZone: string;
  entries: IcsEntry[];
  now: Date;
  /** Sugestão, em horas, de quando o aplicativo deve ler de novo. Só faz sentido numa assinatura. */
  refreshHours?: number;
}

export function writeCalendar({ name, timeZone, entries, now, refreshHours }: CalendarFile): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Farol//Calendario de eventos//PT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `NAME:${text(name)}`,
    `X-WR-CALNAME:${text(name)}`,
    `X-WR-TIMEZONE:${timeZone}`,
    ...(refreshHours ? [`REFRESH-INTERVAL;VALUE=DURATION:PT${refreshHours}H`, `X-PUBLISHED-TTL:PT${refreshHours}H`] : []),
    ...entries.flatMap((e) => entryLines(e, now)),
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

// ───────────────────────────── Links "Adicionar à agenda" ─────────────────────────────

/** Os links prontos e as APIs de calendário exigem um fim; sem ele, vale uma hora (e a descrição avisa). */
export const endOf = (e: IcsEntry) => (e.allDay ? nextDay(e.end ?? e.start) : (e.end ?? new Date(e.start.getTime() + 3_600_000)));
const DETAILS_MAX = 900;

/** Abre a criação de um compromisso já preenchido no Google Agenda. */
export function googleCalendarLink(e: IcsEntry): string {
  const show = e.allDay ? icsDay : icsInstant;
  const params = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${show(e.start)}/${show(endOf(e))}` });
  if (e.description) params.set("details", e.description.slice(0, DETAILS_MAX));
  if (e.location) params.set("location", e.location);
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** O mesmo no Outlook da web. */
export function outlookCalendarLink(e: IcsEntry): string {
  const show = (d: Date) => (e.allDay ? d.toISOString().slice(0, 10) : d.toISOString().replace(/\.\d{3}Z$/, "Z"));
  const params = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: e.title, startdt: show(e.start), enddt: show(endOf(e)) });
  if (e.allDay) params.set("allday", "true");
  if (e.description) params.set("body", e.description.slice(0, DETAILS_MAX));
  if (e.location) params.set("location", e.location);
  // O Outlook não trata "+" como espaço.
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString().replace(/\+/g, "%20")}`;
}
