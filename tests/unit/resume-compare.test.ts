import { describe, expect, it } from "vitest";
import { defaultResumeConfig, normalizeResumeConfig, type ResumeConfig } from "@/modules/resumes/config";
import { diffResumeModels } from "@/modules/resumes/compare";
import { buildResumeModel, type ResumeSource } from "@/modules/resumes/model";

const job = (id: string, title: string, highlights: string[] = []): ResumeSource["experiences"][number] => ({
  id, type: "EMPLOYMENT", title, organization: "Empresa Alfa", projectName: null, client: null, location: null, startDate: new Date("2024-03-01"),
  endDate: null, isCurrent: true, description: null, highlights, technologies: [], url: null, repositoryUrl: null, translations: null,
});

const SOURCE: ResumeSource = {
  primaryLanguage: "pt-BR",
  personal: {
    fullName: "Pessoa Exemplo", birthDate: null, countryOfResidence: "BR", state: null, city: null, contactEmail: null, phone: null, linkedinUrl: null,
    githubUrl: null, portfolioUrl: null, websiteUrl: null, headline: "Desenvolvedora", summary: "Resumo do perfil", translations: null,
  },
  nationalities: [], workAuthorizations: [], educations: [], projects: [], certifications: [],
  experiences: [job("e1", "Estagiária de Desenvolvimento", ["Criei telas em React"]), job("e2", "Monitora", ["Ajudei colegas"]), job("e3", "Voluntária")],
  skills: [
    { id: "s1", name: "React", category: "TECH", group: "Front-end", status: "PRACTICED", level: null },
    { id: "s2", name: "Git", category: "TOOL", group: "Ferramentas", status: "PRACTICED", level: null },
  ],
  languages: [],
};

const build = (config: ResumeConfig) => buildResumeModel(SOURCE, config, "pt-BR");

describe("textos próprios de um currículo personalizado", () => {
  it("substituem os do perfil só naquele currículo", () => {
    const config: ResumeConfig = { ...defaultResumeConfig(), itemTexts: { e1: { highlights: ["Criei telas em React para o painel de vendas"] } } };
    const entries = (m: ReturnType<typeof build>) => m.blocks.flatMap((b) => (b.kind === "entries" ? b.entries : []));
    expect(entries(build(config)).find((e) => e.id === "e1")!.bullets).toEqual(["Criei telas em React para o painel de vendas"]);
    expect(entries(build(defaultResumeConfig())).find((e) => e.id === "e1")!.bullets).toEqual(["Criei telas em React"]);
  });

  it("nomes de grupos de competências podem ser traduzidos no currículo", () => {
    const model = build({ ...defaultResumeConfig(), groupLabels: { Ferramentas: "Tools" } });
    const skills = model.blocks.find((b) => b.kind === "skills");
    expect(skills && skills.kind === "skills" ? skills.groups.map((g) => g.label) : []).toEqual(["Front-end", "Tools"]);
  });

  it("dado estranho é limpo ao ler a configuração", () => {
    const config = normalizeResumeConfig({
      itemTexts: { e1: { title: "   ", highlights: [" Destaque ", "", 3] }, ["x".repeat(41)]: { description: "id longo demais" }, e2: "texto solto" },
      groupLabels: { Ferramentas: " Tools ", Vazio: "  " },
    });
    expect(config.itemTexts).toEqual({ e1: { highlights: ["Destaque"] } });
    expect(config.groupLabels).toEqual({ Ferramentas: "Tools" });
  });
});

describe("comparação entre o original e o personalizado", () => {
  it("aponta o que mudou de texto, de ordem e o que foi ocultado", () => {
    const base = build(defaultResumeConfig());
    const tailored = build({
      ...defaultResumeConfig(),
      headline: "Desenvolvedora front-end",
      summary: "Resumo voltado para a vaga",
      hiddenItems: ["e3"],
      itemOrder: { experience: ["e2", "e1"], skills: ["s2", "s1"] },
      itemTexts: { e1: { highlights: ["Criei telas em React para o painel de vendas"] } },
    });
    const diff = diffResumeModels(base, tailored);
    expect(diff.headlineChanged).toBe(true);
    expect(diff.summaryChanged).toBe(true);
    expect(diff.entries).toEqual({ e1: "changed", e3: "hidden" });
    expect(diff.reordered).toEqual(["experience"]);
    expect(diff.total).toBeGreaterThanOrEqual(5);
  });

  it("resumo que só existe na versão da vaga conta uma vez", () => {
    const noSummary: ResumeSource = { ...SOURCE, personal: { ...SOURCE.personal!, summary: null } };
    const base = buildResumeModel(noSummary, defaultResumeConfig(), "pt-BR");
    const tailored = buildResumeModel(noSummary, { ...defaultResumeConfig(), summary: "Resumo voltado para a vaga" }, "pt-BR");
    const diff = diffResumeModels(base, tailored);
    expect(diff.summaryChanged).toBe(true);
    expect(diff.sectionsOnlyInTailored).toEqual(["summary"]);
    expect(diff.total).toBe(1);
  });

  it("versões iguais não têm diferença", () => {
    const diff = diffResumeModels(build(defaultResumeConfig()), build(defaultResumeConfig()));
    expect(diff.total).toBe(0);
  });
});
