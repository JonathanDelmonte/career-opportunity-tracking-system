import { describe, expect, it } from "vitest";
import { paramsOf } from "@/lib/search-params";
import { AREA_SLUGS, AREAS, UNKNOWN_AREA } from "@/modules/sources/areas";
import {
  kindOf,
  listFilters,
  opportunitiesHref,
  OPPORTUNITY_PAGES,
  opportunityPage,
  parseFilters,
  placeFilterLabel,
  withoutFilters,
  type OpportunityFilters,
} from "@/modules/opportunities/filters";

const NONE = parseFilters({});
const filters = (over: Partial<OpportunityFilters>): OpportunityFilters => ({ ...NONE, ...over });
const names = { home: "BR", operation: (id: string) => `Operação ${id}`, source: (key: string) => `Fonte ${key}` };

describe("filtros da lista de oportunidades", () => {
  it("sem nada no endereço, mostra as novas, das mais recentes para as mais antigas", () => {
    expect(NONE).toEqual({ tab: "new", kinds: [], areas: [], place: null, eligibility: null, operationId: null, source: null, q: null, sort: "recent", page: 1 });
    expect(opportunitiesHref(NONE)).toBe("/oportunidades");
  });

  it("os endereços de antes dos novos filtros continuam valendo", () => {
    const old = parseFilters({ aba: "all", elegibilidade: "CONDITIONAL", operacao: "op1", fonte: "remotive", q: "dados", ordem: "nota", pagina: "3" });
    expect(old).toEqual(filters({ tab: "all", eligibility: "CONDITIONAL", operationId: "op1", source: "remotive", q: "dados", sort: "score", page: 3 }));
  });

  it("o endereço guarda todos os filtros e volta igual", () => {
    const all = filters({
      tab: "saved", kinds: ["estagios", "freelance"], areas: ["SOFTWARE", UNKNOWN_AREA], place: "PT", eligibility: "ELIGIBLE", operationId: "op1", source: "gupy", q: "C; C++ & dados", sort: "score", page: 2,
    });
    const href = opportunitiesHref(all);
    expect(parseFilters(paramsOf(href))).toEqual(all);
    expect(href).toContain("tipo=estagios%3Bfreelance");
    expect(href).toContain("lugar=PT");
  });

  it("cada área tem um nome só dela no endereço", () => {
    expect(new Set(AREAS.map(AREA_SLUGS.slug)).size).toBe(AREAS.length);
    for (const area of [...AREAS, UNKNOWN_AREA]) expect(parseFilters(paramsOf(opportunitiesHref({ areas: [area] }))).areas).toEqual([area]);
  });

  it("ignora o que não existe", () => {
    expect(parseFilters({ aba: "x", tipo: "x;estagios", area: "x", lugar: "Lisboa", elegibilidade: "toString", ordem: "x", pagina: "-1", q: "  " })).toEqual(filters({ kinds: ["estagios"] }));
    expect(parseFilters({ lugar: "pt" }).place).toBe("PT");
    expect(opportunityPage("toString")).toBeNull();
  });

  it("a categoria que não é estágio, formação, freelance nem voluntariado é emprego", () => {
    expect(["EMPLOYMENT", null, "INTERNSHIP", "APPRENTICESHIP", "TRAINEE", "FREELANCE_PJ", "VOLUNTEER"].map(kindOf)).toEqual([
      "empregos", "empregos", "estagios", "programas-de-formacao", "programas-de-formacao", "freelance", "voluntariado",
    ]);
  });

  it("diz o lugar do jeito de quem mora em cada país", () => {
    expect(["remoto", "exterior", "nao-informado", "BR", "PT"].map((p) => placeFilterLabel(p, "BR"))).toEqual(["Remotas", "Fora do Brasil", "Lugar não informado", "No Brasil", "Portugal"]);
    expect(["exterior", "PT"].map((p) => placeFilterLabel(p, "PT"))).toEqual(["Fora de Portugal", "Em Portugal"]);
  });
});

describe("filtros em vigor", () => {
  const all = filters({ tab: "all", q: "dados", kinds: ["estagios", "empregos"], areas: ["SOFTWARE"], place: "exterior", eligibility: "ELIGIBLE", operationId: "1", source: "gupy", page: 4 });

  it("mostra cada um e tira só o escolhido", () => {
    const shown = listFilters(all, names);
    expect(shown.map((f) => f.label)).toEqual(["“dados”", "Estágios", "Empregos", "Software e sistemas", "Fora do Brasil", "Sem impedimento", "Operação 1", "Fonte gupy"]);
    const without = Object.fromEntries(shown.map((f) => [f.label, f.without]));
    expect(without["Estágios"]).toEqual({ kinds: ["empregos"] });
    expect(without["Fora do Brasil"]).toEqual({ place: null });
  });

  it("limpar tira todos e mantém a aba e a ordem", () => {
    expect(withoutFilters({ ...all, sort: "score" })).toEqual(filters({ tab: "all", sort: "score" }));
  });
});

describe("páginas do menu", () => {
  const [jobs, internships, , abroad] = OPPORTUNITY_PAGES;

  it("o filtro da página vale sempre, não aparece no endereço nem como filtro a tirar", () => {
    const f = parseFilters({ tipo: "voluntariado", area: "software" }, internships);
    expect(f).toEqual(filters({ kinds: ["estagios"], areas: ["SOFTWARE"] }));
    expect(opportunitiesHref(f, internships!)).toBe("/oportunidades/categoria/estagios?area=software");
    expect(listFilters(f, names, internships).map((x) => x.label)).toEqual(["Software e sistemas"]);
    expect(opportunitiesHref(withoutFilters(f, internships!), internships!)).toBe("/oportunidades/categoria/estagios");
    expect(parseFilters({}, jobs).kinds).toEqual(["empregos"]);
  });

  it("em Internacionais dá para escolher um país, e tirá-lo volta para todos os de fora", () => {
    expect(parseFilters({}, abroad).place).toBe("exterior");
    expect(parseFilters({ lugar: "remoto" }, abroad).place).toBe("exterior");
    const f = parseFilters({ lugar: "DE" }, abroad);
    expect(opportunitiesHref(f, abroad!)).toBe("/oportunidades/categoria/internacionais?lugar=DE");
    const [country] = listFilters(f, names, abroad);
    expect(country?.label).toBe("Alemanha");
    expect(opportunitiesHref({ ...f, ...country!.without }, abroad!)).toBe("/oportunidades/categoria/internacionais");
  });
});
