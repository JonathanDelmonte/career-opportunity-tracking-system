import { meetupGroup } from "./connectors/ics";
import { lumaCity } from "./places";

/** Reconhece o que a pessoa colou como agenda: cidade do Luma, grupo do Meetup ou endereço de calendário. */

export type AgendaRef = { kind: "luma"; slug: string } | { kind: "meetup"; group: string } | { kind: "ics"; url: string };

const GOOGLE_HOST = /(^|\.)calendar\.google\.com$|^(www\.)?google\.com$/;

/** Página pública de um Google Agenda → o endereço .ics dela. */
function googleCalendar(url: URL): string | null {
  if (!GOOGLE_HOST.test(url.hostname) || !url.pathname.startsWith("/calendar")) return null;
  if (/\/ical\/.+\.ics$/.test(url.pathname)) return url.toString();
  const id = url.searchParams.get("src") ?? fromCid(url.searchParams.get("cid"));
  return id && /^[^\s/]+@[^\s/]+$/.test(id) ? `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics` : null;
}

/** O parâmetro `cid` dos links de compartilhamento é o id da agenda em base64. */
function fromCid(cid: string | null): string | null {
  if (!cid) return null;
  if (cid.includes("@")) return cid;
  const text = Buffer.from(cid, "base64").toString("utf8");
  return /^[\w.+#%-]+@[\w.-]+$/.test(text) ? text : null;
}

export function recognizeAgenda(input: string): AgendaRef | { error: string } {
  const text = input.trim();
  if (!text) return { error: "Cole o endereço da agenda." };
  if (text.length > 2000) return { error: "Endereço longo demais." };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text.replace(/^webcals?:\/\//i, "https://") : `https://${text}`);
  } catch {
    return { error: "Isso não parece um endereço. Copie o link da página do grupo ou do calendário." };
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return { error: "Isso não parece um endereço. Copie o link da página do grupo ou do calendário." };
  const host = url.hostname.replace(/^www\./, "").toLowerCase();

  if (host === "meetup.com") {
    const group = meetupGroup(url.toString());
    return group ? { kind: "meetup", group } : { error: "Abra a página do grupo no Meetup e copie o endereço dela, como meetup.com/nome-do-grupo." };
  }
  if (host === "luma.com" || host === "lu.ma") {
    const slug = url.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
    return lumaCity(slug) ? { kind: "luma", slug } : { error: "Só as agendas de cidade do Luma podem ser acompanhadas pelo link da página. Para o calendário de uma comunidade, cole o endereço de assinatura (iCal) que a página dela oferece." };
  }
  const google = googleCalendar(url);
  if (google) return { kind: "ics", url: google };
  if (GOOGLE_HOST.test(url.hostname)) return { error: "Este link do Google Agenda não diz qual é a agenda. Em Configurações da agenda › Integrar agenda, copie o “Endereço público no formato iCal”." };
  url.hash = "";
  return { kind: "ics", url: url.toString() };
}
