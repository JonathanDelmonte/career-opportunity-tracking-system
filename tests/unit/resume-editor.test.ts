import { describe, expect, it } from "vitest";
import { dropIndex, move } from "@/components/ui/sortable";
import { defaultResumeConfig, normalizeResumeConfig } from "@/modules/resumes/config";
import { buildResumeModel, sectionItems, type ResumeSource } from "@/modules/resumes/model";
import { freeTitle, RESUME_TITLE_MAX, suggestedTitle } from "@/modules/resumes/naming";
import { professionalLayout } from "@/modules/resumes/professional";

describe("nome do currículo", () => {
  it("sugere pelo idioma e pela área", () => {
    expect(suggestedTitle("pt-BR")).toBe("Currículo em português");
    expect(suggestedTitle("en", " Front-end ")).toBe("Currículo em inglês · Front-end");
  });

  it("não repete um nome do perfil, nem passa do tamanho", () => {
    expect(freeTitle("Inglês", [])).toBe("Inglês");
    expect(freeTitle("Inglês", ["Inglês", "Inglês 2"])).toBe("Inglês 3");
    const long = "a".repeat(RESUME_TITLE_MAX);
    const free = freeTitle(long, [long]);
    expect(free).not.toBe(long);
    expect(free.length).toBeLessThanOrEqual(RESUME_TITLE_MAX);
  });
});

describe("escolhas do currículo", () => {
  it("têm sempre o mesmo texto, mesmo com as chaves em outra ordem (como o banco devolve)", () => {
    const config = {
      ...defaultResumeConfig(),
      titles: { education: "Estudos", experience: "Trabalho" },
      itemOrder: { skills: ["b", "a"], experience: ["y", "x"] },
      headline: "Front-end",
    };
    const reversed = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(reversed) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reversed(x)])) : v;
    expect(JSON.stringify(normalizeResumeConfig(reversed(config)))).toBe(JSON.stringify(normalizeResumeConfig(config)));
  });

  it("aguentam dado estranho: seção repetida, desconhecida ou faltando", () => {
    const sections = [{ key: "education", visible: false }, { key: "education", visible: true }, { key: "hobbies", visible: true }];
    const config = normalizeResumeConfig({ sections, skills: { groupBy: "cor" }, headline: "   " });
    expect(config.sections[0]).toEqual({ key: "education", visible: false });
    expect(config.sections.map((s) => s.key).sort()).toEqual(defaultResumeConfig().sections.map((s) => s.key).sort());
    expect(config).toMatchObject({ headline: null, skills: { groupBy: "group" } });
    for (const junk of [null, "x", 3, []]) expect(normalizeResumeConfig(junk)).toEqual(defaultResumeConfig());
  });
});

describe("ordem arrastando", () => {
  it("move sem perder nem repetir", () => {
    expect(move(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(move(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  });

  it("troca ao passar da metade do vizinho", () => {
    const rows = [0, 50, 100, 150].map((top) => ({ top, height: 40 }));
    expect(dropIndex(rows, 1, 0)).toBe(1);
    expect(dropIndex(rows, 1, 25)).toBe(1);
    expect(dropIndex(rows, 1, 35)).toBe(2);
    expect(dropIndex(rows, 1, 900)).toBe(3);
    expect(dropIndex(rows, 2, -35)).toBe(1);
    expect(dropIndex(rows, 2, -900)).toBe(0);
  });
});

const job = (id: string, title: string, type = "EMPLOYMENT"): ResumeSource["experiences"][number] => ({
  id, type, title, organization: "Escola Horizonte", projectName: null, client: null, location: null, startDate: new Date("2024-03-01"), endDate: null,
  isCurrent: true, description: null, highlights: [], technologies: [], url: null, repositoryUrl: null, translations: null,
});
const prize = (id: string, kind: string): ResumeSource["certifications"][number] => ({
  id, kind, name: id, issuer: "Alura", issueDate: null, workloadHours: null, credentialUrl: null, description: null, translations: null,
});
const SOURCE: ResumeSource = {
  primaryLanguage: "pt-BR",
  personal: {
    fullName: "Ana Exemplo", birthDate: null, countryOfResidence: "BR", state: "MG", city: "Contagem", contactEmail: null, phone: null, linkedinUrl: null,
    githubUrl: null, portfolioUrl: null, websiteUrl: null, headline: "Desenvolvedora", summary: "Resumo", translations: { en: { headline: "Developer" } },
  },
  nationalities: [], workAuthorizations: [], educations: [], projects: [],
  experiences: [job("e1", "Desenvolvedora"), job("e2", "Monitora", "EXTRACURRICULAR"), job("e3", "Professora", "VOLUNTEER"), job("e4", "Estagiária")],
  skills: [{ id: "s1", name: "React", category: "TECH", group: null, status: "PRACTICED", level: null }],
  languages: [{ id: "l1", language: "en", level: "C1", certificate: null }],
  certifications: [prize("Curso", "COURSE"), prize("Olimpíada", "COMPETITION")],
};

describe("itens de cada seção", () => {
  it("cada experiência e certificado cai em uma seção só", () => {
    const items = sectionItems(SOURCE, defaultResumeConfig());
    const labels = (key: keyof typeof items) => items[key].map((i) => i.label);
    expect(labels("experience")).toEqual(["Desenvolvedora", "Estagiária"]);
    expect(labels("activities")).toEqual(["Monitora"]);
    expect(labels("volunteering")).toEqual(["Professora"]);
    expect(labels("certifications")).toEqual(["Curso"]);
    expect(labels("awards")).toEqual(["Olimpíada"]);
    expect(labels("summary")).toEqual([]);
  });

  it("segue a ordem escolhida, com os itens novos no fim", () => {
    const config = { ...defaultResumeConfig(), itemOrder: { experience: ["e4", "apagado"] } };
    expect(sectionItems(SOURCE, config).experience.map((i) => i.id)).toEqual(["e4", "e1"]);
  });
});

describe("cursos e certificados", () => {
  it("junta os da mesma instituição; sem instituição, cada um fica na sua linha", () => {
    const certifications = [prize("React", "COURSE"), prize("Figma", "COURSE"), { ...prize("Excel", "COURSE"), issuer: null }, { ...prize("Oratória", "COURSE"), issuer: null }];
    const { sections } = professionalLayout(buildResumeModel({ ...SOURCE, certifications }, defaultResumeConfig(), "pt-BR"));
    const lines = sections.flatMap((s) => s.items.flatMap((i) => i.lines)).flatMap((l) => ("runs" in l ? [l.runs.map((r) => r.text).join("")] : []));
    expect(lines).toEqual(expect.arrayContaining(["Alura: React; Figma.", "Excel.", "Oratória."]));
  });
});

describe("o que sai sem tradução", () => {
  it("só conta o que falta no idioma do currículo", () => {
    const en = buildResumeModel(SOURCE, defaultResumeConfig(), "en");
    expect(en.headline).toBe("Developer");
    expect(en.untranslated.length).toBeGreaterThan(0);
    expect(en.untranslated).not.toContain("Título profissional");
    expect(buildResumeModel(SOURCE, defaultResumeConfig(), "pt-BR").untranslated).toEqual([]);
  });

  it("o texto escrito só no currículo não precisa de tradução", () => {
    const before = buildResumeModel(SOURCE, defaultResumeConfig(), "en").untranslated.length;
    const after = buildResumeModel(SOURCE, { ...defaultResumeConfig(), summary: "Summary" }, "en").untranslated.length;
    expect(after).toBe(before - 1);
  });
});
