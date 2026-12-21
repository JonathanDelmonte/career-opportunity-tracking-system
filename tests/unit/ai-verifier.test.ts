import { describe, expect, it } from "vitest";
import { adHocTerm } from "@/modules/ai/lexicon";
import { verifyBullets, verifySentence, verifyText, verifyTitle, type VerifyContext } from "@/modules/ai/verifier";
import { FIDELITY } from "./fixtures/ai-profile";

const PROFILE_SCOPE: VerifyContext = { scope: "profile" };
const check = (sentence: string, ctx: VerifyContext = PROFILE_SCOPE) => verifySentence(sentence, FIDELITY, ctx);

describe("verificador de fidelidade — tecnologias", () => {
  it("mantém o que está no perfil", () => {
    expect(check("Desenvolvi interfaces em React e TypeScript.")).toEqual([]);
    expect(check("Criei um aplicativo em Node.js com PostgreSQL.")).toEqual([]);
  });

  it("retira tecnologia que não está no perfil", () => {
    expect(check("Experiência com Kubernetes em produção.")).toEqual([expect.stringContaining("Kubernetes")]);
    expect(check("Apliquei Lean na equipe.")).toEqual([expect.stringContaining("Lean")]);
  });

  it("palavra comum em minúsculas não é tecnologia", () => {
    expect(check("Tenho um jeito lean de organizar tarefas.")).toEqual([]);
  });

  it("num destaque, a tecnologia precisa estar naquela experiência", () => {
    const reasons = check("Criei APIs em Node.js.", { scope: "item", itemId: "e1" });
    expect(reasons).toEqual(["“Node.js” não consta nesta experiência do perfil"]);
    expect(check("Criei APIs em Node.js.", { scope: "item", itemId: "p1" })).toEqual([]);
  });

  it("confere também os termos da vaga fora do dicionário", () => {
    const ctx: VerifyContext = { scope: "profile", extraTerms: [adHocTerm("Elm")!] };
    expect(check("Trabalhei com Elm.", ctx)).toEqual([expect.stringContaining("Elm")]);
  });

  it("o nome da empresa da vaga não conta como tecnologia inventada", () => {
    expect(check("Quero contribuir com a missão da Salesforce.")).toEqual([expect.stringContaining("Salesforce")]);
    expect(check("Quero contribuir com a missão da Salesforce.", { scope: "profile", company: "Salesforce" })).toEqual([]);
  });
});

describe("verificador de fidelidade — nível real de conhecimento", () => {
  it("competência em desenvolvimento não vira domínio", () => {
    expect(check("Domínio avançado de Python.")).toEqual(["“Python” está marcada como em desenvolvimento, não como domínio"]);
    expect(check("Estou estudando Python.")).toEqual([]);
  });

  it("números precisam estar no perfil", () => {
    expect(check("Aumentei as vendas em 25%.")).toEqual(["o número 25% não aparece no perfil"]);
    expect(check("Reduzi o tempo de carregamento em 40%.")).toEqual([]);
    // Num destaque de outra experiência, o número não vale.
    expect(check("Reduzi o tempo de carregamento em 40%.", { scope: "item", itemId: "e2" })).toEqual([expect.stringContaining("40%")]);
    // Números calculados pelo Farol (tempo de experiência) podem aparecer no resumo.
    expect(check("Tenho 1 ano de experiência profissional.")).toEqual([]);
  });

  it("não sobe o nível do cargo", () => {
    expect(check("Sou desenvolvedor sênior.")).toEqual(["indica um nível de cargo que os cargos do perfil não indicam"]);
    expect(check("Sou desenvolvedor júnior.")).toEqual([]);
  });

  it("não inventa idioma nem nível", () => {
    expect(check("Inglês fluente.")).toEqual(["afirma um nível de idioma acima do que está no perfil"]);
    expect(check("Inglês intermediário.")).toEqual([]);
    expect(check("Falo italiano.")).toEqual(["afirma conhecimento de um idioma que não está no perfil"]);
    expect(check("Português nativo.")).toEqual([]);
  });

  it("cidadania não é domínio do idioma", () => {
    expect(check("Tenho cidadania italiana.")).toEqual([]);
    expect(check("Tenho cidadania italiana e fluência no idioma italiano.")).toEqual(["afirma conhecimento de um idioma que não está no perfil"]);
  });
});

describe("verificador de fidelidade — comentários sobre a vaga", () => {
  const ctx: VerifyContext = { scope: "profile", commentary: true, jobText: "Requisitos: Kubernetes e 5 anos de experiência como Sênior." };

  it("pode citar o que está no anúncio", () => {
    expect(check("A vaga pede Kubernetes, que o perfil não mostra.", ctx)).toEqual([]);
    expect(check("A vaga pede 5 anos de experiência sênior.", ctx)).toEqual([]);
  });

  it("não pode citar o que não está nem no perfil nem no anúncio", () => {
    expect(check("A vaga pede Terraform.", ctx)).toEqual([expect.stringContaining("Terraform")]);
    expect(check("O perfil tem 7 certificações.", ctx)).toEqual([expect.stringContaining("7")]);
  });
});

describe("textos inteiros", () => {
  it("retira só as frases com problema, com o motivo", () => {
    const r = verifyText("Desenvolvi telas em React. Também configurei Kubernetes. Gosto de aprender.", FIDELITY, PROFILE_SCOPE);
    expect(r.text).toBe("Desenvolvi telas em React. Gosto de aprender.");
    expect(r.removed).toEqual([{ text: "Também configurei Kubernetes.", reasons: [expect.stringContaining("Kubernetes")] }]);
  });

  it("destaques saem inteiros", () => {
    const r = verifyBullets(["Criei telas em React e TypeScript", "Configurei clusters Kubernetes"], FIDELITY, { scope: "item", itemId: "e1" });
    expect(r.bullets).toEqual(["Criei telas em React e TypeScript"]);
    expect(r.removed.map((x) => x.text)).toEqual(["Configurei clusters Kubernetes"]);
  });

  it("título traduzido mantém o nível e o grau", () => {
    expect(verifyTitle("Software Development Intern", FIDELITY, "e1")).toEqual([]);
    expect(verifyTitle("Senior Software Developer", FIDELITY, "e1")).toEqual(["muda o nível do cargo"]);
    expect(verifyTitle("Bachelor of Computer Science", FIDELITY, "f1")).toEqual([]);
    expect(verifyTitle("Master in Computer Science", FIDELITY, "f1")).toEqual(["muda o grau da formação"]);
    expect(verifyTitle("React Developer Intern", FIDELITY, "e2")).toEqual(expect.arrayContaining(["muda o nível do cargo", "“React” não consta no item"]));
    expect(verifyTitle("Qualquer", FIDELITY, "nao-existe")).toEqual(["item não encontrado no perfil"]);
  });
});
