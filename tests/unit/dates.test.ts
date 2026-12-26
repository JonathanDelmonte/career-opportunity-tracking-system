import { describe, expect, it } from "vitest";
import {
  calculateAge,
  dateWhenAge,
  formatDeadline,
  formatPeriod,
  parseDateInput,
  parseMonthInput,
  toDateInput,
  toMonthInput,
  todayParts,
} from "@/lib/dates";

const d = (s: string) => parseDateInput(s)!;

describe("calculateAge", () => {
  it("conta anos completos considerando mês e dia", () => {
    expect(calculateAge(d("2010-06-15"), { year: 2026, month: 6, day: 14 })).toBe(15);
    expect(calculateAge(d("2010-06-15"), { year: 2026, month: 6, day: 15 })).toBe(16);
    expect(calculateAge(d("2010-06-15"), { year: 2026, month: 12, day: 16 })).toBe(16);
  });

  it("trata nascidos em 29/02 (completam em 01/03 em anos não bissextos)", () => {
    const leap = d("2008-02-29");
    expect(calculateAge(leap, { year: 2026, month: 2, day: 28 })).toBe(17);
    expect(calculateAge(leap, { year: 2026, month: 3, day: 1 })).toBe(18);
    expect(toDateInput(dateWhenAge(leap, 18))).toBe("2026-03-01");
  });

  it("usa a data local de São Paulo (não UTC) para definir 'hoje'", () => {
    // 01:30 UTC de 16/12 ainda é 15/12 em São Paulo (UTC−3)
    const parts = todayParts("America/Sao_Paulo", new Date("2026-12-16T01:30:00Z"));
    expect(parts).toEqual({ year: 2026, month: 12, day: 15 });
  });
});

describe("entradas de formulário", () => {
  it("valida datas reais", () => {
    expect(parseDateInput("2024-02-30")).toBeNull();
    expect(parseDateInput("abc")).toBeNull();
    expect(toDateInput(parseDateInput("2024-02-29"))).toBe("2024-02-29");
  });
  it("converte meses", () => {
    expect(toMonthInput(parseMonthInput("2023-11"))).toBe("2023-11");
    expect(parseMonthInput("2023-13")).toBeNull();
  });
});

describe("formatPeriod", () => {
  it("formata em português e inglês", () => {
    const s = parseMonthInput("2024-03");
    expect(formatPeriod(s, null, true, "pt-BR")).toMatch(/^mar\.? 2024 – presente$/);
    expect(formatPeriod(s, parseMonthInput("2025-01"), false, "en")).toBe("Mar 2024 – Jan 2025");
  });

  it("mostra só o ano quando pedido e não repete datas iguais", () => {
    const s = parseMonthInput("2024-03");
    expect(formatPeriod(s, null, true, "pt-BR", "year")).toBe("2024 – presente");
    expect(formatPeriod(s, parseMonthInput("2024-11"), false, "pt-BR", "year")).toBe("2024");
    expect(formatPeriod(s, parseMonthInput("2026-06"), false, "en", "year")).toBe("2024 – 2026");
  });
});

describe("formatDeadline", () => {
  it("prazo que vence de madrugada aqui é o do dia anterior; o resto fica no próprio dia", () => {
    // 17 de janeiro, 23h59 em Nova York: 1h59 do dia 18 em São Paulo.
    expect(formatDeadline(new Date("2027-01-18T04:59:00Z"))).toBe("17 de jan. de 2027");
    // 17 de janeiro, 23h59 em Estocolmo: 19h59 do mesmo dia.
    expect(formatDeadline(new Date("2027-01-17T22:59:00Z"))).toBe("17 de jan. de 2027");
    expect(formatDeadline(new Date("2027-01-17T12:00:00Z"))).toBe("17 de jan. de 2027");
  });
});
