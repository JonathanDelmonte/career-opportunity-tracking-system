import { describe, expect, it } from "vitest";
import type { ProfileDigest } from "@/modules/ai/digest";
import { checkFormAnswer, isNegativeOption, questionsBlock, type FormAnswerDraft, type QuestionForAi } from "@/modules/ai/tasks/form-check";
import { FIDELITY, REFS } from "./fixtures/ai-profile";

/** O que a IA propõe para um formulário só passa se o perfil sustentar. */

const digest: ProfileDigest = { text: "", refs: REFS, aliasOf: new Map(), isMinor: false, experienceMonths: 18, fidelity: FIDELITY, redact: (s) => s.replaceAll("Bruno", "[nome]"), displayName: "Bruno" };
const ctx = { digest, hasPreferences: true, jobText: "Buscamos pessoa com React.", company: "Empresa Exemplo" };

const question = (over: Partial<QuestionForAi>): QuestionForAi => ({ key: "k", question: "Pergunta", fieldType: "TEXT", options: [], required: true, ...over });
const draft = (over: Partial<FormAnswerDraft>): FormAnswerDraft => ({ q: "Q1", text: "", options: [], evidence: [], reason: "", needsUserInput: false, ...over });

describe("respostas de formulário sugeridas pela IA", () => {
  const tools = question({ question: "Quais ferramentas você usa?", fieldType: "MULTI_SELECT", options: ["React", "Angular", "Nenhuma das anteriores"] });

  it("opção que afirma algo precisa citar um item do perfil", () => {
    expect(checkFormAnswer(tools, draft({ options: [1] }), ctx).values).toBeNull();
    expect(checkFormAnswer(tools, draft({ options: [1], evidence: ["[S1]"] }), ctx)).toEqual({ values: ["React"], note: "Com base em: React." });
    // Código que não existe no perfil não sustenta nada.
    expect(checkFormAnswer(tools, draft({ options: [1], evidence: ["S99"] }), ctx).values).toBeNull();
  });

  it("opção que não existe é descartada; a que nega não precisa de evidência", () => {
    expect(checkFormAnswer(tools, draft({ options: [9], evidence: ["S1"] }), ctx).values).toBeNull();
    expect(checkFormAnswer(tools, draft({ options: [3] }), ctx)).toEqual({ values: ["Nenhuma das anteriores"], note: "O perfil não menciona isso." });
    expect(["No", "None of the above", "Não tenho", "N/A", "Nunca"].every(isNegativeOption)).toBe(true);
    expect(["Yes", "React", "Not sure yet"].some(isNegativeOption)).toBe(false);
  });

  it("número só vale se estiver no perfil", () => {
    const years = question({ question: "Em que ano você começou o estágio?", fieldType: "NUMBER" });
    expect(checkFormAnswer(years, draft({ text: "2024", evidence: ["E1"] }), ctx).values).toEqual(["2024"]);
    expect(checkFormAnswer(years, draft({ text: "2019", evidence: ["E1"] }), ctx).values).toBeNull();
    expect(checkFormAnswer(years, draft({ text: "2024" }), ctx).values).toBeNull();
  });

  it("frase sem base no perfil sai do texto, e a pessoa fica sabendo", () => {
    const why = question({ question: "Fale de um projeto.", fieldType: "LONG_TEXT" });
    const checked = checkFormAnswer(why, draft({ text: "Criei telas em React na Empresa Alfa. Liderei a migração para Kubernetes.", evidence: ["E1"] }), ctx);
    expect(checked.values).toEqual(["Criei telas em React na Empresa Alfa."]);
    expect(checked.note).toContain("1 frase saiu");
  });

  it("quando a IA diz que falta informação, ou não responde, a pergunta fica com a pessoa", () => {
    expect(checkFormAnswer(tools, draft({ needsUserInput: true, options: [1], evidence: ["S1"] }), ctx).values).toBeNull();
    expect(checkFormAnswer(tools, undefined, ctx).values).toBeNull();
  });

  it("a explicação da IA também não pode inventar", () => {
    const invented = checkFormAnswer(tools, draft({ options: [1], evidence: ["S1"], reason: "Tem certificação em Kubernetes." }), ctx);
    expect(invented.note).not.toContain("Kubernetes");
  });

  it("o texto enviado à IA leva código, formato e opções, sem o nome da pessoa", () => {
    const block = questionsBlock([question({ question: "Bruno, por que nós?", fieldType: "LONG_TEXT", required: false }), tools], digest.redact);
    expect(block).toContain("[Q1] texto (até 120 palavras) · opcional\n[nome], por que nós?");
    expect(block).toContain("[Q2] escolha uma ou mais opções");
    expect(block).toContain("Opções: 1) React | 2) Angular | 3) Nenhuma das anteriores");
  });
});
