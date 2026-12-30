import { describe, expect, it } from "vitest";
import { checkPublicUrl, isBlockedAddress, SafeFetchError } from "@/lib/safe-fetch";
import { LEGAL } from "@/modules/eligibility/legal";
import { contextKey, evaluatePostingEligibility, evaluationKey, evaluationPrefix, type PostingEligibilityInput, type ProfileEligibilityContext } from "@/modules/eligibility/posting";
import type { Studies } from "@/modules/eligibility/studies";
import { deriveWorkRights } from "@/modules/eligibility/work-rights";
import { formatDay, formatDeadline } from "@/lib/dates";
import { cleanJobUrl } from "@/modules/opportunities/link";
import { noFetchSite } from "@/modules/opportunities/no-fetch";
import { extractJobPosting } from "@/modules/opportunities/jsonld";
import { matchPosting, prepareCriteria, type PostingForMatch, type SearchCriteria } from "@/modules/search/matching";
import { jobPlaceLabel, readJobPlace } from "@/modules/search/places";

// Perfis e vagas fictícios.

/** Cursando o ensino médio. */
const HIGH_SCHOOL: Studies = { current: ["MEDIO"], done: "FUNDAMENTAL" };

function profile(over: Partial<Omit<ProfileEligibilityContext, "key" | "rights">> & { nationalities?: string[] } = {}): ProfileEligibilityContext {
  const { nationalities = ["BR"], ...rest } = over;
  const base = {
    age: 30,
    studies: { current: [], done: "GRADUACAO" } as Studies,
    residence: "BR",
    rights: deriveWorkRights(nationalities.map((countryCode) => ({ countryCode }))),
    languages: { pt: "NATIVE" as const },
    ...rest,
  };
  return { ...base, key: contextKey(base) };
}

function job(over: Partial<PostingEligibilityInput> = {}): PostingEligibilityInput {
  return { category: "EMPLOYMENT", workMode: "ONSITE", countryCodes: ["BR"], remoteScope: [], language: "pt", requiredLanguages: [], restrictions: [], schooling: [], visaSponsorship: null, ...over };
}

describe("elegibilidade por vaga", () => {
  it("adulto, vaga presencial no país de residência e no idioma nativo: sem impedimento", () => {
    const r = evaluatePostingEligibility(job(), profile());
    expect(r.status).toBe("ELIGIBLE");
    expect(r.summary).toBe("Nenhum impedimento identificado.");
  });

  it("menor de idade: trabalho noturno, atividade perigosa, maioridade e CNH são impedimentos, com a base legal", () => {
    const teen = profile({ age: 16, studies: HIGH_SCHOOL });
    const r = evaluatePostingEligibility(job({ restrictions: ["NIGHT", "HAZARD", "ADULT_ONLY", "DRIVING"] }), teen);
    expect(r.status).toBe("INELIGIBLE");
    const byTitle = Object.fromEntries(r.checks.map((c) => [c.title, c]));
    expect(byTitle["Trabalho noturno"]?.legalBasis).toContain(LEGAL.CF_7_XXXIII);
    expect(byTitle["Atividade perigosa ou insalubre"]?.status).toBe("INELIGIBLE");
    expect(byTitle["A vaga exige 18 anos ou mais"]?.status).toBe("INELIGIBLE");
    expect(byTitle["Exige carteira de motorista"]?.legalBasis).toEqual([LEGAL.CTB_140]);
    expect(r.needsGuardian).toBe(true);
  });

  it("menor de 16 no Brasil: emprego comum não, aprendizagem sim (com condições)", () => {
    const fifteen = profile({ age: 15, studies: HIGH_SCHOOL });
    expect(evaluatePostingEligibility(job({ category: "EMPLOYMENT" }), fifteen).status).toBe("INELIGIBLE");
    const apprentice = evaluatePostingEligibility(job({ category: "APPRENTICESHIP" }), fifteen);
    expect(apprentice.status).not.toBe("INELIGIBLE");
    expect(apprentice.checks.find((c) => c.kind === "age")?.legalBasis.length).toBeGreaterThan(0);
  });

  it("sem data de nascimento, regras de idade ficam 'a confirmar' em vez de serem presumidas", () => {
    const r = evaluatePostingEligibility(job({ category: "INTERNSHIP" }), profile({ age: null }));
    expect(r.status).toBe("UNKNOWN");
    expect(r.checks[0]?.title).toBe("Data de nascimento não informada");
  });

  it("cidadania europeia dá o direito de trabalhar na UE, mas não substitui o idioma", () => {
    const dual = profile({ nationalities: ["BR", "IT"], languages: { pt: "NATIVE", en: "C1" } });
    const berlin = evaluatePostingEligibility(job({ countryCodes: ["DE"], language: "de", requiredLanguages: ["de:FLUENT"] }), dual);
    const rights = berlin.checks.find((c) => c.kind === "work_rights");
    expect(rights?.status).toBe("ELIGIBLE");
    expect(rights?.legalBasis).toContain(LEGAL.TFUE_45);
    const language = berlin.checks.find((c) => c.kind === "language");
    expect(language?.status).toBe("CONDITIONAL");
    expect(language?.detail).toContain("A cidadania garante o direito de trabalhar, mas não substitui o domínio do idioma.");
    expect(berlin.status).toBe("CONDITIONAL");

    // Na Itália (país da cidadania), o anúncio em italiano também pede o idioma.
    const milano = evaluatePostingEligibility(job({ countryCodes: ["IT"], language: "it" }), dual);
    expect(milano.checks.find((c) => c.kind === "work_rights")?.status).toBe("ELIGIBLE");
    expect(milano.checks.find((c) => c.kind === "language")?.title).toBe("Anúncio em italiano");
  });

  it("sem cidadania nem autorização: visto exigido; 'não patrocina' vira impedimento", () => {
    const br = profile({ languages: { pt: "NATIVE", en: "C2" } });
    expect(evaluatePostingEligibility(job({ countryCodes: ["US"], language: "en" }), br).status).toBe("CONDITIONAL");
    expect(evaluatePostingEligibility(job({ countryCodes: ["US"], language: "en", visaSponsorship: false }), br).status).toBe("INELIGIBLE");
    expect(evaluatePostingEligibility(job({ countryCodes: ["US"], language: "en", visaSponsorship: true }), br).checks[0]?.title).toBe("Exige visto para os Estados Unidos");
  });

  it("remotas: qualquer país, área de residência, direito sem residência e área sem direito", () => {
    const dual = profile({ nationalities: ["BR", "IT"], languages: { pt: "NATIVE", en: "C1" } });
    const remote = (remoteScope: string[]) => job({ workMode: "REMOTE", countryCodes: [], remoteScope, language: "en" });
    expect(evaluatePostingEligibility(remote(["WORLDWIDE"]), dual).status).toBe("ELIGIBLE");
    expect(evaluatePostingEligibility(remote(["LATAM"]), dual).status).toBe("ELIGIBLE");
    expect(evaluatePostingEligibility(remote(["EU"]), dual).checks.find((c) => c.kind === "location")?.status).toBe("CONDITIONAL");
    expect(evaluatePostingEligibility(remote(["US"]), dual).status).toBe("INELIGIBLE");
    expect(evaluatePostingEligibility(remote([]), dual).status).toBe("UNKNOWN");
  });

  it("local não identificado: falta informação, sem presumir", () => {
    const r = evaluatePostingEligibility(job({ countryCodes: [] }), profile());
    expect(r.status).toBe("UNKNOWN");
    expect(r.summary).toBe("Falta informação: local não identificado.");
  });

  it("escolaridade: o curso de agora decide o estágio, e o impedimento diz o que a vaga pede", () => {
    const internship = job({ category: "INTERNSHIP", schooling: ["GRADUACAO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"] });
    const teen = evaluatePostingEligibility(internship, profile({ age: 16, studies: HIGH_SCHOOL }));
    expect(teen.status).toBe("INELIGIBLE");
    expect(teen.checks.find((c) => c.kind === "education")).toMatchObject({ status: "INELIGIBLE", title: "Pede ensino superior em andamento" });
    expect(teen.summary).toContain("ensino superior em andamento");
    const student = evaluatePostingEligibility(internship, profile({ age: 20, studies: { current: ["GRADUACAO"], done: "MEDIO" } }));
    expect(student.checks.find((c) => c.kind === "education")?.status).toBe("ELIGIBLE");
    // Vaga que não diz a escolaridade continua sem essa conferência.
    expect(evaluatePostingEligibility(job(), profile()).checks.some((c) => c.kind === "education")).toBe(false);
  });

  it("a chave do contexto muda quando os dados que pesam na avaliação mudam", () => {
    expect(profile().key).toBe(profile().key);
    expect(profile({ studies: HIGH_SCHOOL }).key).not.toBe(profile().key);
    expect(profile({ age: 17 }).key).not.toBe(profile().key);
    expect(profile({ nationalities: ["BR", "PT"] }).key).not.toBe(profile().key);
  });

  it("a avaliação guardada é refeita quando o perfil ou a vaga mudam (e só nesses casos)", () => {
    const key = evaluationKey(profile(), job());
    expect(evaluationKey(profile(), job())).toBe(key);
    // Ordem das listas não importa
    expect(evaluationKey(profile(), job({ countryCodes: ["PT", "BR"] }))).toBe(evaluationKey(profile(), job({ countryCodes: ["BR", "PT"] })));
    expect(evaluationKey(profile({ age: 17 }), job())).not.toBe(key);
    expect(evaluationKey(profile(), job({ visaSponsorship: false }))).not.toBe(key);
    expect(evaluationKey(profile(), job({ workMode: "REMOTE", remoteScope: ["WORLDWIDE"] }))).not.toBe(key);
    expect(evaluationKey(profile(), job({ restrictions: ["NIGHT"] }))).not.toBe(key);
    expect(evaluationKey(profile(), job({ schooling: ["MEDIO:COMPLETED"] }))).not.toBe(key);
  });

  it("o começo da chave identifica o perfil e as regras: o banco acha pelo prefixo tudo o que ficou para trás", () => {
    const ctx = profile();
    expect(evaluationKey(ctx, job()).startsWith(evaluationPrefix(ctx))).toBe(true);
    expect(evaluationKey(ctx, job({ visaSponsorship: true })).startsWith(evaluationPrefix(ctx))).toBe(true);
    // Mudou o perfil (ex.: uma cidadania nova): toda chave antiga deixa de ter o prefixo atual.
    const italian = profile({ nationalities: ["BR", "IT"] });
    expect(evaluationPrefix(italian)).not.toBe(evaluationPrefix(ctx));
    expect(evaluationKey(ctx, job()).startsWith(evaluationPrefix(italian))).toBe(false);
  });
});

describe("filtro das operações", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const posting = (over: Partial<PostingForMatch> = {}): PostingForMatch => ({
    id: "o1",
    canonicalId: null,
    source: "remotive",
    title: "Desenvolvedor Python Júnior",
    company: "Empresa Fictícia",
    tags: ["backend"],
    description: "Trabalho com Django e PostgreSQL.",
    locationText: "Belo Horizonte, MG",
    countryCodes: ["BR"],
    remoteScope: [],
    workMode: "ONSITE",
    contractType: "CLT",
    seniority: "JUNIOR",
    category: "EMPLOYMENT",
    area: "SOFTWARE",
    language: "pt",
    requiredLanguages: [],
    restrictions: [],
    schooling: [],
    salaryMin: 4000,
    salaryMax: 5000,
    salaryCurrency: "BRL",
    salaryPeriod: "MONTH",
    visaSponsorship: null,
    postedAt: new Date("2026-12-20T12:00:00Z"),
    expiresAt: null,
    closedAt: null,
    ...over,
  });
  const criteria = (over: Partial<SearchCriteria> = {}) =>
    prepareCriteria({
      keywords: ["python"],
      excludedKeywords: [],
      searchDescription: false,
      areas: [],
      countries: [],
      excludedCountries: [],
      cities: [],
      workModes: [],
      contractTypes: [],
      seniorities: [],
      languages: [],
      salaryMin: null,
      salaryCurrency: null,
      salaryPeriod: null,
      maxAgeDays: 30,
      ...over,
    });

  it("palavras-chave no título ou nas etiquetas; descrição só quando pedido; palavras excluídas", () => {
    expect(matchPosting(posting(), criteria(), now)).toEqual({ matched: true });
    expect(matchPosting(posting(), criteria({ keywords: ["django"] }), now)).toEqual({ matched: false, reason: "palavras-chave" });
    expect(matchPosting(posting(), criteria({ keywords: ["django"], searchDescription: true }), now)).toEqual({ matched: true });
    expect(matchPosting(posting(), criteria({ keywords: ["desenvolvedor junior"] }), now)).toEqual({ matched: true });
    expect(matchPosting(posting(), criteria({ excludedKeywords: ["júnior"] }), now)).toEqual({ matched: false, reason: "palavra excluída" });
  });

  it("país, cidade e restrição de país das vagas remotas", () => {
    expect(matchPosting(posting(), criteria({ countries: ["PT"] }), now).matched).toBe(false);
    expect(matchPosting(posting({ countryCodes: [] }), criteria({ countries: ["BR"] }), now)).toEqual({ matched: false, reason: "local não identificado" });
    expect(matchPosting(posting(), criteria({ cities: ["Belo Horizonte"] }), now).matched).toBe(true);
    expect(matchPosting(posting(), criteria({ cities: ["Curitiba"] }), now)).toEqual({ matched: false, reason: "cidade" });
    const remote = posting({ workMode: "REMOTE", countryCodes: [], remoteScope: ["US"] });
    expect(matchPosting(remote, criteria({ countries: ["BR"] }), now)).toEqual({ matched: false, reason: "restrição de país da vaga remota" });
    expect(matchPosting({ ...remote, remoteScope: ["LATAM"] }, criteria({ countries: ["BR"] }), now).matched).toBe(true);
    expect(matchPosting({ ...remote, remoteScope: ["WORLDWIDE"] }, criteria({ countries: ["BR"], workModes: ["REMOTE"] }), now).matched).toBe(true);
  });

  it("uma região vale pelos países dela, menos os deixados de fora", () => {
    const inEurope = (countryCodes: string[], excludedCountries: string[] = []) => matchPosting(posting({ countryCodes }), criteria({ countries: ["EUROPE"], excludedCountries }), now).matched;
    expect(inEurope(["DE"])).toBe(true);
    expect(inEurope(["BR"])).toBe(false);
    expect(inEurope(["GB"], ["GB"])).toBe(false);
    const remote = posting({ workMode: "REMOTE", countryCodes: [], remoteScope: ["EU"] });
    expect(matchPosting(remote, criteria({ countries: ["EUROPE"] }), now).matched).toBe(true);
    expect(matchPosting(remote, criteria({ countries: ["LATAM"] }), now).matched).toBe(false);
  });

  it("a cidade vale por todos os nomes dela; o estado, pela sigla, pelo nome e pela capital", () => {
    const place = (label: string, locationText: string, countryCodes: string[] = [], countries: string[] = []) => matchPosting(posting({ locationText, countryCodes }), criteria({ cities: [label], countries }), now).matched;
    expect(place("Londres", "London, UK", ["GB"])).toBe(true);
    expect(place("Lisboa, Portugal", "Lisbon", ["PT"])).toBe(true);
    expect(place("Munique", "Remote or München", ["DE"])).toBe(true);
    expect(place("Belo Horizonte, MG", "Belo Horizonte", ["BR"])).toBe(true);
    // Porto, a de Portugal, só quando a busca diz o país.
    expect(place("Porto, Portugal", "Porto Alegre, RS", ["BR"])).toBe(false);
    expect(place("Porto", "Porto Alegre, RS", ["BR"], ["PT", "BR"])).toBe(false);
    expect(place("Porto", "Porto Alegre, RS", ["BR"])).toBe(true);
    // Quatro estados têm uma Santa Luzia.
    expect(place("Santa Luzia, MG", "Santa Luzia, PB", ["BR"])).toBe(false);
    expect(place("Santa Luzia, MG", "Santa Luzia - Minas Gerais", ["BR"])).toBe(true);
    expect(place("Minas Gerais", "Contagem/MG", ["BR"])).toBe(true);
    expect(place("Minas Gerais", "Belo Horizonte", ["BR"])).toBe(true);
    expect(place("Santa Catarina", "Greenville, SC", ["US"])).toBe(false);
    expect(place("Estado de São Paulo", "Campinas - SP", ["BR"])).toBe(true);
    expect(place("São Paulo", "Campinas - SP", ["BR"])).toBe(false);
    // Uma cidade que o Farol não conhece vale pelo próprio nome, e as remotas não têm cidade.
    expect(place("Vila Exemplo", "Vila Exemplo", [])).toBe(true);
    expect(matchPosting(posting({ workMode: "REMOTE", locationText: "Remote" }), criteria({ cities: ["Curitiba"] }), now).matched).toBe(true);
  });

  it("o lugar é escrito de volta sem deixar dúvida", () => {
    const label = (text: string) => jobPlaceLabel(readJobPlace(text)!);
    expect(["bh", "sp", "estado do rio de janeiro", "London, UK", "porto", "Luxemburgo", "Santa Luzia", "Springfield, IL"].map(label)).toEqual([
      "Belo Horizonte, MG", "Estado de São Paulo", "Estado do Rio de Janeiro", "Londres, Reino Unido", "Porto, Portugal", "Luxemburgo", "Santa Luzia, Brasil", "Springfield, IL",
    ]);
    expect(readJobPlace("  ")).toBeNull();
  });

  it("países deixados de fora: só sai a vaga que não serve em nenhum outro lugar", () => {
    const out = (over: Partial<PostingForMatch>, excludedCountries = ["US"]) => matchPosting(posting(over), criteria({ excludedCountries }), now);
    expect(out({ countryCodes: ["US"] })).toEqual({ matched: false, reason: "país deixado de fora" });
    expect(out({ countryCodes: ["US", "CA"] }).matched).toBe(true);
    expect(out({ countryCodes: ["PT"] }, ["EUROPE"]).matched).toBe(false);
    // Sem saber onde é, a vaga continua.
    expect(out({ countryCodes: [] }).matched).toBe(true);
    const remote = (remoteScope: string[], excluded?: string[]) => out({ workMode: "REMOTE", countryCodes: [], remoteScope }, excluded).matched;
    expect(remote(["US"])).toBe(false);
    expect(remote(["US", "LATAM"])).toBe(true);
    expect(remote(["EU"], ["EUROPE"])).toBe(false);
    expect(remote(["WORLDWIDE"])).toBe(true);
    expect(remote([])).toBe(true);
  });

  it("área: a não identificada passa quando há palavras-chave; sem elas, o anúncio precisa dizer", () => {
    const areas = (area: string | null, explicit = false) => matchPosting(posting({ area }), criteria({ keywords: [], areas: ["DATA", "SOFTWARE"] }), now, { explicit });
    expect(areas("SOFTWARE")).toEqual({ matched: true });
    expect(areas("SALES")).toEqual({ matched: false, reason: "área profissional" });
    expect(areas("OTHER").matched).toBe(true);
    expect(areas(null).matched).toBe(true);
    expect(areas("OTHER", true)).toEqual({ matched: false, reason: "área profissional" });
    const contract = (contractType: PostingForMatch["contractType"]) => matchPosting(posting({ contractType }), criteria({ keywords: [], contractTypes: ["APPRENTICESHIP"] }), now, { explicit: true });
    expect(contract("APPRENTICESHIP").matched).toBe(true);
    expect(contract(null)).toEqual({ matched: false, reason: "tipo de contrato" });
    expect(matchPosting(posting({ seniority: null }), criteria({ keywords: [], seniorities: ["JUNIOR"] }), now, { explicit: true })).toEqual({ matched: false, reason: "senioridade" });
  });

  it("informação ausente não elimina, salvo modalidade quando só remoto foi pedido", () => {
    expect(matchPosting(posting({ contractType: null }), criteria({ contractTypes: ["INTERNSHIP"] }), now).matched).toBe(true);
    expect(matchPosting(posting({ contractType: "CLT" }), criteria({ contractTypes: ["INTERNSHIP"] }), now).matched).toBe(false);
    expect(matchPosting(posting({ workMode: null }), criteria({ workModes: ["REMOTE"] }), now)).toEqual({ matched: false, reason: "modalidade não informada" });
  });

  it("salário mínimo só compara a mesma moeda; vagas antigas, encerradas e expiradas ficam de fora", () => {
    expect(matchPosting(posting(), criteria({ salaryMin: 6000, salaryCurrency: "BRL", salaryPeriod: "MONTH" }), now)).toEqual({ matched: false, reason: "salário abaixo do mínimo" });
    expect(matchPosting(posting(), criteria({ salaryMin: 50000, salaryCurrency: "BRL", salaryPeriod: "YEAR" }), now).matched).toBe(true);
    expect(matchPosting(posting(), criteria({ salaryMin: 6000, salaryCurrency: "EUR", salaryPeriod: "MONTH" }), now).matched).toBe(true);
    expect(matchPosting(posting({ postedAt: new Date("2026-10-01T00:00:00Z") }), criteria(), now).matched).toBe(false);
    expect(matchPosting(posting({ closedAt: now }), criteria(), now)).toEqual({ matched: false, reason: "encerrada" });
    expect(matchPosting(posting({ expiresAt: new Date("2026-12-01T00:00:00Z") }), criteria(), now)).toEqual({ matched: false, reason: "expirada" });
  });
});

describe("registro por link", () => {
  it("lê o JobPosting (JSON-LD) da página, inclusive dentro de @graph, e converte a descrição em texto", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "Organization", name: "Empresa Fictícia" },
        {
          "@type": "JobPosting",
          title: "Analista de Dados Júnior",
          description: "&lt;p&gt;Atuar com &lt;b&gt;SQL&lt;/b&gt; e Python.&lt;/p&gt;",
          hiringOrganization: { "@type": "Organization", name: "Empresa Fictícia" },
          jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Recife", addressRegion: "PE", addressCountry: "BR" } },
          employmentType: ["FULL_TIME"],
          baseSalary: { "@type": "MonetaryAmount", currency: "BRL", value: { "@type": "QuantitativeValue", minValue: 3500, maxValue: 4500, unitText: "MONTH" } },
          datePosted: "2026-12-15",
          validThrough: "2027-01-15T23:59:00-03:00",
        },
      ],
    })}</script></head><body></body></html>`;
    const p = extractJobPosting(html);
    expect(p).toMatchObject({ from: "jsonld", title: "Analista de Dados Júnior", company: "Empresa Fictícia", countryCodes: ["BR"], description: "Atuar com SQL e Python." });
    expect(p?.salary).toMatchObject({ min: 3500, max: 4500, currency: "BRL", period: "MONTH" });
  });

  it("data sem hora vale o dia inteiro: a vaga fica aberta até o fim do último dia, e não fecha na véspera", () => {
    const read = (datePosted: string, validThrough: string) => extractJobPosting(`<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Vaga", datePosted, validThrough })}</script>`)!;
    const day = read("2026-12-15", "2027-01-15");
    expect([formatDay(day.postedAt!), formatDeadline(day.expiresAt!)]).toEqual(["15 de dez. de 2026", "15 de jan. de 2027"]);
    expect(day.expiresAt).toEqual(new Date("2027-01-15T23:59:00-03:00"));
    // Com hora e sem fuso, como nos sites brasileiros: é a hora daqui, e não a do servidor.
    expect(read("2026-12-21T19:16:00", "2027-01-15 18:00")).toMatchObject({ postedAt: new Date("2026-12-21T22:16:00Z"), expiresAt: new Date("2027-01-15T21:00:00Z") });
    // Com fuso, é o instante exato.
    expect(read("2026-12-21T19:16:00Z", "2027-01-15T18:00:00+01:00")).toMatchObject({ postedAt: new Date("2026-12-21T19:16:00Z"), expiresAt: new Date("2027-01-15T17:00:00Z") });
    expect(read("2026-02-30", "em breve")).toMatchObject({ postedAt: null, expiresAt: null });
  });

  it("sem dados estruturados, fica só com o título da página", () => {
    const p = extractJobPosting(`<html><head><meta property="og:title" content="Vaga: Suporte Técnico"><title>Outro</title></head></html>`);
    expect(p).toMatchObject({ title: "Vaga: Suporte Técnico" });
    expect(p?.from).not.toBe("jsonld");
  });

  it("recusa endereços internos, portas fora do padrão e credenciais na URL (SSRF)", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.0.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"])
      expect(isBlockedAddress(ip), ip).toBe(true);
    // Regressão: uma regra IPv6 para ::ffff:0:0/96 bloqueava todo endereço IPv4 público.
    for (const ip of ["8.8.8.8", "1.1.1.1", "::ffff:8.8.8.8", "2606:4700:4700::1111"]) expect(isBlockedAddress(ip), ip).toBe(false);

    const blocked = ["http://localhost/vaga", "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://servidor.internal/x", "http://intranet/x"];
    for (const url of blocked) expect(() => checkPublicUrl(url), url).toThrow(SafeFetchError);
    expect(() => checkPublicUrl("ftp://exemplo.com/vaga")).toThrow("Só endereços http:// ou https://.");
    expect(() => checkPublicUrl("https://exemplo.com:8443/vaga")).toThrow("Só as portas padrão (80 e 443) são aceitas.");
    expect(() => checkPublicUrl("https://usuario:senha@exemplo.com/vaga")).toThrow(SafeFetchError);
    expect(checkPublicUrl("https://exemplo.com/vaga/123").hostname).toBe("exemplo.com");
  });

  it("limpa o rastreamento do endereço e não abre sites cujos termos proíbem leitura automatizada", () => {
    expect(cleanJobUrl("exemplo.com/vagas/123?utm_source=x&utm_campaign=y#topo").toString()).toBe("https://exemplo.com/vagas/123");
    expect(cleanJobUrl("https://exemplo.com/vaga?id=5&utm_medium=email").toString()).toBe("https://exemplo.com/vaga?id=5");
    expect(noFetchSite("br.linkedin.com")).toBe("LinkedIn");
    expect(noFetchSite("www.indeed.com.br")).toBe("Indeed");
    expect(noFetchSite("app.welcometothejungle.com")).toBe("Welcome to the Jungle");
    expect(noFetchSite("wellfound.com")).toBe("Wellfound");
    expect(noFetchSite("vagas.com.br")).toBeNull();
    expect(noFetchSite("empresa.gupy.io")).toBeNull();
  });
});
