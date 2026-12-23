import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as eurostat from "@/modules/market/connectors/eurostat";
import { parseLanguages } from "@/modules/market/connectors/github";
import { fetchLines } from "@/modules/market/connectors/http";
import { ibgeUrl, parseIbge } from "@/modules/market/connectors/ibge";
import { ilostatUrl, parseIlostat } from "@/modules/market/connectors/ilostat";
import { parseAi, parseRemote, parseSectors } from "@/modules/market/connectors/indeed";
import { cells, eurostatFlag, type JsonStat } from "@/modules/market/connectors/jsonstat";
import { oecdTaxUrl, parseOecdTax, readOecdTax } from "@/modules/market/connectors/oecd";
import { parseOns } from "@/modules/market/connectors/ons";
import { packRows, readSnapshot, snapshotDate, unpackRows, type SnapshotKey } from "@/modules/market/connectors/snapshot";
import { parseStatcan, parseStatcanEmployment, readStatcan, statcanBody } from "@/modules/market/connectors/statcan";
import { parseSurvey, surveyUrls } from "@/modules/market/connectors/survey";
import { parseWorldbank, worldbankUrl } from "@/modules/market/connectors/worldbank";
import { marketCountry } from "@/modules/market/countries";
import { isIndicator } from "@/modules/market/indicators";
import { occupationBySlug } from "@/modules/market/occupations";
import { EU, type DatasetReading, type Observation } from "@/modules/market/types";
import { USER_AGENT } from "@/modules/sources/http";
import { SourceError } from "@/modules/sources/types";

/**
 * Conectores das estatísticas de mercado com respostas gravadas, sem acesso à rede. A origem de cada arquivo
 * está em tests/fixtures/market/README.md.
 */
const NOW = new Date("2026-12-23T15:00:00Z");
const text = (name: string) => readFileSync(path.join(import.meta.dirname, "../fixtures/market", name), "utf8");
const json = <T,>(name: string): T => JSON.parse(text(name)) as T;
const lines = (...rows: string[]) => rows;

/** Um número da leitura pelo que o identifica. */
const find = (r: DatasetReading, want: Partial<Observation>) => r.observations.filter((o) => Object.entries(want).every(([k, v]) => o[k as keyof Observation] === v));
const one = (r: DatasetReading, want: Partial<Observation>): Observation => {
  const found = find(r, want);
  if (found.length !== 1) throw new Error(`esperava um número para ${JSON.stringify(want)} e há ${found.length}`);
  return found[0]!;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Banco Mundial", () => {
  const read = () => parseWorldbank(json("worldbank.json"));

  it("preços e câmbio na moeda do país, com a data de publicação", () => {
    const r = read();
    expect(r.releasedAt).toBe("2026-12-16");
    expect(one(r, { indicator: "price.ppp", country: "BR", period: "2025" })).toMatchObject({ value: 2.58149013637328, currency: "BRL" });
    expect(one(r, { indicator: "labour.unemployment", country: "US", period: "2025" })).toEqual({ indicator: "labour.unemployment", country: "US", period: "2025", value: 4.198 });
  });

  it("a Bulgária entrou no euro há pouco: usa o câmbio do euro, e não o da moeda antiga", () => {
    const r = read();
    expect(one(r, { indicator: "price.fx", country: "BG", period: "2025" })).toMatchObject({ value: 0.88496895841236, currency: "EUR" });
    expect(one(r, { indicator: "price.ppp", country: "BG", period: "2025" }).value).toBeCloseTo(0.4146, 4);
  });

  it("a União Europeia entra só no desemprego, porque não tem um preço único", () => {
    const eu = find(read(), { country: EU });
    expect(eu.map((o) => `${o.indicator} ${o.period}`).sort()).toEqual(["labour.unemployment 2024", "labour.unemployment 2025", "labour.unemployment_youth 2024", "labour.unemployment_youth 2025"]);
    expect(one(read(), { country: EU, indicator: "labour.unemployment", period: "2025" }).value).toBeCloseTo(5.927, 3);
  });

  it("ano sem dado e país fora da lista ficam de fora", () => {
    const r = parseWorldbank({
      "SL.UEM.TOTL.ZS": [{ lastupdated: "2026-12-16" }, [{ country: { id: "BR" }, date: "2025", value: null }, { country: { id: "AF" }, date: "2025", value: 14 }]],
      "SP.POP.TOTL": [{ lastupdated: "2027-01-01" }, [{ country: { id: "BR" }, date: "2025", value: 212_000_000 }]],
    });
    expect(r).toEqual({ observations: [], releasedAt: "2026-12-16" });
    expect(parseWorldbank({ "PA.NUS.FCRF": [{}, null] })).toEqual({ observations: [], releasedAt: null });
  });
});

describe("Eurostat", () => {
  const data = () => json<Record<"ict_share" | "ict_persons" | "ads_share" | "ads_change" | "vacancies" | "earnings" | "tax_rate" | "tax_gross", JsonStat>>("eurostat.json");

  it("acha cada número pela posição nas dimensões", () => {
    const all = [...cells(data().ict_share)];
    expect(all).toHaveLength(12);
    expect(all[4]).toEqual({ at: { freq: "A", unit: "PC_EMP", geo: "DE", time: "2024" }, value: 5.1, status: null });
  });

  it("lê as ressalvas da fonte: a mais grave prevalece", () => {
    expect([eurostatFlag(null), eurostatFlag("|C"), eurostatFlag("p"), eurostatFlag("e"), eurostatFlag("b"), eurostatFlag("bu"), eurostatFlag("ep")]).toEqual([undefined, undefined, "provisional", "estimated", "break", "unreliable", "provisional"]);
  });

  it("especialistas em tecnologia: percentual e pessoas, com a Grécia e a União Europeia nos códigos do Farol", () => {
    const { ict_share, ict_persons } = data();
    const r = eurostat.parseIct(ict_share, ict_persons);
    expect(r.releasedAt).toBe("2026-04-17");
    expect(one(r, { indicator: "tech.share", country: "GR", period: "2025" }).value).toBe(2.5);
    expect(one(r, { indicator: "tech.employed", segment: "broad", country: "PT", period: "2025" }).value).toBe(283_900);
    expect(one(r, { indicator: "tech.employed", country: EU, period: "2025" })).toMatchObject({ value: 10_450_800, flag: "estimated" });
  });

  it("anúncios on-line: peso da tecnologia e variação em um ano", () => {
    const { ads_share, ads_change } = data();
    const r = eurostat.parseAds(ads_share, ads_change);
    expect(one(r, { indicator: "ads.tech_share", country: "DE", period: "2026-Q3" }).value).toBe(9.8);
    expect(one(r, { indicator: "ads.tech_change", country: "PT", period: "2026-Q3" }).value).toBe(-55.1);
    expect(r.releasedAt).toBe("2026-11-16");
  });

  it("vagas abertas: vale o total das empresas; sem ele, as com 10 empregados ou mais", () => {
    const r = eurostat.parseVacancies(data().vacancies);
    expect(one(r, { indicator: "vacancies.tech_sector", country: "DE", period: "2026-Q3" }).value).toBe(42_928);
    expect(one(r, { indicator: "vacancies.tech_rate", country: "DK", period: "2026-Q3" })).toMatchObject({ value: 3.1, flag: "provisional" });
    // A ordem das respostas não pode mudar o resultado.
    const onlyLarge = data().vacancies;
    for (const [key] of Object.entries(onlyLarge.value)) if (Number(key) < 24 && Number(key) % 12 >= 10) delete onlyLarge.value[key];
    expect(one(eurostat.parseVacancies(onlyLarge), { indicator: "vacancies.tech_rate", country: "IT", period: "2026-Q3" }).value).toBe(1.5);
    expect(Object.keys(r.observations[0]!)).not.toContain("total");
  });

  it("salários do setor em euros e impostos por faixa do salário médio", () => {
    const { earnings, tax_rate, tax_gross } = data();
    const pay = eurostat.parseEarnings(earnings);
    expect(one(pay, { country: "PT", segment: "professionals" })).toMatchObject({ indicator: "salary.sector_year", value: 39_232, currency: "EUR", period: "2022" });
    expect(one(pay, { country: "PT", segment: "technicians" }).value).toBe(29_207);
    const tax = eurostat.parseTax(tax_rate, tax_gross);
    expect(one(tax, { indicator: "tax.net_rate", country: "HR", segment: "aw100", period: "2025" }).value).toBe(31.37);
    expect(one(tax, { indicator: "tax.gross_wage", country: "BG", segment: "aw67", period: "2024" })).toMatchObject({ value: 11_017.08, currency: "EUR", flag: "break" });
  });

  it("pede só o necessário, com os códigos de país do Eurostat", () => {
    const url = new URL(eurostat.ictUrls(NOW).share);
    expect(url.origin + url.pathname).toBe("https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/isoc_sks_itspt");
    expect(url.searchParams.get("sinceTimePeriod")).toBe("2018");
    const geo = url.searchParams.getAll("geo");
    expect(geo).toEqual(expect.arrayContaining(["EU27_2020", "EL", "CH", "NO", "IS"]));
    expect(geo).not.toContain("GR");
    // Liechtenstein não é acompanhado.
    expect(geo).not.toContain("LI");
    expect(new URL(eurostat.taxUrls(NOW).rate).searchParams.getAll("geo")).toEqual(["BG", "CY", "HR", "MT", "RO"]);
  });
});

describe("OCDE e OIT", () => {
  it("OCDE: imposto e salário de referência de uma pessoa solteira, nas três faixas", () => {
    const r = parseOecdTax(text("oecd-tax.csv"));
    expect(r.observations).toHaveLength(18);
    expect(one(r, { indicator: "tax.net_rate", country: "PT", segment: "aw100" })).toEqual({ indicator: "tax.net_rate", country: "PT", segment: "aw100", period: "2025", value: 24.930021 });
    expect(one(r, { indicator: "tax.gross_wage", country: "US", segment: "aw167" })).toMatchObject({ value: 122_778.537827, currency: "USD" });
    // Na Colômbia, quem ganha perto da média não paga: zero é dado, não ausência.
    expect(one(r, { indicator: "tax.net_rate", country: "CO", segment: "aw100" }).value).toBe(0);
  });

  it("OCDE: linha sem valor, de outra família ou de outra medida não entra", () => {
    const [header, first] = text("oecd-tax.csv").split("\n") as [string, string];
    expect(parseOecdTax([header, first.replace(",2025,0,", ",2025,,"), first.replace("S_C0", "C_C2"), first.replace("NPATR", "TW"), first.replace("COL", "XYZ")].join("\n")).observations).toEqual([]);
  });

  it("OIT: pessoas ocupadas por grupo, em pessoas e não em milhares", () => {
    const r = parseIlostat(text("ilostat.csv"));
    // O Afeganistão está na resposta, mas não é acompanhado.
    expect(new Set(r.observations.map((o) => o.country))).toEqual(new Set(["BR", "GB"]));
    expect(one(r, { country: "BR", period: "2025", segment: "professionals" })).toMatchObject({ indicator: "tech.employed", value: 834_771 });
    expect(one(r, { country: "BR", period: "2025", segment: "technicians" }).value).toBe(804_316);
    expect(one(r, { country: "GB", period: "2025", indicator: "labour.employed" })).toEqual({ indicator: "labour.employed", country: "GB", period: "2025", value: 34_120_427 });
  });

  it("OIT: guarda as ressalvas de amostra pequena e de quebra na série", () => {
    const r = parseIlostat(text("ilostat.csv").replaceAll("AFG", "ARG"));
    expect(one(r, { country: "AR", segment: "professionals" }).flag).toBe("unreliable");
    expect(one(r, { country: "AR", indicator: "labour.employed" }).flag).toBe("break");
  });

  it("os endereços acompanham o ano da leitura", () => {
    expect(oecdTaxUrl(NOW)).toContain("startPeriod=2023");
    expect(ilostatUrl(NOW)).toContain("timefrom=2018");
    expect(worldbankUrl("PA.NUS.FCRF")).toMatch(/^https:\/\/api\.worldbank\.org\/v2\/country\/BR;US;.*;EUU\/indicator\/PA\.NUS\.FCRF\?/);
  });
});

describe("institutos nacionais", () => {
  it("IBGE: pessoas e rendimento por profissão, sem o que está sob sigilo ou fora do catálogo", () => {
    const r = parseIbge(json("ibge.json"));
    expect(one(r, { indicator: "jobs.employed", occupation: "desenvolvimento-de-software" }).value).toBe(74_639);
    expect(one(r, { indicator: "salary.month", segment: "p50", occupation: "desenvolvimento-de-software" })).toMatchObject({ value: 7000, currency: "BRL", country: "BR", period: "2022" });
    // Todos os profissionais de tecnologia, sem profissão.
    expect(find(r, { indicator: "salary.month", segment: "mean", occupation: undefined }).map((o) => o.value)).toEqual([7365.01]);
    expect(find(r, { segment: "p50", occupation: "engenharia-de-dados" })).toEqual([]);
    // Programadores de aplicações: não têm profissão correspondente no catálogo.
    expect(r.observations.some((o) => o.value === 66_879)).toBe(false);
    expect(ibgeUrl()).toMatch(/^https:\/\/servicodados\.ibge\.gov\.br\/api\/v3\/agregados\/10283\//);
  });

  it("Statistics Canada: vagas e salário oferecido por trimestre, com a nota de qualidade", () => {
    const r = parseStatcan(json<{ vacancies: Parameters<typeof parseStatcan>[0] }>("statcan.json").vacancies);
    expect(r.releasedAt).toBe("2026-12-15");
    expect(one(r, { indicator: "vacancies.occupation", occupation: "desenvolvimento-de-software", period: "2026-Q3" })).toMatchObject({ value: 2660, country: "CA", flag: undefined });
    expect(one(r, { indicator: "salary.offered_hour", occupation: "desenvolvimento-de-software", period: "2026-Q3" })).toMatchObject({ value: 46.4, currency: "CAD" });
    // Nota 8 não é publicada; nota 7 pede cuidado.
    const web = find(r, { indicator: "vacancies.occupation", occupation: "design-digital" });
    expect(web.map((o) => [o.period, o.value, o.flag])).toEqual([["2026-Q1", 55, "unreliable"], ["2026-Q2", 75, "unreliable"], ["2026-Q3", 40, "unreliable"]]);
    // O total de todas as profissões não vira número de uma delas.
    expect(r.observations.every((o) => o.occupation)).toBe(true);
  });

  it("Statistics Canada: pessoas ocupadas por ano, em pessoas", () => {
    const r = parseStatcanEmployment(json<{ employment: Parameters<typeof parseStatcan>[0] }>("statcan.json").employment);
    expect(one(r, { indicator: "tech.employed", segment: "professionals", period: "2025" }).value).toBe(883_800);
    expect(one(r, { indicator: "labour.employed", period: "2025" }).value).toBe(21_028_700);
    expect(r.releasedAt).toBe("2026-01-09");
    expect(parseStatcanEmployment([])).toEqual({ observations: [], releasedAt: null });
  });

  it("ONS: o período é o último mês da média de três, inclusive na virada do ano", () => {
    const r = parseOns(json("ons.json"));
    expect(r.releasedAt).toBe("2026-12-15");
    expect(r.observations).toHaveLength(14);
    expect(one(r, { period: "2026-11" })).toEqual({ indicator: "vacancies.tech_sector", country: "GB", period: "2026-11", value: 38_000 });
    expect(one(r, { period: "2026-01" }).value).toBe(38_000);
    expect(parseOns({ months: [{ year: "2026", month: "October", value: "" }, { year: "2026", month: "Q4", value: "10" }] }).observations).toEqual([]);
  });
});

/** Dias de um mês no formato dos arquivos do Indeed. */
const days = (month: string, count: number, row: (date: string) => string) => Array.from({ length: count }, (_, i) => row(`${month}-${String(i + 1).padStart(2, "0")}`));

describe("Indeed Hiring Lab", () => {
  const HEADER = "date,jobcountry,indeed_job_postings_index,variable,display_name";

  it("índice por área: média do mês, só com o total de anúncios e as áreas de tecnologia", async () => {
    const r = await parseSectors([
      lines(
        HEADER,
        ...days("2026-10", 31, (d) => `${d},CA,${d.endsWith("-01") ? 100 : 69},total postings,Software Development`),
        ...days("2026-10", 31, (d) => `${d},CA,500,new postings,Software Development`),
        ...days("2026-10", 31, (d) => `${d},CA,80,total postings,Accounting`),
        ...days("2026-10", 31, (d) => `${d},CA,120.5,total postings,"IT Infrastructure, Operations & Support"`),
        ...days("2026-11", 12, (d) => `${d},CA,10,total postings,Software Development`),
      ),
    ]);
    // Doze dias não fazem um mês: novembro fica de fora, mas conta para a data da fonte.
    expect(r.observations).toEqual([
      { indicator: "postings.index", country: "CA", segment: "software", period: "2026-10", value: 70 },
      { indicator: "postings.index", country: "CA", segment: "support", period: "2026-10", value: 120.5 },
    ]);
    expect(r.releasedAt).toBe("2026-11-12");
  });

  it("trabalho remoto: todas as áreas e as de tecnologia, de dois arquivos", async () => {
    const r = await parseRemote(
      lines("date,jobcountry,remote_share_postings", ...days("2026-10", 31, (d) => `${d},GB,14.2`)),
      lines(
        "date,jobcountry,normtitlecategory_consistent,remote_share_postings",
        ...days("2026-10", 31, (d) => `${d},GB,techsoftware,41`),
        ...days("2026-10", 31, (d) => `${d},GB,accounting,20`),
      ),
    );
    expect(r.observations.map((o) => [o.segment, o.value])).toEqual([["all", 14.2], ["software", 41]]);
  });

  it("acha as colunas pelo nome, e sem elas devolve vazio em vez de número errado", async () => {
    const moved = await parseAi(lines("jobcountry,AI_share_postings,nova,date", ...days("2026-10", 30, (d) => `US,5.5,x,${d}`)));
    expect(moved.observations).toEqual([{ indicator: "postings.ai_share", country: "US", segment: "all", period: "2026-10", value: 5.5 }]);
    expect(await parseAi(lines("date,country,share", "2026-10-01,US,5"))).toEqual({ observations: [], releasedAt: null });
  });
});

describe("GitHub e Stack Overflow", () => {
  it("linguagens: as mais usadas no trimestre mais novo, com o mesmo trimestre do ano anterior", async () => {
    const r = await parseLanguages(text("github-languages.csv").split("\n"));
    expect([...new Set(r.observations.map((o) => o.period))].sort()).toEqual(["2025-Q2", "2026-Q2"]);
    expect(one(r, { country: EU, segment: "Python", period: "2026-Q2" }).value).toBe(666_113);
    expect(one(r, { country: "BR", segment: "Python", period: "2025-Q2" }).value).toBe(119_625);
    // HTML é marcação, e Dockerfile, configuração.
    expect(new Set(r.observations.map((o) => o.segment))).toEqual(new Set(["JavaScript", "Python", "TypeScript", "Shell", "Rust"]));
    expect(await parseLanguages([])).toEqual({ observations: [], releasedAt: null });
  });

  it("pesquisa: anos comparáveis, nomes iguais aos das vagas e a amostra da edição lida", () => {
    const files = Object.fromEntries(["languages-over-time", "databases-over-time", "web-frameworks-over-time", "results-2026"].map((n) => [n, text(`survey-${n}.csv`)]));
    const r = parseSurvey(files);
    expect(find(r, { segment: "language:Python" }).map((o) => [o.period, o.value, o.sample])).toEqual([["2021", 48.2, undefined], ["2026", 58, 14_099]]);
    expect(one(r, { segment: "language:Bash/Shell", period: "2026" }).value).toBe(51.3);
    expect(one(r, { segment: "framework:Node.js", period: "2026" }).sample).toBe(10_281);
    // Só o total de quem respondeu, e não os recortes por experiência.
    expect(find(r, { segment: "cloud:AWS" })).toEqual([expect.objectContaining({ value: 41.8, sample: 10_889, period: "2026" })]);
    expect(one(r, { segment: "cloud:Docker" }).value).toBe(59.1);
    expect(surveyUrls().every((u) => u.startsWith("https://datahub.io/core/developer-survey/"))).toBe(true);
  });
});

describe("arquivos que acompanham o Farol", () => {
  const KEYS: SnapshotKey[] = ["bls", "onet", "ashe", "jobbank", "so_salaries"];

  it("compacta e abre sem perder nada", () => {
    const observations: Observation[] = [
      { indicator: "salary.year", country: "GB", occupation: "suporte-tecnico", segment: "p50", period: "2026", value: 30_000, currency: "GBP", sample: undefined, flag: "provisional" },
      { indicator: "jobs.employed", country: "US", occupation: "suporte-tecnico", segment: undefined, period: "2025", value: 1, currency: undefined, sample: undefined, flag: undefined },
      { indicator: "salary.survey_usd", country: "BR", occupation: undefined, segment: "p50", period: "2025", value: 0, currency: "USD", sample: 453, flag: undefined },
    ];
    const packed = packRows(observations);
    expect(packed[1]).toEqual(["jobs.employed", "US", "suporte-tecnico", "", "2025", 1]);
    expect(packed[2]).toEqual(["salary.survey_usd", "BR", "", "p50", "2025", 0, "USD", 453]);
    expect(unpackRows(packed)).toEqual(observations);
  });

  it.each(KEYS)("%s: só indicadores, países e profissões do catálogo, com a data da montagem", async (key) => {
    const { observations } = await readSnapshot(key);
    expect(observations.length).toBeGreaterThan(60);
    for (const o of observations) {
      expect(isIndicator(o.indicator), o.indicator).toBe(true);
      expect(o.country === EU || marketCountry(o.country), o.country).toBeTruthy();
      if (o.occupation) expect(occupationBySlug(o.occupation), o.occupation).toBeDefined();
      expect(Number.isFinite(o.value) && o.value !== null).toBe(true);
      expect(o.period).toMatch(/^\d{4}$/);
      if (o.indicator.startsWith("salary.")) expect(o.currency, JSON.stringify(o)).toMatch(/^[A-Z]{3}$/);
    }
    expect(await snapshotDate(key)).toMatch(/^20\d\d-\d\d-\d\d$/);
  });

  it("fonte lida pela rede não tem arquivo", async () => {
    expect(await snapshotDate("worldbank")).toBeNull();
  });
});

describe("leitura pela rede", () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const answer = (respond: (url: string) => Response) => {
    calls.length = 0;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return respond(String(url));
    });
  };
  const all = async (url: string, opts?: Parameters<typeof fetchLines>[2]) => {
    const out: string[] = [];
    for await (const line of fetchLines(url, "Fonte", opts)) out.push(line);
    return out;
  };

  it("arquivos grandes: junta pedaços cortados no meio da linha e da letra", async () => {
    const bytes = new TextEncoder().encode("país,valor\r\nMéxico,1\nBrasil,2");
    const chunks = [bytes.slice(0, 3), bytes.slice(3, 15), bytes.slice(15)];
    answer(() => new Response(new ReadableStream({ start: (c) => { chunks.forEach((b) => c.enqueue(b)); c.close(); } })));
    expect(await all("https://exemplo.org/a.csv")).toEqual(["país,valor", "México,1", "Brasil,2"]);
    expect(new Headers(calls[0]!.init.headers).get("user-agent")).toBe(USER_AGENT);
  });

  it("arquivos grandes: limite de tamanho, erro da fonte e queda no meio viram motivo legível", async () => {
    answer(() => new Response("x".repeat(100)));
    await expect(all("https://exemplo.org/a.csv", { maxBytes: 50 })).rejects.toThrow("arquivo grande demais");
    answer(() => new Response("não achei", { status: 404 }));
    await expect(all("https://exemplo.org/a.csv")).rejects.toMatchObject({ kind: "not_found", status: 404 });
    answer(() => new Response("devagar", { status: 429 }));
    await expect(all("https://exemplo.org/a.csv")).rejects.toMatchObject({ kind: "rate_limited" });
    answer(() => new Response(new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode("a,b\n")); }, pull: () => Promise.reject(new Error("caiu")) })));
    await expect(all("https://exemplo.org/a.csv")).rejects.toThrow("a leitura foi interrompida");
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("sem rede")));
    await expect(all("https://exemplo.org/a.csv")).rejects.toBeInstanceOf(SourceError);
  });

  it("OCDE: sem idioma o servidor responde com erro, então ele vai no pedido", async () => {
    answer(() => new Response(text("oecd-tax.csv")));
    expect((await readOecdTax(NOW)).observations).toHaveLength(18);
    const headers = new Headers(calls[0]!.init.headers);
    expect([headers.get("accept-language"), headers.get("user-agent")]).toEqual(["en", USER_AGENT]);
  });

  it("Statistics Canada: um pedido só, com as profissões do catálogo", async () => {
    answer(() => Response.json(json<{ vacancies: unknown }>("statcan.json").vacancies));
    expect((await readStatcan()).observations.length).toBeGreaterThan(10);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init).toMatchObject({ method: "POST", body: statcanBody() });
    const asked = JSON.parse(statcanBody()) as { productId: number; coordinate: string; latestN: number }[];
    expect(asked).toHaveLength(24);
    expect(asked[0]).toMatchObject({ productId: 14100444, latestN: 9 });
    answer(() => Response.json({ message: "manutenção" }));
    await expect(readStatcan()).rejects.toThrow("formato inesperado");
  });
});
