import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deriveWorkRights } from "@/modules/eligibility/work-rights";
import { splitName, type FormFacts } from "@/modules/applications/form/facts";
import { isYesNo, pickCountry, pickOption, pickRange, pickYesNo, rangeOf } from "@/modules/applications/form/options";
import { classifyField, questionKey, sensitiveFieldTopic, type FieldKind } from "@/modules/applications/form/rules";
import { resolveField, type ResolveContext } from "@/modules/applications/form/resolve";
import { parseGreenhouseForm } from "@/modules/applications/form/greenhouse";
import { formLang } from "@/modules/applications/form/phrases";
import { parsePhone } from "@/lib/phone";
import type { FieldAnswer, FieldType, FormField } from "@/modules/applications/form/types";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

const facts: FormFacts = {
  fullName: "Ana Beatriz Teste",
  ...{ firstName: splitName("Ana Beatriz Teste").first, lastName: splitName("Ana Beatriz Teste").last },
  preferredName: null,
  email: "ana@example.com",
  phone: parsePhone("(11) 98765-4321", "BR"),
  address: "Rua das Flores, 10",
  city: "Campinas",
  state: "São Paulo",
  country: "BR",
  linkedin: "https://linkedin.com/in/ana-teste",
  github: null,
  portfolio: null,
  website: "https://ana.example.com",
  birthDate: day("2000-05-10"),
  age: 26,
  isMinor: false,
  nationalities: ["BR", "IT"],
  workRights: deriveWorkRights([{ countryCode: "BR" }, { countryCode: "IT" }], []),
  salary: { min: 6000, max: 8000, currency: "BRL", period: "MONTH" },
  availableFrom: day("2026-01-01"),
  openToRelocation: true,
  relocationCountries: ["PT", "DE"],
  languages: [
    { code: "pt", level: "NATIVE" },
    { code: "en", level: "C1" },
    { code: "es", level: "B2" },
  ],
  experiences: [
    { type: "EMPLOYMENT", title: "Desenvolvedora Back-end", organization: "Loja Exemplo Ltda", startDate: day("2024-01-01"), endDate: null, isCurrent: true, technologies: ["Python", "React Native", "PostgreSQL"] },
    { type: "INTERNSHIP", title: "Estagiária", organization: "Outra Empresa", startDate: day("2022-01-01"), endDate: day("2023-06-01"), isCurrent: false, technologies: ["Python", "React"] },
    { type: "VOLUNTEER", title: "Voluntária", organization: "ONG", startDate: day("2015-01-01"), endDate: day("2021-01-01"), isCurrent: false, technologies: ["Excel"] },
  ],
  currentTitle: "Desenvolvedora Back-end",
  currentCompany: "Loja Exemplo Ltda",
};

const ctx: ResolveContext = { lang: "en", jobCountries: ["PT"], jobRemote: false, company: "Empresa Exemplo", source: "greenhouse", jobUrl: "https://job-boards.greenhouse.io/empresaexemplo/jobs/1", today: day("2026-12-22") };

const field = (label: string, type: FieldType = "TEXT", options: string[] = [], extra: Partial<FormField> = {}): FormField => ({ id: "x", label, type, options, required: true, ...extra });
const kindOf = (label: string, type: FieldType = "TEXT", options: string[] = [], extra: Partial<FormField> = {}) => classifyField(field(label, type, options, extra)).kind;
const answer = (f: FormField, over: Partial<ResolveContext> = {}, who: FormFacts = facts): FieldAnswer | null => {
  const full = { ...ctx, ...over };
  const { kind, key } = classifyField(f, { hasLastName: true, company: full.company });
  return resolveField(f, kind, key, who, full);
};
const YN = ["Yes", "No"];

describe("reconhecimento de campos", () => {
  it("reconhece dados de contato em vários idiomas", () => {
    const cases: [string, FieldKind][] = [
      ["First Name *", "firstName"],
      ["Sobrenome (obrigatório)", "lastName"],
      ["Nome completo", "fullName"],
      ["E-mail", "email"],
      ["Confirm your email", "email"],
      ["Celular / WhatsApp", "phone"],
      ["LinkedIn Profile", "linkedin"],
      ["Link do GitHub", "github"],
      ["Portfólio", "portfolio"],
      ["Other website", "website"],
      ["Location (City)", "location"],
      ["Current location ✱", "location"],
      ["Em qual cidade você mora? Cidade e estado", "location"],
      ["What country do you live in?", "country"],
      ["País de residência", "country"],
      ["Current company", "currentCompany"],
      ["Cargo atual", "currentTitle"],
      ["CEP", "postalCode"],
      ["CPF", "document"],
      ["Data de nascimento", "birthDate"],
      ["Vorname", "firstName"],
      ["Nachname", "lastName"],
      ["Apellidos", "lastName"],
      ["Cognome", "lastName"],
    ];
    for (const [label, kind] of cases) expect([label, kindOf(label)]).toEqual([label, kind]);
  });

  it("reconhece as perguntas comuns de triagem", () => {
    const cases: [string, FieldKind][] = [
      ["Are you legally authorized to work in the United States?", "workAuthorization"],
      ["Você tem autorização para trabalhar em Portugal?", "workAuthorization"],
      ["Will you now or in the future require visa sponsorship?", "sponsorship"],
      ["Do you need a visa to work here?", "sponsorship"],
      ["What are your salary expectations?", "salary"],
      ["Qual a sua pretensão salarial?", "salary"],
      ["Gehaltsvorstellung", "salary"],
      ["When can you start?", "startDate"],
      ["Disponibilidade para início", "startDate"],
      ["Are you willing to relocate to Berlin?", "relocation"],
      ["Tem disponibilidade para mudança de cidade?", "relocation"],
      ["How did you initially hear about this job?", "howHeard"],
      ["Como você ficou sabendo desta vaga?", "howHeard"],
      ["How many years of experience do you have with Python?", "experienceYears"],
      ["Quantos anos de experiência você tem?", "experienceYears"],
      ["What is your English level?", "languageLevel"],
      ["Qual o seu nível de inglês?", "languageLevel"],
      ["Are you fluent in Spanish?", "languageLevel"],
      ["Are you at least 18 years old?", "adult"],
      ["Você tem 18 anos ou mais?", "adult"],
      ["Have you ever worked for us before?", "workedHere"],
      ["Você já trabalhou na empresa anteriormente?", "workedHere"],
      ["Are you a former employee?", "workedHere"],
      ["What is your nationality?", "nationality"],
    ];
    for (const [label, kind] of cases) expect([label, kindOf(label)]).toEqual([label, kind]);
  });

  it("não confunde perguntas parecidas", () => {
    expect(kindOf("Emergency contact phone")).toBeNull();
    expect(kindOf("Email of the employee who referred you")).toBeNull();
    expect(kindOf("Do you have at least 18 months of experience in sales?")).not.toBe("adult");
    expect(kindOf("The pay range is $100k. Do you feel comfortable moving forward?", "YES_NO", YN)).toBeNull();
    expect(kindOf("What excites you about this position?")).toBeNull();
    expect(kindOf("Qual sua experiência com marketing digital e campanhas?", "SELECT", ["Pouca", "Muita"])).toBeNull();
  });

  it("ter o documento não é informar o número dele", () => {
    for (const label of ["CPF", "Número da CNH", "Informe o seu RG", "Passport number"]) expect([label, kindOf(label)]).toEqual([label, "document"]);
    for (const label of ["Possui CNH?", "Você tem CNH categoria B?", "Do you have a valid national ID?"]) expect([label, kindOf(label)]).toEqual([label, null]);
  });

  it("“já trabalhou com” não é “já trabalhou aqui”: vale o nome da empresa", () => {
    const at = (label: string, company: string | null) => classifyField(field(label, "YES_NO", YN), { company }).kind;
    expect(at("Você já trabalhou com metodologias ágeis?", "Empresa Exemplo")).toBeNull();
    expect(at("Have you ever worked with Kubernetes?", "Empresa Exemplo")).toBeNull();
    expect(at("Já trabalhou em home office?", "Empresa Exemplo")).toBeNull();
    expect(at("Have you previously worked for Empresa Exemplo?", "Empresa Exemplo")).toBe("workedHere");
    expect(at("Você já trabalhou na Empresa Exemplo?", "Empresa Exemplo")).toBe("workedHere");
    expect(at("Have you previously worked for Empresa Exemplo?", null)).toBeNull();
    expect(at("Have you ever worked for Loja Exemplo?", "Loja Exemplo LTDA")).toBe("workedHere");
    // Querer trabalhar não é ter trabalhado.
    expect(at("Why do you want to work at Empresa Exemplo?", "Empresa Exemplo")).toBeNull();
  });

  it("aceites são reconhecidos em qualquer formato", () => {
    expect(kindOf("I have read and agree to the Privacy Policy.", "SELECT", ["Yes"])).toBe("consent");
    expect(kindOf("Li e aceito os termos de uso", "CHECKBOX")).toBe("consent");
    expect(kindOf("Autorizo o tratamento dos meus dados para fins de recrutamento", "YES_NO", ["Sim", "Não"])).toBe("consent");
    expect(kindOf("Keep my details for future opportunities", "CHECKBOX")).toBe("consent");
    // A opção entrega o aceite, mesmo com uma pergunta neutra; uma opção só é sempre uma declaração.
    expect(kindOf("Background check", "SELECT", ["I acknowledge", "I do not acknowledge"])).toBe("consent");
    expect(kindOf("Horário de trabalho das 9h às 18h", "MULTI_SELECT", ["Confirmo"])).toBe("consent");
    expect(kindOf("Which office?", "CHECKBOX", ["Lisbon"])).toBe("consent");
    expect(kindOf("Which office?", "SELECT", ["Lisbon", "Porto"])).toBeNull();
  });

  it("“País” dentro do bloco do telefone é o código de discagem", () => {
    const options = ["Brazil +55", "Portugal +351"];
    expect(kindOf("Country", "SELECT", options, { section: "Phone" })).toBe("phoneCountry");
    expect(kindOf("País", "SELECT", options, { section: "Número de telefone" })).toBe("phoneCountry");
    expect(kindOf("Country", "SELECT", ["Brazil", "Portugal"], { section: "Personal information" })).toBe("country");
    expect(answer(field("Country", "SELECT", options, { section: "Phone" }))?.values).toEqual(["Brazil +55"]);
  });

  it("arquivos e nomes técnicos dos campos", () => {
    expect(kindOf("Resume/CV", "FILE")).toBe("resume");
    expect(kindOf("Attach", "FILE", [], { name: "cover_letter" })).toBe("coverLetter");
    expect(kindOf("Diploma", "FILE")).toBe("otherFile");
    expect(kindOf("", "TEXT", [], { name: "_systemfield_email" })).toBe("email");
    expect(kindOf("Family", "TEXT", [], { autocomplete: "family-name" })).toBe("lastName");
    expect(classifyField(field("Nome"), { hasLastName: true }).kind).toBe("firstName");
    expect(classifyField(field("Nome"), { hasLastName: false }).kind).toBe("fullName");
  });

  it("a chave da pergunta ignora acento, numeração e marca de obrigatório", () => {
    expect(questionKey("3) Qual é a sua pretensão? *")).toBe(questionKey("Qual e a sua pretensao (obrigatório)"));
  });

  it("assuntos sensíveis, pelo rótulo, pelo bloco ou pelas opções", () => {
    expect(sensitiveFieldTopic(field("Gender"))).toBeTruthy();
    expect(sensitiveFieldTopic(field("Como você se autodeclara?"))).toBeTruthy();
    expect(sensitiveFieldTopic(field("Você é PCD?"))).toBeTruthy();
    expect(sensitiveFieldTopic(field("Veteran Status"))).toBe("serviço militar");
    expect(sensitiveFieldTopic(field("Nome social"))).toBe("nome social");
    expect(sensitiveFieldTopic(field("What is your age range?", "SELECT", ["18-24"], { section: "Demographic survey" }))).toBe("pesquisa de diversidade");
    expect(sensitiveFieldTopic(field("Please select", "SELECT", ["Black", "White", "Prefer not to disclose my race"]))).toBeTruthy();
    expect(sensitiveFieldTopic(field("Cidade"))).toBeNull();
    expect(sensitiveFieldTopic(field("What is your notice period?"))).toBeNull();
  });
});

describe("escolha de opções", () => {
  it("sim e não, mesmo com explicação", () => {
    expect(isYesNo(["Yes", "No", "Prefer not to say"])).toBe(true);
    expect(isYesNo(["Junior", "Pleno"])).toBe(false);
    expect(pickYesNo(["Sim", "Não"], "no")).toBe("Não");
    expect(pickYesNo(["Yes, I am a citizen", "Yes, with a visa", "No"], "yes")).toBeNull();
    expect(pickYesNo(["Yes", "Yes, with a visa", "No"], "yes")).toBe("Yes");
  });
  it("texto igual, contido e países", () => {
    expect(pickOption(["Company Website", "LinkedIn"], ["company website"])).toBe("Company Website");
    expect(pickOption(["Advanced (C1)", "Fluent (C2)"], ["c1"])).toBe("Advanced (C1)");
    expect(pickOption(["Website A", "Website B"], ["website"])).toBeNull();
    expect(pickCountry(["Argentina", "Brazil", "Portugal"], "BR")).toBe("Brazil");
    expect(pickCountry(["Brasil", "Outro"], "BR")).toBe("Brasil");
    expect(pickCountry(["Spain"], "BR")).toBeNull();
  });
  it("faixas numéricas", () => {
    expect(rangeOf("5+ years")).toEqual({ min: 5, max: Infinity });
    expect(rangeOf("Menos de 1 ano")).toEqual({ min: 0, max: 1 });
    expect(rangeOf("Nenhuma")).toEqual({ min: 0, max: 0 });
    const years = ["Less than 1 year", "1-3 years", "3-5 years", "5+ years"];
    expect(pickRange(years, 0.5)).toBe("Less than 1 year");
    expect(pickRange(years, 3)).toBe("3-5 years");
    expect(pickRange(years, 12)).toBe("5+ years");
    expect(pickRange(["Júnior", "Pleno"], 2)).toBeNull();
  });
});

describe("respostas com fatos do perfil", () => {
  it("contato e local", () => {
    expect(answer(field("First Name"))).toMatchObject({ status: "READY", values: ["Ana"] });
    expect(answer(field("Last Name"))).toMatchObject({ values: ["Beatriz Teste"] });
    expect(answer(field("Phone"))).toMatchObject({ values: ["+5511987654321"] });
    expect(answer(field("Current location"))).toMatchObject({ values: ["Campinas, São Paulo, Brazil"] });
    expect(answer(field("Country", "SELECT", ["Brazil", "Portugal"]))).toMatchObject({ values: ["Brazil"] });
    expect(answer(field("UF", "SELECT", ["RJ", "SP"]))).toMatchObject({ values: ["SP"] });
    expect(answer(field("GitHub", "TEXT", [], { required: false }))).toMatchObject({ status: "PERSON", values: [] });
  });

  it("direito de trabalho no país da pergunta ou da vaga", () => {
    // Cidadania italiana: Portugal sem patrocínio.
    expect(answer(field("Are you authorized to work in Portugal?", "YES_NO", YN))).toMatchObject({ status: "READY", values: ["Yes"] });
    expect(answer(field("Will you now or in the future require visa sponsorship?", "YES_NO", YN))).toMatchObject({ status: "READY", values: ["No"] });
    expect(answer(field("Are you authorized to work in the United States?", "YES_NO", YN))).toMatchObject({ status: "REVIEW", values: ["No"] });
    expect(answer(field("Do you require visa sponsorship to work in the United States?", "YES_NO", YN))).toMatchObject({ status: "REVIEW", values: ["Yes"] });
    // "Sem patrocínio" inverte a pergunta.
    expect(answer(field("Can you work in the United States without visa sponsorship?", "YES_NO", YN))).toMatchObject({ values: ["No"] });
    expect(answer(field("Do you have the right to work in the EU?", "YES_NO", YN), { jobCountries: [] })).toMatchObject({ status: "READY", values: ["Yes"] });
    // Mercosul depende de pedir residência: a pessoa responde.
    expect(answer(field("Are you authorized to work in Argentina?", "YES_NO", YN))).toMatchObject({ status: "PERSON" });
    expect(answer(field("Are you authorized to work in the country of this role?", "YES_NO", YN), { jobCountries: [] })).toMatchObject({ status: "PERSON" });
    // Só brasileira: sem direito em Portugal.
    const onlyBr = { ...facts, nationalities: ["BR"], workRights: deriveWorkRights([{ countryCode: "BR" }], []) };
    expect(answer(field("Você tem autorização para trabalhar em Portugal?", "YES_NO", ["Sim", "Não"]), {}, onlyBr)).toMatchObject({ status: "REVIEW", values: ["Não"] });
    // Perfil sem nacionalidade nem autorização: não dá para dizer que não.
    const unknown = { ...facts, nationalities: [], workRights: deriveWorkRights([], []) };
    expect(answer(field("Are you authorized to work in Brazil?", "YES_NO", YN), {}, unknown)).toMatchObject({ status: "PERSON", values: [] });
    expect(answer(field("Do you require visa sponsorship?", "YES_NO", YN), {}, unknown)).toMatchObject({ status: "PERSON", values: [] });
    // Estrangeira que mora no Brasil: tem alguma autorização, só não está no perfil.
    const resident = { ...facts, nationalities: ["US"], workRights: deriveWorkRights([{ countryCode: "US" }], []) };
    expect(answer(field("Are you authorized to work in Brazil?", "YES_NO", YN), {}, resident)).toMatchObject({ status: "PERSON", values: [] });
    // "Eu" em português não é União Europeia.
    expect(answer(field("Eu tenho autorização para trabalhar nesta vaga", "YES_NO", ["Sim", "Não"]), { jobCountries: ["US"] })).toMatchObject({ values: ["Não"] });
  });

  it("anos de experiência pelas datas, sem contar voluntariado nem inventar", () => {
    const years = ["Less than 1 year", "1-3 years", "3-5 years", "5+ years"];
    // Python: 2022-01 a 2023-06 e 2024-01 até hoje = 4 anos e meio.
    expect(answer(field("How many years of experience do you have with Python?", "SELECT", years))).toMatchObject({ status: "REVIEW", values: ["3-5 years"] });
    expect(answer(field("How many years of experience with React Native?", "NUMBER"))).toMatchObject({ status: "REVIEW", values: ["3"] });
    expect(answer(field("Quantos anos de experiência profissional você tem?"), { lang: "pt" })).toMatchObject({ values: ["4 anos"] });
    expect(answer(field("How many years of experience with Excel?", "NUMBER"))).toBeNull();
    expect(answer(field("How many years of experience in product management?", "NUMBER"))).toBeNull();
    expect(answer(field("How many years of relevant experience do you have?", "NUMBER"))).toBeNull();
  });

  it("idiomas sem exagerar o nível", () => {
    const levels = ["Basic", "Intermediate", "Advanced", "Fluent", "Native"];
    expect(answer(field("What is your English level?", "SELECT", levels))).toMatchObject({ status: "REVIEW", values: ["Advanced"] });
    expect(answer(field("What is your Spanish level?", "SELECT", levels))).toMatchObject({ values: ["Intermediate"] });
    expect(answer(field("Are you fluent in English?", "YES_NO", YN))).toMatchObject({ status: "READY", values: ["Yes"] });
    expect(answer(field("Are you fluent in Spanish?", "YES_NO", YN))).toMatchObject({ status: "PERSON" });
    expect(answer(field("Are you fluent in German?", "YES_NO", YN))).toMatchObject({ status: "REVIEW", values: ["No"] });
    // Cidadania italiana não vira domínio de italiano.
    expect(answer(field("What is your Italian level?", "SELECT", levels))).toMatchObject({ status: "PERSON", values: [] });
  });

  it("salário, início, mudança e como soube", () => {
    expect(answer(field("What are your salary expectations?"))).toMatchObject({ status: "REVIEW", values: ["BRL 6,000 – 8,000 per month"] });
    expect(answer(field("Pretensão salarial"), { lang: "pt" })?.values[0]).toBe("BRL 6.000 – 8.000 por mês");
    expect(answer(field("Expected annual salary", "NUMBER"))).toMatchObject({ status: "PERSON" });
    expect(answer(field("When can you start?"))).toMatchObject({ status: "READY", values: ["Immediately"] });
    expect(answer(field("Start date", "DATE"))).toMatchObject({ status: "REVIEW", values: ["2026-12-22"] });
    expect(answer(field("Are you willing to relocate?", "YES_NO", YN))).toMatchObject({ status: "READY", values: ["Yes"] });
    expect(answer(field("Are you willing to relocate?", "YES_NO", YN), { jobCountries: ["JP"] })).toMatchObject({ status: "PERSON" });
    expect(answer(field("How did you hear about us?", "SELECT", ["LinkedIn", "Company careers page", "Other"]))).toMatchObject({ values: ["Company careers page"] });
    expect(answer(field("How did you hear about us?", "SELECT", ["Friend", "Other"]))).toMatchObject({ values: ["Other"] });
    expect(answer(field("Have you previously worked for Empresa Exemplo?", "YES_NO", YN))).toMatchObject({ status: "REVIEW", values: ["No"] });
    expect(answer(field("Have you ever worked for Loja Exemplo?", "YES_NO", YN), { company: "Loja Exemplo LTDA" })).toMatchObject({ values: ["Yes"] });
  });

  it("aceites, documentos e dados sensíveis ficam sempre com a pessoa", () => {
    expect(answer(field("I agree to the terms", "CHECKBOX"))).toMatchObject({ status: "PAGE", values: [] });
    expect(answer(field("CPF"))).toMatchObject({ status: "PAGE", values: [] });
    expect(answer(field("CEP"))).toMatchObject({ status: "PAGE", values: [] });
    expect(answer(field("Gender", "SELECT", ["Male", "Female"]))).toMatchObject({ status: "SENSITIVE", values: [] });
    expect(answer(field("I am at least 18 years old", "CHECKBOX"))).toMatchObject({ status: "PAGE" });
  });

  it("menores: só o necessário", () => {
    const teen = { ...facts, isMinor: true, age: 16, birthDate: day("2010-05-10") };
    expect(answer(field("Address", "TEXT", [], { required: false }), {}, teen)).toMatchObject({ status: "PERSON", values: [] });
    expect(answer(field("Address"), {}, teen)).toMatchObject({ status: "READY" });
    expect(answer(field("Are you at least 18 years old?", "YES_NO", YN), {}, teen)).toMatchObject({ status: "REVIEW", values: ["No"] });
  });

  it("idioma de resposta", () => {
    expect(formLang("pt-BR")).toBe("pt");
    expect(formLang("nl")).toBe("en");
    expect(formLang(null)).toBe("en");
  });
});

describe("formulário do Greenhouse", () => {
  const fields = parseGreenhouseForm(JSON.parse(readFileSync(path.join(__dirname, "../fixtures/applications/greenhouse-questions.json"), "utf8")));
  const byId = (id: string) => fields.find((f) => f.id === id)!;

  it("lê perguntas, opções e obrigatoriedade, sem campos ocultos nem texto alternativo do arquivo", () => {
    expect(fields.map((f) => f.id)).not.toContain("resume_text");
    expect(fields.map((f) => f.id)).not.toContain("latitude");
    expect(byId("resume")).toMatchObject({ type: "FILE", required: true });
    expect(byId("question_104")).toMatchObject({ type: "YES_NO", options: ["Yes", "No"] });
    expect(byId("question_110")).toMatchObject({ type: "MULTI_SELECT", required: false });
    expect(byId("location")).toMatchObject({ type: "TEXT", label: "Location" });
  });

  it("responde o que o perfil sabe e deixa o resto", () => {
    const result = Object.fromEntries(fields.map((f) => [f.id, answer(f)]));
    expect(result.question_103).toMatchObject({ values: ["Yes"], status: "READY" });
    expect(result.question_104).toMatchObject({ values: ["No"], status: "READY" });
    expect(result.question_105).toMatchObject({ values: ["3-5 years"], status: "REVIEW" });
    expect(result.question_106).toMatchObject({ values: ["Company careers page"] });
    expect(result.question_107).toMatchObject({ values: ["Advanced"] });
    expect(result.question_109).toMatchObject({ status: "PAGE" });
    expect(result.question_102).toBeNull();
    expect(result.question_110).toBeNull();
    expect(result.gender).toMatchObject({ status: "SENSITIVE" });
    expect(result.veteran_status).toMatchObject({ status: "SENSITIVE" });
    expect(result.demographic_130).toMatchObject({ status: "SENSITIVE" });
  });

  it("resposta inesperada não quebra", () => {
    expect(parseGreenhouseForm(null)).toEqual([]);
    expect(parseGreenhouseForm({ questions: [{ label: null, fields: [{}] }] })).toEqual([]);
  });
});
