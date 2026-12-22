import { describe, expect, it } from "vitest";
import { recognizeAgenda } from "@/modules/events/agenda-ref";
import { calendarHref, calendarWindow, fillCalendar, itemWhen, parseCalendarParams, placeInCalendar, type CalendarItem } from "@/modules/events/calendar-view";
import { changeLabel, changeSentence, detectChanges, type EventFacts } from "@/modules/events/diff";
import { EMPTY_EVENT_FORM, eventFormSchema, eventFromForm, formFromEvent, formFromPage, parsePlaceInput, readEventForm, type EventFormInput, type EventFormValues } from "@/modules/events/event-form";
import { countdown, daysOf, isConfirmed, missingText, priceLabel, whenLabel, whenText, zoneLabel } from "@/modules/events/present";
import { DEFAULT_PREFS, defaultRules, planReminders, reminderMessage, ruleLabel, type RemindableEvent } from "@/modules/events/reminder-plan";
import { lastsUntilOf } from "@/modules/events/timing";

/** Calendário, lembretes, mudanças e o formulário de um evento, sem banco. */
const NOW = new Date("2026-12-22T15:00:00Z"); // terça-feira, 12h em Brasília
const TZ = "America/Sao_Paulo";
const at = (iso: string) => new Date(iso);

describe("quando é o evento", () => {
  const meeting = { startsAt: at("2027-01-09T12:30:00Z"), endsAt: at("2027-01-09T17:30:00Z"), allDay: false, timeZone: TZ };

  it("um dia, vários dias, dia inteiro e outro ano", () => {
    expect(whenText(meeting, TZ, NOW)).toBe("sáb, 9 de jan de 2027, 09:30 às 14:30");
    expect(whenText(meeting, TZ, at("2027-01-02T12:00:00Z"))).toBe("sáb, 9 de jan, 09:30 às 14:30");
    const days = (a: string, b: string | null) => whenText({ startsAt: at(a), endsAt: b ? at(b) : null, allDay: true, timeZone: TZ }, TZ, at("2027-01-02T12:00:00Z"));
    expect(days("2027-03-16T00:00:00Z", "2027-03-18T00:00:00Z")).toBe("16 a 18 de mar");
    expect(days("2027-03-30T00:00:00Z", "2027-04-02T00:00:00Z")).toBe("30 de mar a 2 de abr");
    expect(days("2027-05-20T00:00:00Z", null)).toBe("qui, 20 de mai");
  });

  it("presencial no horário do lugar, com o da pessoa ao lado; online no da pessoa", () => {
    const lisbon = { startsAt: at("2027-01-10T01:00:00Z"), endsAt: null, allDay: false, timeZone: "Europe/Lisbon" };
    expect(whenLabel(lisbon, TZ, at("2027-01-02T12:00:00Z"))).toEqual({ days: "dom, 10 de jan", time: "01:00", timeZone: "Europe/Lisbon", yours: "22:00 de 9 de jan no seu horário" });
    expect(whenLabel({ ...lisbon, format: "ONLINE" }, TZ, at("2027-01-02T12:00:00Z"))).toMatchObject({ days: "sáb, 9 de jan", time: "22:00", yours: null });
  });

  it("fusos com o mesmo relógio não viram aviso; os de verdade diferentes dizem o lugar", () => {
    const afternoon = { startsAt: at("2027-01-09T16:30:00Z"), endsAt: at("2027-01-09T20:30:00Z"), allDay: false };
    expect(whenLabel({ ...afternoon, timeZone: "America/Bahia" }, TZ, NOW)).toMatchObject({ time: "13:30 às 17:30", timeZone: TZ, yours: null });
    expect(whenLabel({ ...afternoon, timeZone: "America/Campo_Grande" }, TZ, NOW)).toMatchObject({ time: "12:30 às 16:30", timeZone: "America/Campo_Grande", yours: "13:30 no seu horário" });
    // Kiritimati e Honolulu marcam a mesma hora, um dia inteiro à parte.
    expect(whenLabel({ ...afternoon, timeZone: "Pacific/Kiritimati" }, "Pacific/Honolulu", NOW)).toMatchObject({ time: "06:30 às 10:30", timeZone: "Pacific/Kiritimati", yours: "06:30 de 9 de jan de 2027 no seu horário" });
    expect(["America/Bahia", "America/Cuiaba", "America/Campo_Grande", "Europe/Paris"].map(zoneLabel)).toEqual(["horário da Bahia", "horário de Cuiabá", "horário de Campo Grande", "horário de Paris"]);
  });

  it("quanto falta", () => {
    const e = (start: string, end: string | null = null, allDay = false) => {
      const t = { startsAt: at(start), endsAt: end ? at(end) : null, allDay, timeZone: TZ };
      return countdown({ ...t, lastsUntil: lastsUntilOf(t, TZ) }, TZ, NOW);
    };
    expect(e("2026-12-22T20:00:00Z")).toBe("Hoje");
    expect(e("2026-12-22T14:00:00Z", "2026-12-22T16:00:00Z")).toBe("Em andamento");
    expect(e("2026-12-23T02:59:00Z")).toBe("Hoje");
    expect(e("2026-12-23T03:00:00Z")).toBe("Amanhã");
    expect(e("2027-01-09T12:00:00Z")).toBe("Em 18 dias");
    expect(e("2026-12-21T00:00:00Z", "2026-12-23T00:00:00Z", true)).toBe("Em andamento");
    expect(e("2026-12-20T00:00:00Z", null, true)).toBe("Já aconteceu");
    // Quem termina à meia-noite em ponto não ocupa o dia seguinte.
    expect(daysOf({ startsAt: at("2027-01-09T22:00:00Z"), endsAt: at("2027-01-10T03:00:00Z"), allDay: false }, TZ)).toEqual(["2027-01-09"]);
  });

  it("preço, completude e o que falta", () => {
    const price = (over: object) => priceLabel({ isFree: null, priceMin: null, priceMax: null, priceCurrency: "BRL", priceText: null, ...over })?.replace(/\u00a0/g, " ") ?? null;
    expect(price({ isFree: true })).toBe("Gratuito");
    expect(price({ priceMin: 80 })).toBe("A partir de R$ 80");
    expect(price({ priceMin: 80, priceMax: 120.5 })).toBe("R$ 80 a R$ 120,50");
    expect(price({ priceMin: 0, priceMax: 25, priceCurrency: "USD" })).toBe("Gratuito a US$ 25");
    expect(price({ isFree: false })).toBe("Pago");
    expect(price({})).toBeNull();
    expect(isConfirmed({ missing: [], status: "SCHEDULED", missingSince: null })).toBe(true);
    expect(isConfirmed({ missing: ["time"], status: "SCHEDULED", missingSince: null })).toBe(false);
    expect(isConfirmed({ missing: [], status: "POSTPONED", missingSince: null })).toBe(false);
    expect(missingText(["time", "place", "link"])).toBe("horário, local e página oficial");
  });
});

describe("calendário", () => {
  it("mês com as semanas completas, semana e dia", () => {
    const month = calendarWindow("mes", "2027-02-10", TZ, NOW);
    expect(month).toMatchObject({ title: "fevereiro de 2027", previous: "2027-01-01", next: "2027-03-01" });
    expect([month.days.length, month.days[0]!.iso, month.days.at(-1)!.iso]).toEqual([35, "2027-01-31", "2027-03-06"]);
    expect(month.days.filter((d) => !d.outside)).toHaveLength(28);
    const week = calendarWindow("semana", "2027-01-01", TZ, NOW);
    expect(week).toMatchObject({ title: "27 de dezembro de 2026 a 2 de janeiro de 2027", previous: "2026-12-25", next: "2027-01-08" });
    expect(calendarWindow("dia", null, TZ, NOW)).toMatchObject({ anchor: "2026-12-22", title: "terça-feira, 22 de dezembro de 2026", days: [{ today: true }] });
    // Perto da meia-noite, o dia é o da pessoa.
    expect(calendarWindow("dia", null, TZ, at("2026-12-23T02:00:00Z")).anchor).toBe("2026-12-22");
  });

  it("distribui por dia, com os de dia inteiro antes e a contagem dos dias", () => {
    const item = (key: string, startsAt: string, days: string[], time: string | null): CalendarItem => ({ key, kind: "event", title: key, href: "/", startsAt: at(startsAt), days, time, localTime: null, place: null, saved: "SAVED", status: "SCHEDULED" });
    const window = calendarWindow("semana", "2027-01-05", TZ, NOW);
    const days = fillCalendar(window, [
      item("tarde", "2027-01-05T18:00:00Z", ["2027-01-05"], "15:00"),
      item("manhã", "2027-01-05T12:00:00Z", ["2027-01-05"], "09:00"),
      item("congresso", "2027-01-04T00:00:00Z", ["2027-01-04", "2027-01-05", "2027-01-06"], null),
      item("fora", "2027-02-04T00:00:00Z", ["2027-02-04"], null),
    ]);
    const tuesday = days.find((d) => d.iso === "2027-01-05")!;
    expect(tuesday.items.map((i) => i.key)).toEqual(["congresso", "manhã", "tarde"]);
    expect(tuesday.items[0]!.part).toEqual({ index: 2, total: 3 });
    expect(days.flatMap((d) => d.items)).toHaveLength(5);
  });

  it("evento em outro fuso aparece no dia e na hora da pessoa, com o horário local ao lado", () => {
    const e = { startsAt: at("2027-01-10T01:00:00Z"), endsAt: at("2027-01-10T02:30:00Z"), allDay: false, timeZone: "Europe/Lisbon", format: "ONSITE" };
    expect(placeInCalendar(e, TZ)).toMatchObject({ days: ["2027-01-09"], time: "22:00 às 23:30", localTime: "01:00 às 02:30 no horário de Lisboa" });
    expect(placeInCalendar({ ...e, format: "ONLINE" }, TZ).localTime).toBeNull();
  });

  it("quando é um compromisso, numa lista curta", () => {
    const when = (days: string[], startsAt: string, time: string | null) => itemWhen({ days, startsAt: at(startsAt), time }, TZ, NOW);
    expect(when(["2026-12-22"], "2026-12-22T17:00:00Z", "14:00")).toBe("hoje às 14:00");
    expect(when(["2026-12-22"], "2026-12-22T00:00:00Z", null)).toBe("hoje");
    expect(when(["2026-12-23"], "2026-12-23T00:00:00Z", null)).toBe("amanhã");
    expect(when(["2026-12-21", "2026-12-22", "2026-12-23"], "2026-12-21T00:00:00Z", null)).toBe("até 23 de dez");
    expect(when(["2026-12-29", "2026-12-30"], "2026-12-29T00:00:00Z", null)).toBe("29 a 30 de dez");
  });

  it("parâmetros do endereço", () => {
    expect(parseCalendarParams({ ver: "semana", data: "2027-01-05" })).toEqual({ mode: "semana", date: "2027-01-05" });
    expect(parseCalendarParams({ ver: "ano", data: "2027-02-31" })).toEqual({ mode: "mes", date: null });
    expect(calendarHref("dia", "2027-01-05")).toBe("/eventos/calendario?ver=dia&data=2027-01-05");
  });
});

describe("lembretes", () => {
  const prefs = { ...DEFAULT_PREFS, timeZone: TZ };
  const event = (over: Partial<RemindableEvent> = {}): RemindableEvent => {
    const e = { startsAt: at("2027-01-09T12:30:00Z"), endsAt: null, allDay: false, timeZone: TZ, registrationDeadline: null, ...over };
    return { ...e, lastsUntil: lastsUntilOf(e, e.timeZone) };
  };
  const plan = (e: RemindableEvent, rules = defaultRules(prefs), now = NOW) => planReminders(e, rules, prefs, now).map((r) => `${r.kind}:${r.lead} ${r.remindAt.toISOString().slice(0, 16)}`);

  it("sete, três e um dia antes, e no dia, às 9h da pessoa", () => {
    // O do dia vem às 8h30: uma hora antes de um evento que começa às 9h30.
    expect(plan(event())).toEqual(["DAYS:7 2027-01-02T12:00", "DAYS:3 2027-01-06T12:00", "DAYS:1 2027-01-08T12:00", "DAYS:0 2027-01-09T11:30"]);
    expect(plan(event({ allDay: true, startsAt: at("2027-01-09T00:00:00Z") })).at(-1)).toBe("DAYS:0 2027-01-09T12:00");
  });

  it("antecedências que já passaram ficam de fora, e o que coincide aparece uma vez", () => {
    expect(plan(event({ startsAt: at("2026-12-23T18:00:00Z") }))).toEqual(["DAYS:0 2026-12-23T12:00"]);
    const same = [{ kind: "DAYS" as const, lead: 1 }, { kind: "DATE" as const, lead: null, at: at("2027-01-08T12:00:00Z") }];
    expect(plan(event(), same)).toHaveLength(1);
  });

  it("fim das inscrições, minutos antes e data marcada", () => {
    const e = event({ registrationDeadline: at("2027-01-06T02:59:00Z") }); // 5/1 às 23h59
    // O de três dias coincide com o de sete dias antes do evento: um aviso só.
    expect(plan(e)).toEqual(["DAYS:7 2027-01-02T12:00", "DEADLINE:1 2027-01-04T12:00", "DAYS:3 2027-01-06T12:00", "DAYS:1 2027-01-08T12:00", "DAYS:0 2027-01-09T11:30"]);
    expect(plan(e, [{ kind: "MINUTES", lead: 60 }])).toEqual(["MINUTES:60 2027-01-09T11:30"]);
    // Sem horário, não há "uma hora antes"; sem prazo, não há aviso de inscrição.
    expect(plan(event({ allDay: true }), [{ kind: "MINUTES", lead: 60 }, { kind: "DEADLINE", lead: 1 }])).toEqual([]);
    expect(plan(event(), [{ kind: "DATE", lead: null, at: at("2027-01-05T15:00:00Z") }])).toEqual(["DATE:null 2027-01-05T15:00"]);
  });

  it("textos escritos na hora de avisar", () => {
    const e = { ...event({ registrationDeadline: at("2027-01-06T02:59:00Z") }), title: "Encontro de IA", venue: "Auditório", city: "Juiz de Fora", format: "ONSITE" as const };
    expect(reminderMessage(e, "DAYS", TZ, at("2027-01-06T12:00:00Z"))).toEqual({ title: "Em 3 dias: Encontro de IA", body: "sáb, 9 de jan, 09:30, Auditório, Juiz de Fora." });
    expect(reminderMessage(e, "DAYS", TZ, at("2027-01-08T12:00:00Z")).title).toBe("É amanhã: Encontro de IA");
    expect(reminderMessage(e, "MINUTES", TZ, at("2027-01-09T11:30:00Z")).title).toBe("Começa em uma hora: Encontro de IA");
    expect(reminderMessage(e, "DEADLINE", TZ, at("2027-01-05T12:00:00Z")).title).toBe("Inscrições até hoje: Encontro de IA");
    expect(reminderMessage(e, "DEADLINE", TZ, at("2027-01-02T12:00:00Z")).title).toBe("Inscrições até 05/01: Encontro de IA");
    expect([ruleLabel({ kind: "DAYS", lead: 7 }), ruleLabel({ kind: "DAYS", lead: 0 }), ruleLabel({ kind: "MINUTES", lead: 120 }), ruleLabel({ kind: "DEADLINE", lead: 1 })]).toEqual(["7 dias antes", "No dia do evento", "2 horas antes", "Um dia antes do fim das inscrições"]);
  });
});

describe("mudanças de um evento", () => {
  const facts = (over: Partial<EventFacts> = {}): EventFacts => ({ startsAt: at("2027-01-09T12:30:00Z"), endsAt: at("2027-01-09T17:30:00Z"), allDay: false, timeZone: TZ, format: "ONSITE", venue: "Auditório Central", address: "Rua A, 10", city: "Juiz de Fora", cityKey: "juiz de fora", region: "MG", countryCode: "BR", status: "SCHEDULED", ...over });
  const kinds = (a: Partial<EventFacts>, b: Partial<EventFacts>) => detectChanges(facts(a), facts(b), NOW).map((c) => c.kind);

  it("cancelamento, adiamento, data, horário, lugar e formato", () => {
    expect(kinds({}, {})).toEqual([]);
    expect(kinds({}, { status: "CANCELLED" })).toEqual(["cancelled"]);
    expect(kinds({ status: "POSTPONED" }, {})).toEqual(["restored"]);
    expect(kinds({}, { startsAt: at("2027-01-16T12:30:00Z"), endsAt: at("2027-01-16T17:30:00Z") })).toEqual(["date"]);
    expect(kinds({}, { startsAt: at("2027-01-09T13:00:00Z") })).toEqual(["time"]);
    expect(kinds({}, { venue: "Ginásio", address: "Rua B, 20" })).toEqual(["place"]);
    expect(kinds({}, { city: "Belo Horizonte", cityKey: "belo horizonte" })).toEqual(["place"]);
    expect(kinds({}, { format: "ONLINE", venue: null, address: null, city: null, cityKey: null })).toEqual(["format"]);
  });

  it("um dado que só completa o que se sabia não é uma mudança", () => {
    expect(kinds({ endsAt: null }, {})).toEqual([]);
    expect(kinds({ venue: "Auditório" }, { venue: "Auditório Central da Universidade" })).toEqual([]);
    expect(kinds({ venue: null, address: null }, { venue: null, address: null })).toEqual([]);
  });

  it("horário e local que não existiam aparecem como divulgados", () => {
    const [time] = detectChanges(facts({ allDay: true, startsAt: at("2027-01-09T00:00:00Z"), endsAt: null }), facts(), NOW);
    expect(time).toMatchObject({ kind: "time", before: null });
    expect(changeSentence(time!, "confstech")).toBe("Horário divulgado: sáb, 9 de jan de 2027, 09:30 às 14:30.");
    const [place] = detectChanges(facts({ venue: null, address: null }), facts(), NOW);
    expect(changeSentence(place!, "luma")).toBe("Local divulgado: Auditório Central, Juiz de Fora, MG.");
  });

  it("sair da lista de uma fonte não é dito como cancelamento", () => {
    const gone = { kind: "missing" as const, before: null, after: null };
    expect(changeSentence(gone, "confstech")).toBe("O evento não aparece mais no confs.tech. Isso não quer dizer que foi cancelado: confira na página oficial.");
    expect(changeLabel(gone, "link")).toBe("Página fora do ar");
    expect(changeSentence({ kind: "date", before: "9 de jan", after: "16 de jan" }, "luma")).toBe("Nova data: 16 de jan (antes: 9 de jan).");
  });
});

describe("agenda colada pela pessoa", () => {
  it("cidade do Luma, grupo do Meetup, Google Agenda e endereços .ics", () => {
    expect(recognizeAgenda("https://luma.com/saopaulo")).toEqual({ kind: "luma", slug: "saopaulo" });
    expect(recognizeAgenda("meetup.com/pt-BR/grupo-exemplo/events/")).toEqual({ kind: "meetup", group: "grupo-exemplo" });
    expect(recognizeAgenda("webcal://exemplo.org/agenda.ics#x")).toEqual({ kind: "ics", url: "https://exemplo.org/agenda.ics" });
    const google = "https://calendar.google.com/calendar/ical/agenda%40group.calendar.google.com/public/basic.ics";
    expect(recognizeAgenda("https://calendar.google.com/calendar/embed?src=agenda%40group.calendar.google.com&ctz=America%2FSao_Paulo")).toEqual({ kind: "ics", url: google });
    expect(recognizeAgenda(`https://calendar.google.com/calendar/u/0?cid=${Buffer.from("agenda@group.calendar.google.com").toString("base64url")}`)).toEqual({ kind: "ics", url: google });
  });

  it("explica o que fazer quando o endereço não serve", () => {
    for (const [input, message] of [["", /Cole o endereço/], ["isto não é um link", /não parece um endereço/], ["https://luma.com/evento123", /iCal/], ["https://www.meetup.com/find/", /página do grupo/], ["https://calendar.google.com/calendar/u/0/r", /Integrar agenda/], ["file:///etc/passwd", /não parece um endereço/]] as const)
      expect(recognizeAgenda(input), input).toEqual({ error: expect.stringMatching(message) as unknown as string });
  });
});

describe("formulário de um evento", () => {
  const input = (over: Partial<EventFormValues> = {}): EventFormInput => {
    const fd = new FormData();
    for (const [key, value] of Object.entries({ ...EMPTY_EVENT_FORM, title: "Oficina de robótica", startDate: "2027-01-09", ...over })) {
      if (Array.isArray(value)) value.forEach((v) => fd.append(key, v));
      else if (value !== null) fd.set(key, String(value));
    }
    return eventFormSchema.parse(readEventForm(fd));
  };
  const make = (over: Partial<EventFormValues> = {}, existing: Parameters<typeof eventFromForm>[1]["existing"] = null) => eventFromForm(input(over), { source: "manual", externalId: "m1", viewerZone: TZ, existing, now: NOW })!;

  it("horário no fuso do lugar e volta igual para o formulário", () => {
    const values: Partial<EventFormValues> = { startTime: "14:00", endTime: "17:00", format: "ONSITE", venue: "Biblioteca", place: "Lisboa, Portugal", free: "yes", categories: ["ENGINEERING", "WORKSHOP"], registrationDate: "2027-01-05", minAge: 14 };
    const e = make(values);
    expect(e).toMatchObject({ startsAt: at("2027-01-09T14:00:00Z"), endsAt: at("2027-01-09T17:00:00Z"), timeZone: "Europe/Lisbon", city: "Lisboa", countryCode: "PT", isFree: true, minAge: 14, missing: ["link"], categories: ["ENGINEERING", "WORKSHOP"] });
    expect(e.registrationDeadline).toEqual(at("2027-01-05T23:59:00Z"));
    expect(formFromEvent(e, TZ)).toEqual({ ...EMPTY_EVENT_FORM, title: "Oficina de robótica", startDate: "2027-01-09", ...values });
  });

  it("evento que passa da meia-noite, de vários dias e online", () => {
    expect(make({ startTime: "22:00", endTime: "02:00" }).endsAt).toEqual(at("2027-01-10T05:00:00Z"));
    expect(make({ endDate: "2027-01-11" })).toMatchObject({ allDay: true, endsAt: at("2027-01-11T00:00:00Z") });
    const online = make({ startTime: "19:00", format: "ONLINE", url: "https://exemplo.org/aula" });
    expect(online).toMatchObject({ timeZone: TZ, startsAt: at("2027-01-09T22:00:00Z"), missing: [] });
  });

  it("preço escrito, com e sem gratuidade", () => {
    expect(make({ free: "no", price: "A partir de R$ 50" })).toMatchObject({ isFree: false, priceMin: 50, priceMax: null, priceCurrency: "BRL" });
    expect(make({ free: "yes", price: "Gratuito para estudantes, R$ 50 para os demais" })).toMatchObject({ isFree: false, priceMin: 0, priceMax: 50 });
    expect(make({ free: "no" })).toMatchObject({ isFree: false, priceMin: null });
    // Um campo vazio continua vazio: nada é deduzido da descrição que a própria pessoa escreveu.
    expect(make({ description: "Entrada gratuita, idade mínima de 18 anos" })).toMatchObject({ isFree: null, minAge: null });
  });

  it("mensagens para datas e horários que não fazem sentido", () => {
    const errors = (over: Partial<EventFormValues>) => {
      const fd = new FormData();
      for (const [key, value] of Object.entries({ title: "X", startDate: "2027-01-09", ...over })) fd.set(key, String(value));
      const r = eventFormSchema.safeParse(readEventForm(fd));
      return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
    };
    expect(errors({ startDate: "" })).toEqual(["startDate"]);
    expect(errors({ endDate: "2027-01-01" })).toEqual(["endDate"]);
    expect(errors({ endTime: "10:00" })).toEqual(["startTime"]);
    // "22:00 às 02:00" termina na madrugada; "08:00 às 07:00" é engano.
    expect(errors({ startTime: "22:00", endTime: "02:00" })).toEqual([]);
    expect(errors({ startTime: "08:00", endTime: "07:00" })).toEqual(["endTime"]);
    expect(errors({ startTime: "08:00", endTime: "08:00" })).toEqual(["endTime"]);
    expect(errors({ registrationDate: "2027-02-01" })).toEqual(["registrationDate"]);
    expect(errors({ url: "javascript:alert(1)" })).toEqual(["url"]);
    expect(errors({ minAge: 0 as never })).toEqual(["minAge"]);
  });

  it("lugares: cidade com estado, só o estado, só o país e uma cidade desconhecida", () => {
    expect(parsePlaceInput("Juiz de Fora, MG")).toEqual({ city: "Juiz de Fora", region: "MG", country: "BR" });
    expect(parsePlaceInput("Minas Gerais")).toEqual({ city: null, region: "MG", country: "BR" });
    expect(parsePlaceInput("Portugal")).toEqual({ city: null, region: null, country: "PT" });
    expect(parsePlaceInput("Vila Inventada")).toMatchObject({ city: "Vila Inventada", country: null });
    expect(parsePlaceInput(" ")).toEqual({ city: null, region: null, country: null });
  });

  it("página sem data: o formulário vem com o que deu para ler, sem inventar o dia", () => {
    expect(formFromPage({ title: "Congresso", data: { city: "Lisboa", country: "Portugal", format: "ONSITE" } }, "https://exemplo.org/c", TZ)).toMatchObject({ title: "Congresso", place: "Lisboa, Portugal", startDate: "", format: "ONSITE", url: "https://exemplo.org/c" });
    expect(formFromPage(null, "https://exemplo.org/c", TZ)).toEqual({ ...EMPTY_EVENT_FORM, url: "https://exemplo.org/c" });
  });
});
