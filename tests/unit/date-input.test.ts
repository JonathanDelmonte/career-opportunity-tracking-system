import { describe, expect, it } from "vitest";
import {
  ageFromIso,
  daysInMonth,
  describeDate,
  expandYear,
  isoToText,
  leadingBlanks,
  maskDate,
  shiftMonth,
  textToIso,
} from "@/lib/date-input";

/** Simula a digitação, um caractere por vez, como no campo real. */
const type = (text: string, precision: "day" | "month" = "day") => [...text].reduce((value, ch) => maskDate(value + ch, precision), "");

describe("máscara de data", () => {
  it("coloca as barras durante a digitação", () => {
    expect(type("02032006")).toBe("02/03/2006");
    expect(type("02/03/2006")).toBe("02/03/2006");
    expect(type("2/3/2006")).toBe("02/03/2006");
    expect(type("2.3.2006")).toBe("02/03/2006");
    expect(type("032024", "month")).toBe("03/2024");
    expect(type("3/2024", "month")).toBe("03/2024");
  });

  it("ignora letras e dígitos excedentes", () => {
    expect(type("02a03b2006999")).toBe("02/03/2006");
    expect(type("abc")).toBe("");
  });

  it("permite apagar até o fim, sem a barra voltar sozinha", () => {
    let value = "02/03/2006";
    for (let i = 0; i < 20 && value; i++) value = maskDate(value.slice(0, -1), "day");
    expect(value).toBe("");
  });

  it("aceita uma data colada no formato ISO", () => {
    expect(maskDate("2006-03-02", "day")).toBe("02/03/2006");
    expect(maskDate("2024-03", "month")).toBe("03/2024");
  });
});

describe("conversão de data", () => {
  it("texto ↔ ISO", () => {
    expect(textToIso("02/03/2006", "day")).toBe("2006-03-02");
    expect(isoToText("2006-03-02", "day")).toBe("02/03/2006");
    expect(textToIso("03/2024", "month")).toBe("2024-03");
    expect(isoToText("2024-03", "month")).toBe("03/2024");
    expect(isoToText("", "day")).toBe("");
  });

  it("recusa datas incompletas ou que não existem", () => {
    for (const text of ["", "02/03", "02/03/20", "31/02/2006", "29/02/2005", "00/03/2006", "02/13/2006", "02/03/1800"])
      expect(textToIso(text, "day"), text).toBeNull();
    expect(textToIso("29/02/2004", "day")).toBe("2004-02-29");
    expect(textToIso("13/2024", "month")).toBeNull();
  });

  it("completa o ano digitado com dois dígitos", () => {
    expect(expandYear("02/03/06", "day", 2026)).toBe("02/03/2006");
    expect(expandYear("02/03/85", "day", 2026)).toBe("02/03/1985");
    expect(expandYear("02/03/27", "day", 2026)).toBe("02/03/1927");
    expect(expandYear("02/03/27", "day", 2026, 20)).toBe("02/03/2027");
    expect(expandYear("03/24", "month", 2026, 20)).toBe("03/2024");
    expect(expandYear("02/03", "day", 2026)).toBe("02/03"); // ainda falta o ano
    expect(expandYear("02/03/2006", "day", 2026)).toBe("02/03/2006");
  });

  it("descreve por extenso", () => {
    expect(describeDate("2006-03-02", "day")).toBe("2 de março de 2006");
    expect(describeDate("2006-05-01", "day")).toBe("1º de maio de 2006");
    expect(describeDate("2024-12", "month")).toBe("dezembro de 2024");
  });

  it("calcula a idade e ignora datas futuras", () => {
    const year = new Date().getFullYear();
    expect(ageFromIso(`${year - 20}-01-01`)).toBe(20);
    expect(ageFromIso(`${year + 2}-01-01`)).toBeNull();
    expect(ageFromIso("")).toBeNull();
  });
});

describe("calendário", () => {
  it("sabe o tamanho e o primeiro dia de cada mês", () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(leadingBlanks(2006, 3)).toBe(3); // 1º de março de 2006 foi uma quarta-feira
  });

  it("atravessa anos", () => {
    expect(shiftMonth(2025, 12, 1)).toEqual({ year: 2026, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftMonth(2026, 1, -13)).toEqual({ year: 2024, month: 12 });
  });
});
