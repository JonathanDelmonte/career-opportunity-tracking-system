import { describe, expect, it } from "vitest";
import { frequencyLabel, JOB_INTERVALS } from "@/modules/operations/options";
import { operationSchema, readOperationForm } from "@/modules/operations/schemas";

/** Validação da operação de vagas: o que o formulário aceita e o que ele explica. */

const valid = {
  name: "Estágio", objective: "", keywords: ["estágio"], excludedKeywords: [], searchDescription: false, areas: [], countries: [], excludedCountries: [], cities: [], workModes: [], contractTypes: [], seniorities: [], languages: [],
  salaryMin: null, salaryCurrency: null, salaryPeriod: null, maxAgeDays: 30, sources: ["remotive"], boards: [], intervalMinutes: 30, autoRun: true, notify: true, notifyOutside: true,
};
const issues = (over: object) => {
  const r = operationSchema.safeParse({ ...valid, ...over });
  return r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [i.path.join("."), i.message]));
};

describe("operação de vagas", () => {
  it("sem palavras-chave, precisa de uma área, um contrato ou um nível, numa fonte que mostre a lista inteira", () => {
    expect(issues({ keywords: [] })).toEqual({ keywords: "Informe uma palavra-chave ou marque uma área, um contrato ou um nível." });
    for (const over of [{ areas: ["DATA"] }, { contractTypes: ["APPRENTICESHIP"] }, { seniorities: ["INTERN"] }]) expect(issues({ keywords: [], ...over })).toEqual({});
    expect(issues({ keywords: [], areas: ["DATA"], sources: ["himalayas", "jobicy"] })).toEqual({
      sources: "Estas fontes só pesquisam por palavra-chave. Sem nenhuma, marque também Remotive, Arbeitnow, Remote OK, Comunidades no GitHub, IEL Carreiras ou Nações Unidas (ONU).",
    });
    expect(issues({ keywords: [], areas: ["DATA"], sources: ["himalayas", "remotive"] })).toEqual({});
    // O quadro de uma empresa pode vir inteiro.
    expect(issues({ keywords: [], sources: [], boards: ["jobs.lever.co/empresa"] })).toEqual({});
    expect(issues({ keywords: [], areas: ["DATA"], sources: ["himalayas"], boards: ["jobs.lever.co/empresa"] })).toEqual({});
  });

  it("países deixados de fora: precisa sobrar algum", () => {
    expect(issues({ countries: ["BR", "PT"], excludedCountries: ["pt"] })).toEqual({});
    expect(issues({ countries: ["PT"], excludedCountries: ["PT", "ES"] })).toEqual({ excludedCountries: "Todos os países da busca estão aqui. Tire pelo menos um." });
    expect(issues({ excludedCountries: ["XX"] })).toEqual({ excludedCountries: "País inválido" });
  });

  it("objetivo, área e frequência", () => {
    expect(operationSchema.parse({ ...valid, objective: "  Primeiro estágio  ", areas: ["DATA", "DATA"] })).toMatchObject({ objective: "Primeiro estágio", areas: ["DATA"] });
    expect(operationSchema.parse({ ...valid, objective: "  " }).objective).toBeNull();
    expect(issues({ objective: "a".repeat(501) })).toEqual({ objective: "Máximo de 500 caracteres" });
    expect(Object.keys(issues({ areas: ["OTHER"] }))).toEqual(["areas.0"]);
    expect(issues({ intervalMinutes: 5 })).toEqual({ intervalMinutes: "Escolha uma frequência da lista" });
    expect(JOB_INTERVALS.map(frequencyLabel)).toEqual(["A cada 30 min", "A cada 2 h", "A cada 6 h", "A cada 12 h", "Uma vez por dia"]);
  });

  it("lê o formulário como o navegador manda", () => {
    const fd = new FormData();
    for (const [k, v] of [["name", "Dados"], ["objective", "Aprender com uma equipe"], ["areas", "DATA"], ["areas", "IT"], ["excludedCountries", "US"], ["sources", "github"], ["intervalMinutes", "360"], ["maxAgeDays", "any"]]) fd.append(k!, v!);
    expect(operationSchema.parse(readOperationForm(fd))).toMatchObject({ objective: "Aprender com uma equipe", areas: ["DATA", "IT"], excludedCountries: ["US"], intervalMinutes: 360, maxAgeDays: null, autoRun: false });
  });
});
