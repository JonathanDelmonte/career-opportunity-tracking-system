import { describe, expect, it } from "vitest";
import { answerFromBank, bankKey, findInBank, similarity, type BankEntry } from "@/modules/applications/form/bank";
import { cleanFields } from "@/modules/applications/form/clean";
import { formFacts } from "@/modules/applications/form/facts";
import { aiCanDraft, planFields, type PlanContext, type PreviousAnswer } from "@/modules/applications/form/plan";
import { classifyField } from "@/modules/applications/form/rules";
import type { FieldType, FormField } from "@/modules/applications/form/types";
import { coerceValues, isoDate, textToValues } from "@/modules/applications/form/values";
import type { ProfileAggregate } from "@/modules/profiles/aggregate";

const field = (label: string, type: FieldType = "TEXT", options: string[] = [], extra: Partial<FormField> = {}): FormField => ({ id: label, label, type, options, required: true, ...extra });

describe("valores no formato do campo", () => {
  it("opção igual à do formulário, sem inventar", () => {
    const one = field("x", "SELECT", ["Manhã", "Tarde"]);
    expect(coerceValues(one, ["manha"])).toEqual(["Manhã"]);
    expect(coerceValues(one, ["Noite"])).toBeNull();
    expect(coerceValues(one, ["Manhã", "Tarde"])).toBeNull();
    expect(coerceValues(field("x", "MULTI_SELECT", ["A", "B", "C"]), ["a", "B", "b"])).toEqual(["A", "B"]);
    expect(coerceValues(field("x", "MULTI_SELECT", ["A", "B"]), ["A", "Z"])).toBeNull();
  });

  it("número, data e tamanho do texto", () => {
    expect(coerceValues(field("x", "NUMBER"), ["3,5"])).toEqual(["3.5"]);
    expect(coerceValues(field("x", "NUMBER"), ["3 anos"])).toBeNull();
    expect(coerceValues(field("x", "DATE"), ["22/12/2026"])).toEqual(["2026-12-22"]);
    expect(isoDate("31/02/2026")).toBeNull();
    expect(coerceValues(field("x"), ["duas\nlinhas"])).toEqual(["duas linhas"]);
    expect(coerceValues(field("x", "LONG_TEXT"), ["a".repeat(5_000)])![0]).toHaveLength(4_000);
    expect(coerceValues(field("x", "FILE"), ["arquivo.pdf"])).toBeNull();
    // Marcar uma caixa sem opções é uma declaração da pessoa.
    expect(coerceValues(field("x", "CHECKBOX"), ["on"])).toBeNull();
    expect(coerceValues(field("x"), ["   "])).toBeNull();
  });

  it("texto do banco vira a opção certa", () => {
    expect(textToValues(field("x", "YES_NO", ["Yes", "No"]), "Sim")).toEqual(["Yes"]);
    expect(textToValues(field("x", "MULTI_SELECT", ["Python", "SQL", "Java"]), "Python; SQL")).toEqual(["Python", "SQL"]);
    expect(textToValues(field("x", "SELECT", ["Advanced (C1)"]), "c1")).toEqual(["Advanced (C1)"]);
    expect(textToValues(field("x", "SELECT", ["Um", "Dois"]), "Três")).toBeNull();
  });
});

const entry = (question: string, answer: string, over: Partial<BankEntry> = {}): BankEntry => ({ id: question, question, answer, language: "pt-BR", reviewed: true, ...over });
const inBank = (question: string, entries: BankEntry[], company: string | null = null) => findInBank(question, entries, { company, lang: "pt" });

describe("campos lidos na página", () => {
  it("lista de “Sim” e “Não” é pergunta de sim ou não, como na API do Greenhouse", () => {
    const [yes, other] = cleanFields([
      { id: "a", label: "  Você pode\n viajar? ", type: "SELECT", options: ["Sim", "Não"], required: true },
      { id: "b", label: "Turno", type: "SELECT", options: ["Manhã", "Tarde"], required: false },
    ]);
    expect(yes).toMatchObject({ label: "Você pode viajar?", type: "YES_NO" });
    expect(other).toMatchObject({ type: "SELECT" });
  });
});

describe("banco de respostas", () => {
  it("a empresa no texto não impede de reconhecer a pergunta", () => {
    expect(bankKey("Por que você quer trabalhar na Acme?", "Acme")).toBe(bankKey("Por que você quer trabalhar na Empresa?", null));
    const saved = [entry("Por que você quer trabalhar na empresa?", "Pelo produto.")];
    expect(inBank("Por que você quer trabalhar na Globex?", saved, "Globex")).toMatchObject({ exact: true });
  });

  it("um “não” ou um número diferente muda a pergunta", () => {
    const a = "voce tem disponibilidade para viajar a trabalho";
    expect(similarity(a, "voce nao tem disponibilidade para viajar a trabalho")).toBe(0);
    expect(similarity("tem mais de 2 anos com python e sql", "tem mais de 5 anos com python e sql")).toBe(0);
    expect(similarity(a, "tem disponibilidade para viajar a trabalho")).toBe(1);
    expect(similarity("salario", "salario atual")).toBe(0);
  });

  it("prefere igual a parecida e revisada a rascunho", () => {
    const draft = entry("Tem experiência com atendimento ao cliente?", "rascunho", { id: "ia", reviewed: false });
    const mine = entry("Tem experiência com atendimento ao cliente?", "minha", { id: "minha" });
    const near = entry("Tem experiência profissional com atendimento ao cliente?", "parecida", { id: "parecida" });
    expect(inBank("Tem experiência com atendimento ao cliente?", [draft, near, mine])!.entry.id).toBe("minha");
    expect(inBank("Tem experiência com atendimento ao cliente?", [near])).toMatchObject({ exact: false });
    expect(inBank("Qual é o seu maior sonho profissional?", [draft, near, mine])).toBeNull();
  });

  it("só entra direto o que é igual, revisado e curto", () => {
    const f = field("Tem CNH?", "TEXT");
    const from = (over: Partial<BankEntry>, exact = true, target = f, lang: "pt" | "en" = "pt") => answerFromBank(target, { entry: entry("Tem CNH?", "Sim, categoria B", over), exact }, lang);
    expect(from({})).toMatchObject({ status: "READY", note: null });
    expect(from({ reviewed: false })).toMatchObject({ status: "REVIEW" });
    expect(from({}, false)).toMatchObject({ status: "REVIEW" });
    expect(from({}, true, field("Tem CNH?", "LONG_TEXT"))).toMatchObject({ status: "REVIEW" });
    // Frase em português não vai para um formulário em inglês.
    expect(from({ answer: "Tenho sim, desde os dezoito anos" }, true, f, "en")).toBeNull();
    expect(from({ answer: "3" }, true, f, "en")).toMatchObject({ values: ["3"] });
  });
});

const profile = {
  label: "Teste",
  personal: { fullName: "Ana Beatriz Teste", contactEmail: "ana@example.com", phone: null, city: "Campinas", state: "SP", countryOfResidence: "BR", birthDate: new Date("2000-05-10T00:00:00Z") },
  nationalities: [{ countryCode: "BR" }],
  workAuthorizations: [],
  languages: [],
  experiences: [],
  preferences: null,
} as unknown as ProfileAggregate;

const plan = (fields: FormField[], over: Partial<PlanContext> = {}) =>
  planFields(fields, {
    facts: formFacts(profile),
    bank: [],
    previous: new Map(),
    lang: "pt",
    jobCountries: ["BR"],
    jobRemote: false,
    company: "Empresa Exemplo",
    source: "greenhouse",
    jobUrl: "https://job-boards.greenhouse.io/empresaexemplo/jobs/1",
    today: new Date("2026-12-22T12:00:00Z"),
    ...over,
  });
const previous = (key: string, p: Partial<PreviousAnswer>): ReadonlyMap<string, PreviousAnswer> => new Map([[key, { values: ["antes"], origin: "PERSON", status: "READY", note: null, ...p } as PreviousAnswer]]);

describe("ordem das respostas", () => {
  it("contato vem do perfil; o que falta e é obrigatório vira pergunta, sem IA", () => {
    const [name, phone] = plan([field("Nome completo"), field("Telefone")]);
    expect(name).toMatchObject({ identity: true, answer: { values: ["Ana Beatriz Teste"] }, needsAi: false });
    expect(phone).toMatchObject({ identity: true, answer: { status: "PERSON", values: [] }, needsAi: false });
  });

  it("a resposta da pessoa vale mais que o banco; o banco, mais que a IA", () => {
    const q = field("Tem CNH?");
    const key = plan([q])[0]!.key;
    const bank = [entry("Tem CNH?", "Do banco")];
    expect(plan([q], { bank })[0]).toMatchObject({ answer: { values: ["Do banco"], origin: "BANK" }, needsAi: false });
    expect(plan([q], { bank, previous: previous(key, {}) })[0]!.answer.values).toEqual(["antes"]);
    // Rascunho da IA ainda não conferido cede lugar ao banco.
    expect(plan([q], { bank, previous: previous(key, { origin: "AI", status: "REVIEW" }) })[0]!.answer.values).toEqual(["Do banco"]);
    expect(plan([q])[0]).toMatchObject({ answer: { status: "PERSON" }, needsAi: true });
  });

  it("a mesma pergunta duas vezes no formulário tem duas chaves", () => {
    const [a, b] = plan([field("Empresa"), field("Empresa")]);
    expect(b!.key).toBe(`${a!.key}#2`);
  });

  it("sensíveis e aceites ficam na página, mesmo com resposta antiga ou no banco", () => {
    const q = field("Gênero", "SELECT", ["Feminino", "Masculino"]);
    const [p] = plan([q], { bank: [entry("Gênero", "Feminino")], previous: previous("genero", { values: ["Feminino"] }) });
    expect(p).toMatchObject({ answer: { status: "SENSITIVE", values: [] }, needsAi: false });
    const [c] = plan([field("Li e aceito a política de privacidade", "YES_NO", ["Sim", "Não"])]);
    expect(c).toMatchObject({ answer: { status: "PAGE", values: [] }, needsAi: false });
    // Aceite dentro do bloco de diversidade continua sendo aceite.
    const [d] = plan([{ ...field("Li e aceito a política de privacidade", "CHECKBOX"), section: "Diversidade" }]);
    expect(d!.answer.status).toBe("PAGE");
  });

  it("não repete o mesmo link em dois campos", () => {
    const who = formFacts({ ...profile, personal: { ...profile.personal, githubUrl: "https://github.com/ana-teste" } } as unknown as ProfileAggregate);
    const values = (fields: FormField[]) => plan(fields, { facts: who }).map((p) => p.answer.values);
    expect(values([field("Website")])).toEqual([["https://github.com/ana-teste"]]);
    expect(values([field("GitHub URL"), { ...field("Other website"), required: false }])).toEqual([["https://github.com/ana-teste"], []]);
  });

  it("campo aberto opcional fica em branco, sem gastar IA", () => {
    expect(plan([field("Informações adicionais", "LONG_TEXT", [], { required: false })])[0]).toMatchObject({ needsAi: false });
    expect(plan([field("Informações adicionais", "LONG_TEXT")])[0]).toMatchObject({ needsAi: true });
  });

  it("a IA não opina sobre autorização de trabalho, nacionalidade, idade nem documentos", () => {
    const may = (label: string, type: FieldType = "TEXT", options: string[] = []) => aiCanDraft(field(label, type, options), classifyField(field(label, type, options)).kind);
    expect(may("Are you authorized to work in Canada?", "SELECT", ["Citizen", "Permit", "None"])).toBe(false);
    expect(may("Are you a citizen of Canada?", "YES_NO", ["Yes", "No"])).toBe(false);
    expect(may("CPF")).toBe(false);
    expect(may("Gender")).toBe(false);
    expect(may("How did you hear about us?")).toBe(false);
    expect(may("Escolha uma opção", "SELECT")).toBe(false);
    expect(may("Conte sobre um projeto recente", "LONG_TEXT")).toBe(true);
    expect(may("How many years of experience do you have with sales?", "SELECT", ["0-2", "3-5"])).toBe(true);
  });
});
