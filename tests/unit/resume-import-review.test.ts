import { describe, expect, it } from "vitest";
import { samePerson } from "@/modules/profiles/naming";
import { describeItem } from "@/modules/resumes/import/describe";
import { completeItem, itemErrors, reviewItems, reviewPersonal } from "@/modules/resumes/import/items";
import type { KnownItems } from "@/modules/resumes/import/known";
import { parseResumeText } from "@/modules/resumes/import/parse";

const NOTHING: KnownItems = { experiences: [], educations: [], projects: [], certifications: [], skills: [], languages: [] };

const RESUME = `Marina Souza Lima
marina@example.com | (31) 98888-1234

EXPERIÊNCIA
Desenvolvedora Front-end — Escola Horizonte
mar. 2024 – atual
- Refiz a área do aluno
Estagiária — Loja Serra Verde
2022 – 2023
- Automatizei testes do carrinho

FORMAÇÃO
Bacharelado em Ciência da Computação
Universidade Federal de Minas Gerais
fev. 2022 – dez. 2026

CERTIFICAÇÕES
React Avançado — Alura — ago. 2023

COMPETÊNCIAS
Next.js, C++, C#

IDIOMAS
Inglês — C1
Espanhol — Intermediário`;

const review = (known: Partial<KnownItems> = {}, text = RESUME) => reviewItems(parseResumeText(text), { ...NOTHING, ...known });
const titles = (known: Partial<KnownItems>) =>
  review(known)
    .filter((i) => i.duplicate)
    .map((i) => describeItem(i.kind, i.data).title);

describe("itens para revisar", () => {
  it("separa tudo, sem erros nem repetidos num perfil vazio", () => {
    const items = review();
    expect(items.map((i) => i.kind)).toEqual(["experience", "experience", "education", "certification", "skill", "skill", "skill", "language", "language"]);
    expect(items.every((i) => !i.duplicate && !i.errors)).toBe(true);
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
  });

  it("avisa o que foi deduzido, e só isso", () => {
    const notes = Object.fromEntries(review().map((i) => [describeItem(i.kind, i.data).title, i.notes]));
    expect(notes["Estagiária"]).toEqual(["Confira os meses: no arquivo só aparece o ano."]);
    expect(notes["Desenvolvedora Front-end"]).toEqual([]);
    expect(notes["Espanhol"]![0]).toMatch(/^Confira o nível: no arquivo está/);
    expect(notes["Inglês"]).toEqual([]);
  });

  it("aponta o campo que falta, como o formulário do perfil", () => {
    const [job] = review({}, "Gabriela Torres\nEXPERIÊNCIA PROFISSIONAL\nVendedora\nLoja Bella Moda\n- Atendimento ao cliente");
    expect(describeItem("experience", job!.data)).toMatchObject({ title: "Vendedora", subtitle: "Loja Bella Moda" });
    expect(Object.keys(job!.errors ?? {})).toEqual(["startDate"]);
    expect(itemErrors("experience", { ...job!.data, startDate: "2023-02", endDate: "2023-08" })).toBeUndefined();
  });

  it("curso e prêmio podem ter só o nome", () => {
    const [course] = review({}, "Gabriela Torres\nCURSOS\nInformática básica");
    expect(course).toMatchObject({ kind: "certification", data: { name: "Informática básica" }, errors: undefined });
  });

  it("completa os campos que o arquivo não traz e limpa os vazios", () => {
    expect(completeItem("certification", { name: "React", issuer: "  " })).toMatchObject({ name: "React", issuer: null, skillIds: [], credentialUrl: null });
  });
});

describe("o que o perfil já tem", () => {
  const job = { title: "Desenvolvedora Front-end", organization: "Escola Horizonte", start: "2024-03", end: "" };
  const intern = { title: "Estagiária", organization: "Loja Serra Verde", start: "2022-01", end: "2023-01" };

  it("reconhece o mesmo emprego, com ou sem correção", () => {
    expect(titles({ experiences: [job, intern] })).toEqual(["Desenvolvedora Front-end", "Estagiária"]);
    expect(titles({ experiences: [{ ...job, title: "Desenvolvedora Pleno" }] })).toEqual(["Desenvolvedora Front-end"]);
    // O arquivo só tem os anos: a pessoa corrigiu os meses.
    expect(titles({ experiences: [{ ...intern, start: "2022-08", end: "2023-07" }] })).toEqual(["Estagiária"]);
  });

  it("não confunde com outro emprego parecido", () => {
    expect(titles({ experiences: [{ ...job, organization: "Outra Escola" }] })).toEqual([]);
    expect(titles({ experiences: [{ ...job, start: "2021-03", end: "2022-03" }] })).toEqual([]);
    expect(titles({ experiences: [{ ...job, title: "Estagiária", start: "2023-01", end: "2024-02" }] })).toEqual([]);
  });

  it("reconhece a formação e o certificado", () => {
    const course = { institution: "Universidade Federal de Minas Gerais", course: "Ciência da Computação (noturno)", level: "GRADUACAO", start: "2022-02", end: "2026-12" };
    expect(titles({ educations: [course] })).toHaveLength(1);
    expect(titles({ educations: [{ ...course, institution: "Outra Faculdade" }] })).toEqual([]);
    expect(titles({ certifications: [{ name: "React avançado", issuer: "Alura" }] })).toEqual(["React Avançado"]);
    expect(titles({ certifications: [{ name: "React avançado", issuer: null }] })).toEqual(["React Avançado"]);
    expect(titles({ certifications: [{ name: "React avançado", issuer: "Outra escola" }] })).toEqual([]);
  });

  it("compara competências pelo nome, sem juntar C++ e C#", () => {
    expect(titles({ skills: [{ name: "NextJS" }, { name: "C#" }] })).toEqual(["Next.js", "C#"]);
    expect(titles({ languages: [{ language: "en" }] })).toEqual(["Inglês"]);
  });

  it("reconhece o que foi completado depois de importar", () => {
    const text = "Gabriela Torres\nEXPERIÊNCIA PROFISSIONAL\nVendedora\nLoja Bella Moda\n- Atendimento ao cliente\n\nFORMAÇÃO\nEnsino médio completo";
    const items = review(
      {
        experiences: [{ title: "Vendedora", organization: "Loja Bella Moda", start: "2022-05", end: "2023-01" }],
        educations: [{ institution: "Escola Estadual Central", course: null, level: "MEDIO", start: "2017-02", end: "2019-12" }],
      },
      text,
    );
    expect(items.map((i) => [i.kind, i.duplicate])).toEqual([
      ["experience", true],
      ["education", true],
    ]);
  });
});

describe("dados pessoais", () => {
  const parsed = parseResumeText(RESUME);

  it("traz só o que acrescenta ou muda", () => {
    expect(reviewPersonal(parsed, {}).map((p) => p.field)).toEqual(expect.arrayContaining(["fullName", "contactEmail", "phone"]));
    const same = reviewPersonal(parsed, { fullName: "MARINA SOUZA LIMA", contactEmail: "marina@example.com", phone: "+55 31 98888-1234" });
    expect(same.filter((p) => ["fullName", "contactEmail", "phone"].includes(p.field))).toEqual([]);
    expect(reviewPersonal({ ...parsed, personal: { ...parsed.personal, fullName: "Marina S. Lima" } }, { fullName: "Marina Souza Lima" }).some((p) => p.field === "fullName")).toBe(false);
    expect(reviewPersonal(parsed, { contactEmail: "outra@example.com" }).find((p) => p.field === "contactEmail")).toMatchObject({
      value: "marina@example.com",
      current: "outra@example.com",
    });
  });

  it("percebe quando o currículo é de outra pessoa", () => {
    expect(samePerson("Marina Souza Lima", "Rafael Nunes")).toBe(false);
    expect(samePerson("João Silva", "Maria Silva")).toBe(false);
    expect(samePerson("Marina Lima", "MARINA SOUZA LIMA")).toBe(true);
    expect(samePerson("José Carlos Silva", "Carlos Silva")).toBe(true);
    expect(samePerson("Jose Silva", "José da Silva")).toBe(true);
  });
});
