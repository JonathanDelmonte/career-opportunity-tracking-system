import { describe, expect, it } from "vitest";
import { EMPTY_SEARCH, searchFilters, searchTitle, type JobSearch } from "@/modules/job-search/criteria";

const search = (over: Partial<JobSearch>): JobSearch => ({ ...EMPTY_SEARCH, ...over });
const labels = (over: Partial<JobSearch>) => searchFilters(search(over)).map((f) => f.label);
/** A pesquisa sem o filtro que tem este nome. */
const without = (label: string, over: Partial<JobSearch>) => searchFilters(search(over)).find((f) => f.label === label)?.without;

describe("filtros em vigor de uma pesquisa de vagas", () => {
  it("diz cada filtro uma vez, e estágio não aparece como contrato e como nível", () => {
    expect(labels({ areas: ["MARKETING"], contractTypes: ["INTERNSHIP"], seniorities: ["INTERN", "JUNIOR"], cities: ["Curitiba, PR"], workModes: ["ONSITE"], maxAgeDays: 7 })).toEqual([
      "Marketing e comunicação", "Estágio", "Júnior", "Curitiba, PR", "Presencial", "Publicadas há até 7 dias",
    ]);
    expect(without("Estágio", { contractTypes: ["INTERNSHIP", "TRAINEE"], seniorities: ["INTERN", "JUNIOR"] })).toEqual(search({ contractTypes: ["TRAINEE"], seniorities: ["JUNIOR"] }));
  });

  it("tira só o valor escolhido", () => {
    const over: Partial<JobSearch> = { keywords: ["recepção", "atendente"], countries: ["PT", "EUROPE"], excludedCountries: ["US"], languages: ["en"], excludedKeywords: ["sênior"] };
    expect(labels(over)).toEqual(["“recepção”", "“atendente”", "Portugal", "Europa", "Anúncio em inglês", "Fora: Estados Unidos", "Sem “sênior”"]);
    expect(without("Portugal", over)).toEqual(search({ ...over, countries: ["EUROPE"] }));
    expect(without("“recepção”", over)).toEqual(search({ ...over, keywords: ["atendente"] }));
  });

  it("resume as palavras que são a mesma em outras línguas", () => {
    const over = { keywords: ["enfermagem", "nurse", "nursing", "enfermeiro"], searchDescription: true };
    expect(labels(over)).toEqual(["enfermagem e termos parecidos", "Também na descrição"]);
    expect(without("enfermagem e termos parecidos", over)).toEqual(EMPTY_SEARCH);
  });

  it("sugere um nome para a operação", () => {
    expect(searchTitle(search({ contractTypes: ["INTERNSHIP"], seniorities: ["INTERN"], areas: ["MARKETING"], cities: ["Curitiba, PR"], workModes: ["ONSITE", "HYBRID"] }))).toBe("Estágio · Marketing e comunicação · Curitiba, PR");
    expect(searchTitle(search({ keywords: ["suporte técnico", "technical support"], countries: ["BR"], workModes: ["REMOTE"] }))).toBe("Suporte técnico · Brasil · remoto");
    expect(searchTitle(search({ keywords: ["dados"], countries: ["PT", "ES", "FR"] }))).toBe("Dados · Portugal, Espanha e mais 1");
  });
});
