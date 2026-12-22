import { describe, expect, it } from "vitest";
import { appointmentEntry, deadlineEntry, eventEntry, type ExportableEvent, type SavedInfo } from "@/modules/events/ical/entries";
import { parseCalendar } from "@/modules/events/ical/parse";
import { foldLine, googleCalendarLink, outlookCalendarLink, writeCalendar, type IcsEntry } from "@/modules/events/ical/write";

/** Leitura e escrita de calendários iCalendar (RFC 5545). */
const NOW = new Date("2026-12-22T15:00:00Z");
const WINDOW = { from: NOW, until: new Date("2027-12-31T00:00:00Z") };
const calendar = (body: string, header = "") => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Teste//PT", header, body, "END:VCALENDAR"].filter(Boolean).join("\n").replace(/\n/g, "\r\n");
const event = (lines: string) => `BEGIN:VEVENT\n${lines}\nEND:VEVENT`;
const read = (body: string, header = "") => parseCalendar(calendar(body, header), WINDOW);

describe("leitura de calendários", () => {
  it("horário em UTC, com fuso nomeado, com o nome do Outlook e sem fuso", () => {
    const at = (line: string, header = "") => read(event(`UID:1\nSUMMARY:X\n${line}`), header).events[0]!;
    expect(at("DTSTART:20270109T123000Z")).toMatchObject({ start: { at: new Date("2027-01-09T12:30:00Z") }, timeZone: null });
    expect(at("DTSTART;TZID=America/Sao_Paulo:20270109T093000")).toMatchObject({ start: { at: new Date("2027-01-09T12:30:00Z") }, timeZone: "America/Sao_Paulo" });
    expect(at('DTSTART;TZID="E. South America Standard Time":20270109T093000')).toMatchObject({ start: { at: new Date("2027-01-09T12:30:00Z") }, timeZone: "America/Sao_Paulo" });
    expect(at("DTSTART;TZID=/mozilla.org/20050126_1/Europe/Rome:20270709T093000")).toMatchObject({ start: { at: new Date("2027-07-09T07:30:00Z") }, timeZone: "Europe/Rome" });
    // Sem fuso em lugar nenhum, o horário continua local; com o da agenda, vira um instante.
    expect(at("DTSTART:20270109T093000")).toMatchObject({ start: { local: "2027-01-09T09:30" }, timeZone: null });
    expect(at("DTSTART:20270109T093000", "X-WR-TIMEZONE:Europe/Lisbon")).toMatchObject({ start: { at: new Date("2027-01-09T09:30:00Z") }, timeZone: "Europe/Lisbon" });
  });

  it("fuso definido só no próprio arquivo", () => {
    const zone = "BEGIN:VTIMEZONE\nTZID:Minha Zona\nBEGIN:STANDARD\nDTSTART:19700101T000000\nTZOFFSETFROM:-0400\nTZOFFSETTO:-0400\nEND:STANDARD\nEND:VTIMEZONE";
    expect(read(`${zone}\n${event("UID:1\nSUMMARY:X\nDTSTART;TZID=Minha Zona:20270109T093000")}`).events[0]!.start).toEqual({ at: new Date("2027-01-09T13:30:00Z") });
  });

  it("dia inteiro: o fim do arquivo é o dia seguinte ao último", () => {
    const days = (lines: string) => read(event(`UID:1\nSUMMARY:X\n${lines}`)).events[0]!;
    expect(days("DTSTART;VALUE=DATE:20270316\nDTEND;VALUE=DATE:20270319")).toMatchObject({ start: { date: "2027-03-16" }, end: { date: "2027-03-18" } });
    expect(days("DTSTART;VALUE=DATE:20270316\nDTEND;VALUE=DATE:20270317").end).toBeNull();
    expect(days("DTSTART;VALUE=DATE:20270316").end).toBeNull();
  });

  it("deixa de fora o que já acabou e o que está além da janela", () => {
    const list = read([event("UID:1\nSUMMARY:Ontem\nDTSTART:20261221T120000Z"), event("UID:2\nSUMMARY:Agora\nDTSTART:20261222T140000Z\nDTEND:20261222T160000Z"), event("UID:3\nSUMMARY:Longe\nDTSTART:20280101T120000Z")].join("\n"));
    expect(list.events.map((e) => e.summary)).toEqual(["Agora"]);
  });

  it("repetições: limite por evento, com o aviso de que faltam ocorrências", () => {
    const daily = parseCalendar(calendar(event("UID:1\nSUMMARY:Diário\nDTSTART:20200101T120000Z\nDTEND:20200101T130000Z\nRRULE:FREQ=DAILY")), { ...WINDOW, maxOccurrences: 5 });
    expect(daily.events).toHaveLength(5);
    expect(daily.truncated).toBe(1);
    expect(daily.events[0]!.start).toEqual({ at: new Date("2026-12-23T12:00:00Z") });
    expect(new Set(daily.events.map((e) => e.recurrenceId)).size).toBe(5);
    const many = parseCalendar(calendar([1, 2, 3].map((i) => event(`UID:${i}\nSUMMARY:E${i}\nDTSTART:2027010${i}T120000Z`)).join("\n")), { ...WINDOW, maxEvents: 2 });
    expect([many.events.length, many.truncated]).toEqual([2, 1]);
  });

  it("um evento malformado não impede a leitura dos outros", () => {
    const list = read([event("UID:1\nSUMMARY:Sem data"), event("UID:2\nSUMMARY:Bom\nDTSTART:20270109T120000Z\nLOCATION:Rua A\\, 10\nGEO:-23.5;-46.6\nSTATUS:TENTATIVE\nCATEGORIES:IA,Dados")].join("\n"));
    expect(list.events).toHaveLength(1);
    expect(list.events[0]).toMatchObject({ summary: "Bom", location: "Rua A, 10", latitude: -23.5, longitude: -46.6, status: "TENTATIVE", categories: ["IA", "Dados"] });
  });

  it("o que não é um calendário vira uma mensagem clara", () => {
    expect(() => parseCalendar("<!doctype html><title>Entrar</title>", WINDOW)).toThrow(/não devolveu um calendário/);
    expect(() => parseCalendar("BEGIN:VCALENDAR\nisto não é uma linha do formato\nEND:VCALENDAR", WINDOW)).toThrow(/não consegui ler/);
  });
});

const entry = (over: Partial<IcsEntry> = {}): IcsEntry => ({
  uid: "1@farol",
  title: "Encontro de IA, dados; e café",
  start: new Date("2027-01-09T12:30:00Z"),
  end: new Date("2027-01-09T17:30:00Z"),
  allDay: false,
  status: "CONFIRMED",
  busy: true,
  location: "Auditório, Rua A, 10",
  url: "https://exemplo.org/e",
  description: "Linha 1\nLinha 2 \\ barra",
  updatedAt: new Date("2026-12-20T10:00:00Z"),
  alarms: [{ at: new Date("2027-01-08T12:00:00Z"), text: "Encontro (um dia antes)" }],
  ...over,
});
const file = (entries: IcsEntry[]) => writeCalendar({ name: "Farol, eventos", timeZone: "America/Sao_Paulo", entries, now: NOW, refreshHours: 6 });

describe("escrita de calendários", () => {
  it("o que o Farol escreve, ele lê de volta igual", () => {
    const back = parseCalendar(file([entry(), entry({ uid: "2@farol", title: "Congresso", start: new Date("2027-03-16T00:00:00Z"), end: new Date("2027-03-18T00:00:00Z"), allDay: true, alarms: [] })]), WINDOW);
    expect(back).toMatchObject({ name: "Farol, eventos", timeZone: "America/Sao_Paulo" });
    expect(back.events[0]).toMatchObject({ uid: "1@farol", summary: "Encontro de IA, dados; e café", description: "Linha 1\nLinha 2 \\ barra", location: "Auditório, Rua A, 10", url: "https://exemplo.org/e", start: { at: new Date("2027-01-09T12:30:00Z") }, end: { at: new Date("2027-01-09T17:30:00Z") } });
    expect(back.events[1]).toMatchObject({ start: { date: "2027-03-16" }, end: { date: "2027-03-18" } });
  });

  it("linhas de até 75 bytes, sem partir letras acentuadas nem emojis", () => {
    const line = `SUMMARY:${"ação 🎉 ".repeat(30)}`;
    const folded = foldLine(line);
    for (const part of folded.split("\r\n")) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
    expect(folded).not.toContain("\ufffd");
  });

  it("quebras de linha em um campo não criam campos novos", () => {
    const text = file([entry({ title: "Título\r\nATTENDEE:mailto:x@exemplo.org", url: "https://exemplo.org/a\r\nX-MAU:1" })]);
    expect(text).not.toMatch(/^(ATTENDEE|X-MAU)/m);
    expect(text).toContain("SUMMARY:Título\\nATTENDEE:mailto:x@exemplo.org");
  });

  it("lembretes, ocupação e número da versão", () => {
    const text = file([entry()]);
    expect(text).toContain("TRIGGER;VALUE=DATE-TIME:20270108T120000Z");
    expect(text).toContain("TRANSP:OPAQUE");
    const sequence = (e: IcsEntry) => Number(/SEQUENCE:(\d+)/.exec(file([e]))![1]);
    expect(sequence(entry({ updatedAt: new Date("2026-12-21T10:00:00Z") }))).toBeGreaterThan(sequence(entry()));
    expect(text).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT6H");
  });

  it("links para criar o compromisso no Google e no Outlook", () => {
    const google = new URL(googleCalendarLink(entry()));
    expect(google.origin + google.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(Object.fromEntries(google.searchParams)).toMatchObject({ action: "TEMPLATE", text: "Encontro de IA, dados; e café", dates: "20270109T123000Z/20270109T173000Z", location: "Auditório, Rua A, 10" });
    const outlook = outlookCalendarLink(entry());
    expect(outlook).not.toContain("+");
    expect(Object.fromEntries(new URL(outlook).searchParams)).toMatchObject({ subject: "Encontro de IA, dados; e café", startdt: "2027-01-09T12:30:00Z", enddt: "2027-01-09T17:30:00Z" });
    // Sem fim informado, vale uma hora; dia inteiro usa datas, com o fim no dia seguinte.
    expect(new URL(googleCalendarLink(entry({ end: null }))).searchParams.get("dates")).toBe("20270109T123000Z/20270109T133000Z");
    expect(new URL(googleCalendarLink(entry({ start: new Date("2027-03-16T00:00:00Z"), end: null, allDay: true }))).searchParams.get("dates")).toBe("20270316/20270317");
  });
});

describe("evento do Farol em outro calendário", () => {
  const CTX = { appUrl: "https://farol.exemplo", timeZone: "America/Sao_Paulo", now: NOW };
  const farol = (over: Partial<ExportableEvent> = {}): ExportableEvent => ({
    id: "ev1", title: "Encontro de IA", description: "Conversa sobre IA.", url: "https://exemplo.org/e", registrationUrl: "https://exemplo.org/inscricao", registrationDeadline: new Date("2027-01-08T02:59:00Z"),
    startsAt: new Date("2027-01-09T12:30:00Z"), endsAt: null, allDay: false, timeZone: "America/Sao_Paulo", format: "ONSITE", venue: "Auditório", address: "Rua A, 10", city: "Juiz de Fora", region: "MG", countryCode: "BR",
    latitude: null, longitude: null, isFree: true, priceMin: null, priceMax: null, priceCurrency: null, priceText: null, organizer: "Comunidade", minAge: 16, categories: ["AI"], status: "SCHEDULED", missing: [], updatedAt: new Date("2026-12-20T10:00:00Z"), ...over,
  });
  const saved = (over: Partial<SavedInfo> = {}): SavedInfo => ({ status: "INTERESTED", updatedAt: new Date("2026-12-21T10:00:00Z"), reminders: [{ kind: "DAYS", lead: 1, remindAt: new Date("2027-01-08T12:00:00Z") }, { kind: "DAYS", lead: 30, remindAt: new Date("2026-12-10T12:00:00Z") }, { kind: "DEADLINE", lead: 1, remindAt: new Date("2027-01-06T12:00:00Z") }], ...over });

  it("leva os fatos e os lembretes futuros, e só ocupa a agenda de quem se inscreveu", () => {
    const e = eventEntry(farol(), saved(), CTX);
    expect(e).toMatchObject({ uid: "ev1@farol", status: "CONFIRMED", busy: false, location: "Auditório, Rua A, 10, Juiz de Fora, MG", categories: ["Inteligência artificial"] });
    expect(e.alarms).toEqual([{ at: new Date("2027-01-08T12:00:00Z"), text: "Encontro de IA (um dia antes)" }]);
    for (const part of ["Situação: Tenho interesse", "Página oficial: https://exemplo.org/e", "Inscrições até 07/01/2027 às 23:59", "Preço: Gratuito", "Idade mínima: 16 anos", "O horário de término não foi informado.", "No Farol: https://farol.exemplo/eventos/ev1"]) expect(e.description).toContain(part);
    expect(eventEntry(farol(), saved({ status: "REGISTERED" }), CTX).busy).toBe(true);
    // Marcar a inscrição muda a versão do compromisso, mesmo com o evento igual.
    expect(e.updatedAt).toEqual(new Date("2026-12-21T10:00:00Z"));
  });

  it("cancelado e adiado aparecem no título e na situação", () => {
    expect(eventEntry(farol({ status: "CANCELLED" }), saved({ status: "REGISTERED" }), CTX)).toMatchObject({ title: "Cancelado: Encontro de IA", status: "CANCELLED", busy: false });
    expect(eventEntry(farol({ status: "POSTPONED" }), null, CTX)).toMatchObject({ title: "Adiado: Encontro de IA", status: "TENTATIVE" });
    expect(eventEntry(farol({ format: "ONLINE" }), null, CTX).location).toBe("Online");
  });

  it("o fim das inscrições é um dia marcado, até a pessoa se inscrever", () => {
    const d = deadlineEntry(farol(), saved(), CTX)!;
    expect(d).toMatchObject({ uid: "inscricao-ev1@farol", title: "Fim das inscrições: Encontro de IA", start: new Date("2027-01-07T00:00:00Z"), allDay: true, busy: false });
    expect(d.alarms.map((a) => a.text)).toEqual(["Encontro de IA (um dia antes do fim das inscrições)"]);
    expect(deadlineEntry(farol(), saved({ status: "REGISTERED" }), CTX)).toBeNull();
    expect(deadlineEntry(farol({ registrationDeadline: null }), null, CTX)).toBeNull();
  });

  it("entrevista de uma candidatura", () => {
    const e = appointmentEntry({ id: "r1", kind: "INTERVIEW", title: "Entrevista", dueAt: new Date("2027-01-10T14:00:00Z"), remindAt: new Date("2027-01-10T13:00:00Z"), place: "Online", updatedAt: NOW, application: { id: "a1", title: "Pessoa desenvolvedora", company: "Empresa Exemplo" } }, CTX);
    expect(e).toMatchObject({ uid: "candidatura-r1@farol", title: "Entrevista: Pessoa desenvolvedora (Empresa Exemplo)", busy: true, location: "Online" });
    expect(e.alarms).toHaveLength(1);
  });
});
