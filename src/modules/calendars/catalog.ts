import type { OAuthProvider } from "@/modules/oauth/catalog";

/** Calendários em que o Farol grava. Sem acesso ao banco: a tela também usa. */

export const CALENDARS: Record<OAuthProvider, { label: string; at: string; The: string; open: string; consent: "calendar_google" | "calendar_microsoft" }> = {
  google: { label: "Google Agenda", at: "no Google Agenda", The: "O Google Agenda", open: "https://calendar.google.com/calendar/r", consent: "calendar_google" },
  microsoft: { label: "Outlook", at: "no Outlook", The: "O Outlook", open: "https://outlook.live.com/calendar/", consent: "calendar_microsoft" },
};

export const calendarPage = (provider: OAuthProvider) => `/configuracoes/integracoes/agenda/${provider}`;
