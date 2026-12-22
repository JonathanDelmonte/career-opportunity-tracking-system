import { describe, expect, it } from "vitest";
import { CATEGORY_OPTIONS, categoryFromSlug, categorySlug, classifyEvent, cleanCategories, EVENT_CATEGORIES } from "@/modules/events/categories";
import { detectAudience, detectFree, detectMinAge, detectPrice, detectRequirements, parseAmount, writtenPrices } from "@/modules/events/facts";
import { eventTitleKey, guessFormat, normalizeEvent, statusInTitle, type NormalizeOptions } from "@/modules/events/normalize";
import { cityLabel, englishCityName, findCity, fullPlace, isMajorCity, parseCityFilter, placeLabel, resolvePlace } from "@/modules/events/places";
import type { NormalizedEvent, RawEvent } from "@/modules/events/types";

const NOW = new Date("2026-12-22T12:00:00Z");

function norm(raw: Partial<RawEvent>, opts: NormalizeOptions = {}): NormalizedEvent {
  const e = normalizeEvent("manual", { externalId: "1", title: "Evento de teste", start: { date: "2027-03-16" }, ...raw }, { now: NOW, ...opts });
  if (!e) throw new Error("evento descartado");
  return e;
}

describe("categorias", () => {
  it("têm endereço próprio, sem repetição, e as opções dos formulários cobrem todas", () => {
    expect(new Set(EVENT_CATEGORIES.map(categorySlug)).size).toBe(EVENT_CATEGORIES.length);
    for (const c of EVENT_CATEGORIES) expect(categoryFromSlug(categorySlug(c))).toBe(c);
    expect(categoryFromSlug("culinaria")).toBeNull();
    expect([...CATEGORY_OPTIONS.themes, ...CATEGORY_OPTIONS.types].map((o) => o.value).sort()).toEqual([...EVENT_CATEGORIES].sort());
    expect(cleanCategories(["CONFERENCE", "INVENTADA", "AI", "AI"])).toEqual(["AI", "CONFERENCE"]);
  });

  it.each([
    ["Workshop gratuito de Inteligência Artificial", ["TECHNOLOGY", "AI", "WORKSHOP"]],
    ["Feira do Empreendedor 2027", ["ENTREPRENEURSHIP", "TRADE_FAIR"]],
    ["Meetup de React em Lisboa", ["TECHNOLOGY", "SOFTWARE", "NETWORKING"]],
    ["Semana Acadêmica de Engenharia de Software", ["TECHNOLOGY", "SOFTWARE", "CONFERENCE", "UNIVERSITY"]],
    ["Demo Day da aceleradora", ["ENTREPRENEURSHIP", "STARTUPS"]],
    ["Salon de l'emploi et de la formation", ["EDUCATION", "CAREER", "TRADE_FAIR"]],
    ["Oficina de fotografia com celular", ["AUDIOVISUAL", "WORKSHOP"]],
    ["Finanças pessoais para jovens", ["FINANCE"]],
    ["Congresso Brasileiro de Química", ["SCIENCE", "CONFERENCE"]],
  ])("pelo título: %s", (title, expected) => {
    expect(classifyEvent({ title }).sort()).toEqual([...expected].sort());
  });

  it("não se deixa enganar por palavras parecidas", () => {
    // "Ia" do verbo ir não é a sigla IA, e sexta-feira não é feira.
    expect(classifyEvent({ title: "Ia ao parque na sexta-feira" })).toEqual([]);
    expect(classifyEvent({ title: "Yoga na Feira de Santana" })).toEqual([]);
    // Ciência de dados é tecnologia, não ciência; machine learning não é educação.
    expect(classifyEvent({ title: "Women in Data Science" })).toEqual(["TECHNOLOGY"]);
    expect(classifyEvent({ title: "Machine Learning na prática" })).toEqual(["TECHNOLOGY", "AI"]);
    expect(classifyEvent({ title: "Prompt engineering" })).not.toContain("ENGINEERING");
  });

  it("na descrição, uma menção solta não basta", () => {
    expect(classifyEvent({ title: "Encontro de sábado", description: "No fim, uma conversa sobre marketing." })).toEqual([]);
    expect(classifyEvent({ title: "Encontro de sábado", description: "Falaremos de marketing, branding e SEO." })).toEqual(["MARKETING"]);
    expect(classifyEvent({ title: "Noite aberta", organizer: "Universidade Federal de Juiz de Fora" })).toEqual(["UNIVERSITY"]);
  });
});

describe("lugares", () => {
  it("reconhece a cidade em qualquer idioma, com a mesma chave", () => {
    for (const name of ["Lisboa", "Lisbon", "Lisbonne", "LISBOA"]) expect(findCity(name)).toMatchObject({ key: "lisboa", name: "Lisboa", country: "PT", timeZone: "Europe/Lisbon" });
    expect(findCity("Milano")?.key).toBe(findCity("Milan")?.key);
    expect(findCity("Cidade Inexistente")).toBeNull();
    expect(englishCityName("Milão", "IT")).toBe("Milan");
    expect(englishCityName("Porto", "PT")).toBe("Porto");
  });

  it("distingue homônimos pelo país e pelo estado", () => {
    expect(findCity("Belém")).toMatchObject({ region: "PA" });
    // Existe em mais de um estado: sem o estado, vale para todos.
    expect(findCity("Santa Luzia", { country: "BR" })).toMatchObject({ region: null });
    expect(findCity("Santa Luzia", { country: "BR", region: "MG" })).toMatchObject({ region: "MG", timeZone: "America/Sao_Paulo" });
    expect(isMajorCity("Curitiba")).toBe(true);
    expect(isMajorCity("Juiz de Fora")).toBe(false);
  });

  it("lê o filtro de cidade e devolve o mesmo texto", () => {
    expect(parseCityFilter("juiz de fora")).toEqual({ key: "juiz de fora", name: "Juiz de Fora", country: "BR", region: "MG" });
    expect(parseCityFilter("Santa Luzia, PB")).toMatchObject({ region: "PB" });
    expect(parseCityFilter("Lisbon, Portugal")).toMatchObject({ key: "lisboa", country: "PT" });
    expect(parseCityFilter("Vila Fictícia, Itália")).toEqual({ key: "vila ficticia", name: "Vila Fictícia", country: "IT", region: null });
    expect(parseCityFilter("  ")).toBeNull();
    for (const label of ["Juiz de Fora, MG", "Lisboa", "Santa Luzia, PB"]) expect(cityLabel(parseCityFilter(label)!)).toBe(label);
  });

  it("separa cidade, estado e país escritos no mesmo campo", () => {
    expect(resolvePlace({ city: "Vitória, ES" })).toMatchObject({ city: "Vitória", region: "ES", countryCode: "BR", timeZone: "America/Sao_Paulo" });
    expect(resolvePlace({ city: "Manaus" })).toMatchObject({ region: "AM", timeZone: "America/Manaus" });
    expect(resolvePlace({ city: "São Paulo · Frei Caneca", country: "Brazil" })).toMatchObject({ city: "São Paulo", venueHint: "Frei Caneca" });
    expect(resolvePlace({ city: "75011 Paris", country: "France" })).toMatchObject({ city: "Paris", countryCode: "FR", timeZone: "Europe/Paris" });
    expect(resolvePlace({ city: "BOULOGNE-BILLANCOURT", country: "FR" })).toMatchObject({ city: "Boulogne-Billancourt" });
    expect(resolvePlace({ country: "Portugal" })).toMatchObject({ city: null, countryCode: "PT", timeZone: "Europe/Lisbon" });
  });

  it("escreve o lugar sem repetir partes", () => {
    expect(placeLabel({ city: "Juiz de Fora", region: "MG", countryCode: "BR" })).toBe("Juiz de Fora, MG");
    expect(placeLabel({ city: null, region: "MG", countryCode: "BR" })).toBe("Minas Gerais, Brasil");
    expect(placeLabel({ city: "Luxemburgo", countryCode: "LU" })).toBe("Luxemburgo");
    expect(placeLabel({ city: null, countryCode: null })).toBe("");
    expect(fullPlace({ venue: "Espaço Um", address: "Rua Exemplo, 100", city: "Juiz de Fora", region: "MG", countryCode: "BR" })).toBe("Espaço Um, Rua Exemplo, 100, Juiz de Fora, MG");
    expect(fullPlace({ venue: "LX Factory", address: "LX Factory, Rua Exemplo 103, 1300 Lisboa", city: "Lisboa", countryCode: "PT" })).toBe("LX Factory, Rua Exemplo 103, 1300 Lisboa");
    expect(fullPlace({ venue: null, address: null, city: null, countryCode: null })).toBeNull();
  });
});

describe("fatos escritos no anúncio", () => {
  it.each([
    ["Evento para maiores de 18 anos.", 18],
    ["A partir de 16 anos", 16],
    ["Classificação indicativa: 14 anos", 14],
    ["Ages 18 and over", 18],
    ["You must be at least 21 years old", 21],
    ["Festa (18+)", 18],
    ["À partir de 14 ans", 14],
    ["40+ speakers e 18+ palestras", null],
    ["Mais de 18 países", null],
    ["Há 16 anos no mercado", null],
  ])("idade mínima: %s", (text, expected) => {
    expect(detectMinAge(text)).toBe(expected);
  });

  it.each([
    ["Entrada gratuita, com inscrição", true],
    ["Workshop is free", null],
    ["Free admission for everyone", true],
    ["Entrée libre et gratuite", true],
    ["Gratuit", true],
    ["Estacionamento e free coffee", null],
    ["Gratuito para associados", null],
    ["Inscrições abertas", null],
  ])("gratuidade: %s", (text, expected) => {
    expect(detectFree(text)).toBe(expected);
  });

  it("lê valores no formato brasileiro e no inglês", () => {
    expect(parseAmount("R$ 1.250,00")).toBe(1250);
    expect(parseAmount("1,250.00")).toBe(1250);
    expect(parseAmount("12,50")).toBe(12.5);
    expect(parseAmount("a definir")).toBeNull();
    expect(detectPrice("Ingressos a R$ 89,90 (lote 1)")).toMatchObject({ min: 89.9, currency: "BRL" });
    expect(writtenPrices("Estudantes: 10 €, profissionais: € 25").map((p) => [p.min, p.currency])).toEqual([[10, "EUR"], [25, "EUR"]]);
    expect(writtenPrices("São 300 vagas e 12 palestras")).toEqual([]);
  });

  it("acha público e requisitos pelos rótulos", () => {
    const text = "Sobre\nUm dia de prática.\n\nPúblico-alvo: estudantes e iniciantes\n\nPré-requisitos:\n- Notebook próprio\n- Conta no GitHub\n\nLocal: auditório";
    expect(detectAudience(text)).toBe("estudantes e iniciantes");
    expect(detectRequirements(text)).toBe("Notebook próprio; Conta no GitHub");
    expect(detectAudience("Venha conhecer o público do evento.")).toBeNull();
  });
});

describe("normalização", () => {
  it("resolve o fuso pelo lugar e mantém as datas de dia inteiro como datas", () => {
    const local = norm({ start: { local: "2027-01-30T19:00" }, city: "Manaus", country: "BR" });
    expect(local.startsAt.toISOString()).toBe("2027-01-30T23:00:00.000Z");
    expect(local).toMatchObject({ timeZone: "America/Manaus", allDay: false, cityKey: "manaus" });

    const days = norm({ start: { date: "2027-03-16" }, end: { date: "2027-03-18" }, city: "Paris", country: "FR" });
    expect(days).toMatchObject({ allDay: true, timeZone: "Europe/Paris" });
    expect(days.startsAt.toISOString()).toBe("2027-03-16T00:00:00.000Z");
    // Vale até a meia-noite do último dia em Paris.
    expect(days.lastsUntil.toISOString()).toBe("2027-03-18T23:00:00.000Z");
  });

  it("diz o que falta para o evento contar como confirmado", () => {
    expect(norm({}).missing).toEqual(["time", "place", "link"]);
    // Um congresso de vários dias não tem um horário só.
    expect(norm({ end: { date: "2027-03-18" }, city: "Lisboa", url: "https://exemplo.com" }).missing).toEqual([]);
    expect(norm({ start: { local: "2027-03-16T10:00" }, format: "ONLINE", url: "https://exemplo.com" }).missing).toEqual([]);
    expect(norm({ start: { local: "2027-03-16T10:00" }, format: "ONLINE", url: "https://exemplo.com", tentative: true }, { needsCheck: true }).missing).toEqual(["tentative", "check"]);
  });

  it("recusa o que não é evento e corrige datas trocadas", () => {
    expect(normalizeEvent("manual", { externalId: "1", title: "  ", start: { date: "2027-03-16" } }, { now: NOW })).toBeNull();
    expect(normalizeEvent("manual", { externalId: "1", title: "Sem data", start: { date: "2027-02-31" } }, { now: NOW })).toBeNull();
    expect(normalizeEvent("manual", { externalId: "1", title: "Daqui a dez anos", start: { date: "2036-01-01" } }, { now: NOW })).toBeNull();
    expect(norm({ end: { date: "2027-03-10" } }).endsAt).toBeNull();
    // Início com hora e fim só com o dia: o dia do fim não diz a que horas acaba.
    expect(norm({ start: { local: "2027-03-16T10:00" }, end: { date: "2027-03-16" } }).endsAt).toBeNull();
  });

  it("completa com o que está escrito, sem inventar", () => {
    const e = norm({ description: "<p>Entrada gratuita.</p><p>Classificação: 16 anos</p>", tags: ["design-thinking"] });
    expect(e).toMatchObject({ isFree: true, minAge: 16, description: "Entrada gratuita.\n\nClassificação: 16 anos" });
    expect(e.categories).toContain("INNOVATION");
    expect(norm({ priceText: "R$ 50" })).toMatchObject({ isFree: false, priceMin: 50, priceCurrency: "BRL" });
    expect(norm({ priceMin: 0 }).isFree).toBe(true);
    expect(norm({}).isFree).toBeNull();
    // Preenchido pela pessoa: um campo vazio continua vazio.
    expect(norm({ description: "Entrada gratuita para maiores de 16 anos." }, { asGiven: true })).toMatchObject({ isFree: null, minAge: null });
  });

  it("entende o formato e a situação escritos no título", () => {
    expect(guessFormat("Webinar de finanças", null)).toBe("ONLINE");
    expect(guessFormat("Congresso híbrido de design", "Lisboa")).toBe("HYBRID");
    expect(guessFormat("Congresso de design", "Lisboa")).toBeNull();
    expect(guessFormat("Encontro de Python (Presencial)", null)).toBe("ONSITE");
    expect(guessFormat("Oficina presencial/online", null)).toBe("HYBRID");
    expect(guessFormat("Curso não presencial", null)).toBeNull();
    expect(statusInTitle("CANCELADO: Meetup de dados")).toBe("CANCELLED");
    expect(statusInTitle("[Adiado] Congresso")).toBe("POSTPONED");
    expect(statusInTitle("Como lidar com um voo cancelado")).toBeNull();
    expect(norm({ title: "Cancelled - Data night" }).status).toBe("CANCELLED");
  });

  it("reconhece o mesmo evento escrito de jeitos diferentes", () => {
    const pairs = [
      ["4ª Semana de Dados 2027", "Semana de Dados"],
      ["10º Congresso de Marketing", "Congresso de Marketing"],
      ["The 12th Annual JavaScript Conference '27", "JavaScript Conference"],
      ["3e édition Salon de l'emploi", "Salon de l'emploi"],
    ];
    for (const [a, b] of pairs) expect(eventTitleKey(a!)).toBe(eventTitleKey(b!));
    expect(eventTitleKey("The Summit 2027")).toBe("the summit");
    expect(eventTitleKey("DevOpsDays Lisboa")).not.toBe(eventTitleKey("DevOpsDays Porto"));

    const a = norm({ title: "JSConf 2027", city: "Lisbon", country: "Portugal", url: "https://www.jsconf.example/2027/?utm_source=x" });
    const b = norm({ title: "JSConf", city: "Lisboa", country: "PT", url: "http://jsconf.example/2027" });
    expect(a.dedupKey).toBe(b.dedupKey);
    expect(a.urlKey).toBe(b.urlKey);
    expect(norm({ title: "JSConf", city: "Porto", country: "PT" }).dedupKey).not.toBe(b.dedupKey);
  });
});
