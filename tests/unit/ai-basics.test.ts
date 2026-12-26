import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  PROVIDER_INFO,
  costMicroUsd,
  estimateTaskCost,
  formatUsd,
  maxPriceOf,
  priceOf,
  supportsRefusalFallback,
} from "@/modules/ai/catalog";
import { hideHome, makeRedactor, restoreMarkers } from "@/modules/ai/privacy";
import { parseStructured, portableSchema } from "@/modules/ai/schema";
import { sensitiveTopic } from "@/modules/ai/sensitive";
import { AiProviderError } from "@/modules/ai/types";

describe("esquema portátil das respostas", () => {
  const Schema = z.object({
    title: z.string().max(10).describe("Título"),
    items: z.array(z.object({ format: z.string(), n: z.number().int().min(0) })).max(3),
    kind: z.enum(["a", "b"]),
  });

  it("todos os campos obrigatórios, sem extras nem limites", () => {
    const s = portableSchema(Schema);
    expect(s.required).toEqual(["title", "items", "kind"]);
    expect(s.additionalProperties).toBe(false);
    const props = s.properties as Record<string, Record<string, unknown>>;
    expect(props.title).toEqual({ type: "string", description: "Título" });
    const item = props.items!.items as Record<string, unknown>;
    expect(item.required).toEqual(["format", "n"]);
    // Um campo chamado "format" continua: só a palavra-chave de esquema sai.
    expect((item.properties as Record<string, unknown>).format).toEqual({ type: "string" });
    expect(JSON.stringify(s)).not.toMatch(/maxLength|maxItems|minimum|\$schema/);
  });

  it("lê JSON, mesmo em bloco de código, e valida no esquema", () => {
    expect(parseStructured('```json\n{"title":"Oi","items":[],"kind":"a"}\n```', Schema).title).toBe("Oi");
  });

  it("recusa o que não for JSON válido ou estiver fora do formato", () => {
    const kind = (text: string) => {
      try {
        parseStructured(text, Schema);
        return null;
      } catch (err) {
        return err instanceof AiProviderError ? err.kind : "outro";
      }
    };
    expect(kind("não é json")).toBe("invalid_output");
    expect(kind('{"title":"Oi","items":[],"kind":"c"}')).toBe("invalid_output");
    expect(kind('{"title":"Título longo demais","items":[],"kind":"a"}')).toBe("invalid_output");
  });
});

describe("dados pessoais nunca saem nos textos livres", () => {
  const redact = makeRedactor({
    fullName: "Ana Beatriz Souza",
    preferredName: "Ana Beatriz",
    contactEmail: "ana@example.com",
    phone: "(31) 99999-0000",
    address: "Rua das Flores, 100",
    birthDate: new Date("2009-05-04T00:00:00Z"),
    urls: ["https://www.linkedin.com/in/ana-exemplo", "https://ana.dev"],
  });

  it("troca nome, contatos, documentos, links e data de nascimento por marcadores", () => {
    expect(redact("Ana Beatriz Souza criou o site ana.dev")).toBe("[nome] criou o site [link]");
    expect(redact("Ana Beatriz liderou o grêmio")).toBe("[nome] liderou o grêmio");
    expect(redact("Contato: ana@example.com, (31) 99999-0000, CPF 123.456.789-09")).toBe("Contato: [e-mail], [telefone], CPF [documento]");
    expect(redact("Moro na Rua das Flores, 100")).toBe("Moro na [endereço]");
    expect(redact("Perfis: linkedin.com/in/ana-exemplo e github.com/qualquer")).toBe("Perfis: [link] e [link]");
    expect(redact("Nasci em 04/05/2009")).toBe("Nasci em [data]");
    // Em minúsculas também, menos quando o nome é uma palavra comum.
    expect(makeRedactor({ preferredName: "Jonas" })("meu nome é jonas")).toBe("meu nome é [nome]");
    expect(makeRedactor({ preferredName: "Marcos" })("Marcos definiu os marcos do projeto. MARCOS")).toBe("[nome] definiu os marcos do projeto. [nome]");
  });

  it("não confunde anos, porcentagens e períodos com dados pessoais", () => {
    const text = "Formação prevista para 2027; 30% mais rápido; 2023-2024; 120 horas";
    expect(redact(text)).toBe(text);
  });

  it("esconde a idade exata, sem confundir com tempo de trabalho", () => {
    const born = (age: number) => new Date(Date.now() - (age * 365.25 + 40) * 86_400_000);
    const teen = makeRedactor({ birthDate: born(16) });
    expect(teen("Primeiro emprego para estudante de 16 anos")).toBe("Primeiro emprego para estudante de [idade]");
    expect(teen("16 anos de idade, 16-year-old, idade: 16")).toBe("[idade], [idade], [idade]");
    expect(teen("Turma de 2016, 16 projetos, 116 anos e 6 anos")).toBe("Turma de 2016, 16 projetos, 116 anos e 6 anos");
    const adult = makeRedactor({ birthDate: born(30) });
    expect(adult("Tenho 30 anos")).toBe("Tenho [idade]");
    const career = "30 anos de mercado, há 30 anos na área, mais de 30 anos, 30 years of experience";
    expect(adult(career)).toBe(career);
  });

  it("numa operação, esconde também a cidade e o estado da pessoa", () => {
    const home = { city: "Juiz de Fora", state: "MG" };
    expect(hideHome("Estágio em Juiz de Fora/MG ou remoto", home)).toBe("Estágio em [lugar]/[lugar] ou remoto");
    expect(hideHome("Vagas em Minas Gerais", home)).toBe("Vagas em [lugar]");
    // A sigla solta e a palavra parecida continuam.
    expect(hideHome("GO Developer em Goiânia (GO)", { city: "Goiânia", state: "GO" })).toBe("GO Developer em [lugar] ([lugar])");
    expect(hideHome("Estágio para estudantes", { city: "Belém", state: "PA" })).toBe("Estágio para estudantes");
    expect(hideHome("Vagas em Portugal", null)).toBe("Vagas em Portugal");
  });

  it("na volta, o nome é posto pelo código e os outros marcadores somem", () => {
    expect(restoreMarkers("Atenciosamente, [nome]", "Ana Beatriz")).toBe("Atenciosamente, Ana Beatriz");
    expect(restoreMarkers("Meu e-mail é [e-mail] .", null)).toBe("Meu e-mail é.");
    expect(restoreMarkers("Estudante de [idade], com projetos", null)).toBe("Estudante, com projetos");
  });
});

describe("perguntas sensíveis", () => {
  it("reconhece os assuntos que a IA nunca responde", () => {
    expect(sensitiveTopic("Qual é a sua raça/cor?")).toBe("raça, cor ou etnia");
    expect(sensitiveTopic("Você é uma pessoa com deficiência (PcD)?")).toBe("deficiência ou saúde");
    expect(sensitiveTopic("Qual o seu gênero?")).toBe("gênero ou orientação sexual");
    expect(sensitiveTopic("Qual o seu estado civil?")).toBe("vida familiar");
    expect(sensitiveTopic("Do you have a disability?")).toBe("deficiência ou saúde");
  });

  it("deixa passar as perguntas comuns de candidatura", () => {
    for (const q of [
      "Qual a sua pretensão salarial?",
      "Por que você quer trabalhar conosco?",
      "Em qual cidade você mora?",
      "Você tem disponibilidade para viajar?",
      "Conte sobre um projeto de que você se orgulha.",
    ])
      expect(sensitiveTopic(q)).toBeNull();
  });
});

describe("catálogo e custos", () => {
  it("calcula o custo em micro-dólares pelo preço do modelo", () => {
    const opus = priceOf("anthropic", "claude-opus-5-5")!;
    expect(opus).toEqual({ input: 4, output: 20 });
    expect(costMicroUsd(opus, 1_000_000, 0)).toBe(4_000_000);
    expect(estimateTaskCost(opus, "analysis")).toBe(4 * 4_000 + 20 * 3_000);
    expect(priceOf("anthropic", "claude-opus-5-5-20261101")).toEqual(opus);
    expect(priceOf("groq", "openai/gpt-oss-120b")).toEqual({ input: 0.33, output: 0.71 });
    expect(priceOf("openrouter", "qualquer/modelo")).toBeNull();
    expect(estimateTaskCost(null, "terms")).toBeNull();
  });

  it("sem preço conhecido, a reserva usa o preço mais alto", () => {
    expect(maxPriceOf("anthropic")).toEqual({ input: 5, output: 25 });
    expect(maxPriceOf("openrouter")).toEqual({ input: 10, output: 50 });
  });

  it("o padrão da Anthropic é o Opus mais novo, e a alternativa em recusas só vale onde é aceita", () => {
    const { defaultModel, models } = PROVIDER_INFO.anthropic;
    expect(defaultModel).toBe("claude-opus-5-6");
    expect(models.filter((m) => supportsRefusalFallback(m.id)).map((m) => m.id)).toEqual(models.filter((m) => !m.id.includes("haiku")).map((m) => m.id));
    expect(supportsRefusalFallback("claude-haiku-5-5")).toBe(false);
  });

  it("todo provedor diz quanto custa, o que faz com os dados e como achar a chave", () => {
    for (const [provider, info] of Object.entries(PROVIDER_INFO)) {
      for (const text of [info.label, info.short, info.dataPolicy, info.billing, info.keyHint]) expect(text.length, provider).toBeGreaterThan(3);
      // O modelo padrão está na lista, e todo modelo da lista tem preço (sem ele, a reserva do limite falharia).
      if (info.models.length) expect(info.models.map((m) => m.id)).toContain(info.defaultModel);
      for (const m of info.models) expect(m.input > 0 && m.output > 0, m.id).toBe(true);
      for (const url of [info.keysUrl, info.pricingUrl, info.dataPolicyUrl]) if (provider !== "compatible") expect(url).toMatch(/^https:\/\//);
    }
  });

  it("formata valores pequenos com casas suficientes", () => {
    expect(formatUsd(0)).toBe("US$ 0,00");
    expect(formatUsd(1_234)).toBe("US$ 0,0012");
    expect(formatUsd(76_000)).toBe("US$ 0,076");
    expect(formatUsd(5_000_000)).toBe("US$ 5,00");
  });

  it("reconhece o formato das chaves de cada provedor", () => {
    expect(PROVIDER_INFO.groq.keyPattern.test(`gsk_${"a".repeat(40)}`)).toBe(true);
    expect(PROVIDER_INFO.anthropic.keyPattern.test(`sk-ant-api03-${"b".repeat(40)}`)).toBe(true);
    expect(PROVIDER_INFO.openrouter.keyPattern.test(`sk-or-v1-${"c".repeat(40)}`)).toBe(true);
    expect(PROVIDER_INFO.groq.keyPattern.test("chave errada")).toBe(false);
  });
});
