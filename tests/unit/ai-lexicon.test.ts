import { describe, expect, it } from "vitest";
import {
  DICTIONARY,
  adHocTerm,
  claimsMastery,
  findTerms,
  languageClaims,
  mentions,
  normalizeText,
  numbersIn,
  seniorityLevels,
  splitSentences,
} from "@/modules/ai/lexicon";

const term = (name: string) => adHocTerm(name)!;

describe("dicionário de termos", () => {
  it("grafias equivalentes contam como o mesmo termo", () => {
    const node = term("NodeJS");
    expect(node.canonical).toBe("Node.js");
    expect(mentions("Back-end em Node.js e Express", node)).toBe(true);
    expect(mentions("APIs com nodejs", node)).toBe(true);
    expect(term("Postgres").canonical).toBe("PostgreSQL");
  });

  it("acha símbolos como palavra inteira", () => {
    expect(mentions("Experiência com C++ e C#", term("C++"))).toBe(true);
    expect(mentions("Experiência com C#", term("C++"))).toBe(false);
    expect(mentions("Projetos em .NET Core", term(".NET"))).toBe(true);
    expect(mentions("Pipelines de CI/CD", term("CI/CD"))).toBe(true);
    expect(mentions("JavaScript e TypeScript", term("Java"))).toBe(false);
    expect(mentions("Usei Node.js no back-end", term("Node.js"))).toBe(true);
  });

  it("no texto da IA, palavras comuns só contam com a grafia exata", () => {
    const lean = term("Lean");
    expect(mentions("Tenho um jeito lean de organizar tarefas", lean, true)).toBe(false);
    expect(mentions("Apliquei Lean na equipe", lean, true)).toBe(true);
    expect(mentions("Interfaces em ReactJS", term("React"), true)).toBe(true);
    // No perfil, que é a fonte da verdade, qualquer capitalização vale.
    expect(mentions("interfaces em react", term("React"))).toBe(true);
  });

  it("acha os termos de um texto", () => {
    const found = findTerms("Vaga para React, TypeScript e PostgreSQL com Docker").map((t) => t.canonical);
    expect(found).toEqual(expect.arrayContaining(["React", "TypeScript", "PostgreSQL", "Docker"]));
    expect(found).not.toContain("React Native");
  });

  it("termo avulso fora do dicionário", () => {
    const elm = term("Elm");
    expect(DICTIONARY.some((d) => d.key === elm.key)).toBe(false);
    expect(mentions("Front-end em Elm", elm)).toBe(true);
    expect(adHocTerm("x")).toBeNull();
  });

  it("normaliza acentos e números", () => {
    expect(normalizeText("Ação Ñandu")).toBe("acao nandu");
    expect(numbersIn("Aumentou 30% das vendas, 2 anos, 1.500 clientes e nota 3,5")).toEqual(["30%", "2", "1500", "3.5"]);
  });
});

describe("nível de cargo e idiomas", () => {
  it("reconhece níveis em vários idiomas", () => {
    expect([...seniorityLevels("Desenvolvedor Sênior")]).toEqual(["senior"]);
    expect(seniorityLevels("Estagiária de TI").has("intern")).toBe(true);
    expect(seniorityLevels("Tech Lead").has("lead")).toBe(true);
    expect(seniorityLevels("Assistente administrativo").size).toBe(0);
  });

  it("lê o idioma e o nível afirmado", () => {
    expect(languageClaims("Inglês avançado")).toEqual([{ code: "en", claimed: 4 }]);
    expect(languageClaims("Domínio da língua inglesa")).toEqual([{ code: "en", claimed: 0 }]);
    // Citar a cidadania não afirma nível nenhum.
    expect(languageClaims("Tenho cidadania italiana")).toEqual([{ code: "it", claimed: 0 }]);
    expect(languageClaims("Fluente em alemão")).toEqual([{ code: "de", claimed: 5 }]);
  });

  it("separa domínio de aprendizado", () => {
    expect(claimsMastery("Domínio de Python")).toBe(true);
    expect(claimsMastery("Sólida experiência em Python")).toBe(true);
    expect(claimsMastery("Estudando Python")).toBe(false);
    expect(claimsMastery("Experiência introdutória com Python")).toBe(false);
  });

  it("separa frases sem quebrar nomes como Node.js", () => {
    expect(splitSentences("Primeira frase. Segunda frase!\nTerceira")).toEqual(["Primeira frase.", "Segunda frase!", "Terceira"]);
    expect(splitSentences("Usei Node.js e React. Fim.")).toEqual(["Usei Node.js e React.", "Fim."]);
  });
});
