import { describe, expect, it } from "vitest";
import { googleBody, hashOf, leadMinutes, outlookBody } from "@/modules/calendars/payload";
import { isReturnCode } from "@/modules/calendars/return-codes";
import { sourceOfUid } from "@/modules/events/ical/entries";
import type { IcsEntry } from "@/modules/events/ical/write";
import { appProblem } from "@/modules/oauth/apps";
import { endpoints } from "@/modules/oauth/endpoints";
import { retryAfterMs } from "@/modules/oauth/tokens";
import { GOOGLE_APP, MICROSOFT_APP } from "../fake-calendars";

const BR = { timeZone: "America/Sao_Paulo", reminders: true };
const at = (iso: string) => new Date(iso);

/** Palestra das 19h às 21h em Brasília, com avisos um dia antes, às 9h, e uma hora antes. */
const talk = (over: Partial<IcsEntry> = {}): IcsEntry => ({
  uid: "abc@farol",
  title: "Encontro de Python",
  start: at("2027-01-20T22:00:00Z"),
  end: at("2027-01-21T00:00:00Z"),
  allDay: false,
  status: "CONFIRMED",
  busy: false,
  location: "Auditório, São Paulo",
  url: "https://exemplo.org/encontro",
  description: "Página oficial: https://exemplo.org/encontro",
  updatedAt: at("2026-12-20T12:00:00Z"),
  alarms: [
    { at: at("2027-01-19T12:00:00Z"), text: "um dia antes" },
    { at: at("2027-01-20T21:00:00Z"), text: "uma hora antes" },
  ],
  ...over,
});
const fair = (over: Partial<IcsEntry> = {}) => talk({ allDay: true, start: at("2027-03-10T00:00:00Z"), end: at("2027-03-12T00:00:00Z"), alarms: [], ...over });

describe("compromisso no Google Agenda", () => {
  it("leva título, lugar, horários em UTC e os lembretes em minutos", () => {
    expect(googleBody(talk(), BR)).toEqual({
      summary: "Encontro de Python",
      description: "Página oficial: https://exemplo.org/encontro",
      location: "Auditório, São Paulo",
      start: { dateTime: "2027-01-20T22:00:00Z" },
      end: { dateTime: "2027-01-21T00:00:00Z" },
      status: "confirmed",
      transparency: "transparent",
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 60 }, { method: "popup", minutes: 34 * 60 }] },
    });
  });

  it("dia inteiro vai como datas, com o fim no dia seguinte ao último", () => {
    expect(googleBody(fair(), BR)).toMatchObject({ start: { date: "2027-03-10" }, end: { date: "2027-03-13" } });
    expect(googleBody(fair({ end: null }), BR)).toMatchObject({ start: { date: "2027-03-10" }, end: { date: "2027-03-11" } });
  });

  it("sem horário de término, reserva uma hora", () => {
    expect(googleBody(talk({ end: null }), BR)).toMatchObject({ end: { dateTime: "2027-01-20T23:00:00Z" } });
  });

  it("evento cancelado continua lá, sem ocupar a agenda: “cancelled” apagaria o compromisso", () => {
    expect(googleBody(talk({ status: "CANCELLED", title: "Cancelado: Encontro de Python" }), BR)).toMatchObject({ summary: "Cancelado: Encontro de Python", status: "confirmed", transparency: "transparent" });
    expect(googleBody(talk({ status: "TENTATIVE", busy: true }), BR)).toMatchObject({ status: "tentative", transparency: "opaque" });
  });

  it("no máximo cinco lembretes, os mais perto do evento, e nenhum além de quatro semanas", () => {
    const alarms = [40, 27, 14, 7, 3, 2, 1].map((days) => ({ at: new Date(at("2027-01-20T22:00:00Z").getTime() - days * 86_400_000), text: "" }));
    const { reminders } = googleBody(talk({ alarms }), BR) as { reminders: { overrides: { minutes: number }[] } };
    expect(reminders.overrides.map((o) => o.minutes / 1440)).toEqual([1, 2, 3, 7, 14]);
    expect(leadMinutes(talk({ alarms }), BR).map((m) => m / 1440)).not.toContain(40);
    expect(googleBody(talk({ alarms }), { ...BR, reminders: false })).toMatchObject({ reminders: { useDefault: false, overrides: [] } });
  });

  it("o texto não vira HTML, e o endereço que só está no campo próprio vai no fim", () => {
    expect(googleBody(talk({ description: "Vagas <b>limitadas</b>" }), BR).description).toBe("Vagas ‹b›limitadas‹/b›\nhttps://exemplo.org/encontro");
    expect(googleBody(talk({ description: null, url: null }), BR).description).toBe("");
  });
});

describe("compromisso no Outlook", () => {
  it("leva texto simples, situação livre ou ocupado e só o lembrete mais perto", () => {
    expect(outlookBody(talk({ busy: true }), BR)).toEqual({
      subject: "Encontro de Python",
      body: { contentType: "text", content: "Página oficial: https://exemplo.org/encontro" },
      location: { displayName: "Auditório, São Paulo" },
      start: { dateTime: "2027-01-20T22:00:00", timeZone: "UTC" },
      end: { dateTime: "2027-01-21T00:00:00", timeZone: "UTC" },
      isAllDay: false,
      showAs: "busy",
      isReminderOn: true,
      reminderMinutesBeforeStart: 60,
    });
    expect(outlookBody(talk({ alarms: [], location: null, status: "TENTATIVE" }), BR)).toMatchObject({ isReminderOn: false, location: { displayName: "" }, showAs: "tentative" });
  });

  it("dia inteiro vai da meia-noite à meia-noite do fuso da pessoa", () => {
    expect(outlookBody(fair(), BR)).toMatchObject({
      isAllDay: true,
      showAs: "free",
      start: { dateTime: "2027-03-10T00:00:00", timeZone: "America/Sao_Paulo" },
      end: { dateTime: "2027-03-13T00:00:00", timeZone: "America/Sao_Paulo" },
    });
  });
});

describe("lembretes de dia inteiro", () => {
  it("contam da meia-noite do fuso da pessoa; os do próprio dia ficam só no Farol", () => {
    // 9h da véspera e 9h do próprio dia, em Brasília.
    const alarms = [{ at: at("2027-03-09T12:00:00Z"), text: "" }, { at: at("2027-03-10T12:00:00Z"), text: "" }];
    expect(leadMinutes(fair({ alarms }), BR)).toEqual([15 * 60]);
  });
});

describe("impressão do conteúdo", () => {
  it("só muda quando o compromisso muda", () => {
    const hash = (e: IcsEntry) => hashOf(googleBody(e, BR));
    expect(hash(talk())).toBe(hash(talk({ updatedAt: at("2026-12-21T00:00:00Z") })));
    expect(hash(talk())).not.toBe(hash(talk({ location: "Online" })));
  });

  it("o identificador diz de onde o compromisso veio", () => {
    expect(sourceOfUid("abc@farol")).toEqual({ kind: "event", id: "abc" });
    expect(sourceOfUid("inscricao-abc@farol")).toEqual({ kind: "event", id: "abc" });
    expect(sourceOfUid("candidatura-xyz@farol")).toEqual({ kind: "appointment", id: "xyz" });
  });
});

describe("cadastro do aplicativo de login", () => {
  it("aceita o formato de cada serviço", () => {
    expect(appProblem("google", GOOGLE_APP.clientId, GOOGLE_APP.clientSecret)).toBeNull();
    expect(appProblem("microsoft", MICROSOFT_APP.clientId, MICROSOFT_APP.clientSecret)).toBeNull();
  });

  it("explica as trocas mais comuns", () => {
    expect(appProblem("google", GOOGLE_APP.clientSecret, GOOGLE_APP.clientId)).toMatchObject({ field: "clientId" });
    expect(appProblem("google", GOOGLE_APP.clientId, GOOGLE_APP.clientId)).toEqual({ field: "clientSecret", message: "Este é o ID do cliente. Aqui vai a chave secreta." });
    expect(appProblem("microsoft", MICROSOFT_APP.clientId, "99999999-2222-4333-8444-555555555555")?.message).toContain("campo “Valor”");
    expect(appProblem("microsoft", "meu-app", MICROSOFT_APP.clientSecret)).toMatchObject({ field: "clientId" });
    expect(appProblem("google", GOOGLE_APP.clientId, "com espaço no meio")).toMatchObject({ field: "clientSecret" });
  });
});

describe("contas externas", () => {
  it("usa os endereços oficiais", () => {
    expect(endpoints("google")).toEqual({ authorize: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", revoke: "https://oauth2.googleapis.com/revoke", api: "https://www.googleapis.com" });
    expect(endpoints("microsoft")).toEqual({ authorize: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token", revoke: null, api: "https://graph.microsoft.com" });
  });

  it("entende o tempo de espera em segundos ou como data", () => {
    const res = (value?: string) => new Response(null, value ? { headers: { "retry-after": value } } : {});
    const now = Date.parse("2026-12-22T15:00:00Z");
    expect(retryAfterMs(res("120"), now)).toBe(120_000);
    expect(retryAfterMs(res("Tue, 22 Dec 2026 15:01:00 GMT"), now)).toBe(60_000);
    expect(retryAfterMs(res("Tue, 22 Dec 2026 14:00:00 GMT"), now)).toBeNull();
    expect(retryAfterMs(res(), now)).toBeNull();
  });

  it("a volta do login só aceita os resultados conhecidos", () => {
    expect(isReturnCode("conectada")).toBe(true);
    expect(isReturnCode("<script>")).toBe(false);
    expect(isReturnCode(undefined)).toBe(false);
  });
});
