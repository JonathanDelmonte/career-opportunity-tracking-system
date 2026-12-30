import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boardUrl, parseBoardInput, parseBoardKey, readBoard, verifyBoard } from "@/modules/sources/boards";
import { fetchPersonio, parsePersonio } from "@/modules/sources/connectors/personio";
import { parseRecruitee } from "@/modules/sources/connectors/recruitee";
import { fetchSmartRecruiters, SMARTRECRUITERS_DETAILS, SMARTRECRUITERS_MAX } from "@/modules/sources/connectors/smartrecruiters";
import { parseWorkable } from "@/modules/sources/connectors/workable";
import { normalizePosting } from "@/modules/sources/normalize";
import { SourceError, type KnownPosting, type RawPosting, type SourceKey } from "@/modules/sources/types";

/** Quadros de vagas das empresas. As fixtures são respostas reais, com poucos itens, textos cortados e sem contatos. */

const file = (name: string) => readFileSync(path.join(import.meta.dirname, "../fixtures/sources", name), "utf8");
const json = (name: string) => JSON.parse(file(name));
const norm = (source: SourceKey, raw: RawPosting) => normalizePosting(source, raw)!;
const none = async () => new Map<string, KnownPosting>();

/** Responde por endereço e guarda o que foi pedido. */
function stubFetch(answer: (url: URL, init: RequestInit) => { status?: number; body?: unknown; headers?: Record<string, string> }) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    const { status = 200, body = "", headers } = answer(new URL(String(input)), init);
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("endereço do quadro de vagas", () => {
  it.each([
    ["https://careers.smartrecruiters.com/BoschGroup", "smartrecruiters:boschgroup"],
    ["https://jobs.smartrecruiters.com/BoschGroup/744000168706195-senior-sales-consultant", "smartrecruiters:boschgroup"],
    ["https://api.smartrecruiters.com/v1/companies/BoschGroup/postings", "smartrecruiters:boschgroup"],
    ["https://www.smartrecruiters.com/BoschGroup/744000168706195", "smartrecruiters:boschgroup"],
    ["apply.workable.com/neowork/", "workable:neowork"],
    ["https://apply.workable.com/neowork/j/C2BF69F889/", "workable:neowork"],
    ["https://neowork.workable.com/", "workable:neowork"],
    ["channable.recruitee.com/o/open-application", "recruitee:channable"],
    ["https://personio.jobs.personio.de/job/2919702?language=en", "personio:personio"],
    ["Personio.jobs.personio.com", "personio:personio"],
    ["https://jobs.eu.lever.co/empresa/123", "lever:eu:empresa"],
    ["https://boards.greenhouse.io/embed/job_board?for=Empresa", "greenhouse:empresa"],
    ["personio:empresa-exemplo", "personio:empresa-exemplo"],
  ])("%s → %s", (input, key) => {
    expect(parseBoardInput(input)?.key).toBe(key);
  });

  it.each([
    "https://www.smartrecruiters.com/recruiting-software",
    // Endereço curto de uma vaga: não diz de que empresa ela é.
    "https://apply.workable.com/j/C2BF69F889",
    "https://www.workable.com/pricing",
    "https://recruitee.com",
    "https://docs.recruitee.com/reference/offers",
    "https://www.personio.de/preise",
    "https://empresa.example.com/vagas",
    "recruitee:nome.com.ponto",
    "personio:x@outro.example",
    "smartrecruiters:eu:empresa",
  ])("recusa %s", (input) => {
    expect(parseBoardInput(input)).toBeNull();
  });

  it("volta da referência para o endereço que a pessoa conhece", () => {
    expect(["smartrecruiters:bosch", "workable:neowork", "recruitee:channable", "personio:personio", "lever:eu:x1"].map(boardUrl)).toEqual([
      "careers.smartrecruiters.com/bosch",
      "apply.workable.com/neowork",
      "channable.recruitee.com",
      "personio.jobs.personio.de",
      "jobs.eu.lever.co/x1",
    ]);
  });

  it("quadro inexistente ou sem vaga: diz qual sistema e qual empresa", async () => {
    stubFetch((url) => (url.hostname === "api.smartrecruiters.com" ? { body: { offset: 0, limit: 1, totalFound: 0, content: [] } } : { status: 404 }));
    await expect(verifyBoard(parseBoardKey("smartrecruiters:nada")!)).rejects.toThrow("Não encontramos vagas de “nada” no SmartRecruiters. Confira o endereço do quadro.");
    await expect(verifyBoard(parseBoardKey("recruitee:nada")!)).rejects.toThrow("Não encontramos vagas de “nada” no Recruitee.");
    await expect(verifyBoard(parseBoardKey("personio:nada")!)).rejects.toMatchObject({ kind: "not_found" });
  });
});

describe("SmartRecruiters", () => {
  const { page, detail } = json("smartrecruiters.json");
  type Item = { id: string; name: string; releasedDate: string };
  /** `known` com as mesmas datas da lista, como fica depois de uma leitura. */
  const remember = (items: Item[], patch: Partial<KnownPosting> = {}) => async () => new Map(items.map((p) => [p.id, { title: p.name, postedAt: new Date(p.releasedDate), described: true, ...patch }]));
  const serve = (list: Item[], total = list.length) =>
    stubFetch((url) => {
      if (!url.pathname.endsWith("/postings")) return { body: { ...detail, id: url.pathname.split("/").at(-1) } };
      const [offset, limit] = [Number(url.searchParams.get("offset")), Number(url.searchParams.get("limit"))];
      return { body: { offset, limit, totalFound: total, content: list.slice(offset, offset + limit) } };
    });
  const many = (n: number): Item[] => Array.from({ length: n }, (_, i) => ({ ...page.content[1], id: `7440${String(n - i).padStart(6, "0")}`, name: `Vaga ${n - i}`, releasedDate: new Date(Date.UTC(2026, 11, 20) - i * 3_600_000).toISOString() }));

  it("primeira leitura: abre cada vaga para pegar o texto, com o que a pessoa vai fazer na frente", async () => {
    const calls = serve(page.content);
    const { postings, covered, seen, note } = await fetchSmartRecruiters("boschgroup", "Bosch Group", none);
    expect(calls.map((c) => c.url.replace("https://api.smartrecruiters.com/v1/companies/boschgroup/postings", ""))).toEqual(["?limit=100&offset=0", "/744000168706195", ...page.content.slice(1).map((p: Item) => `/${p.id}`)]);
    expect([covered, seen, note]).toEqual([[{ since: null }], [], undefined]);

    const [sales, pune, homburg] = postings.map((p) => norm("smartrecruiters", p));
    expect(sales).toMatchObject({ company: "Bosch Group", countryCodes: ["DE"], locationText: "München, BY, Germany", workMode: "HYBRID", seniority: "SENIOR", employmentText: "Tempo integral", language: "de" });
    expect(sales!.url).toBe("https://jobs.smartrecruiters.com/BoschGroup/744000168706195");
    expect(sales!.description!.startsWith("Stellenbeschreibung\n• Technische Expertenberatung")).toBe(true);
    expect(sales!.description!.indexOf("Unternehmensbeschreibung")).toBeGreaterThan(sales!.description!.indexOf("Qualifikationen"));
    // Nem remota nem híbrida: a modalidade não foi informada, e o Farol não supõe que é presencial.
    expect(pune).toMatchObject({ countryCodes: ["IN"], workMode: null });
    // "Entry level" é do sistema da empresa; "Associate" e "Mid-Senior level" não dizem o nível.
    expect(homburg!.seniority).toBe("JUNIOR");
  });

  it("leituras seguintes: só abre o que é novo ou mudou", async () => {
    const calls = serve(page.content);
    const known = await remember(page.content)();
    known.delete(page.content[2].id);
    known.set(page.content[1].id, { ...known.get(page.content[1].id)!, title: "Título antigo" });
    const { postings, seen } = await fetchSmartRecruiters("boschgroup", null, async () => known);
    expect(seen).toEqual([page.content[0].id]);
    expect(postings.map((p) => p.externalId)).toEqual([page.content[1].id, page.content[2].id]);
    expect(calls).toHaveLength(3);
  });

  it("muitas vagas novas: abre as mais recentes, e as que sobram entram sem texto sem apagar o que já existe", async () => {
    const list = many(SMARTRECRUITERS_DETAILS + 30);
    const calls = serve(list);
    const known = await remember(list.slice(-10), { title: "Outro título" })();
    const { postings, seen, covered } = await fetchSmartRecruiters("bosch", null, async () => known);
    expect(calls.filter((c) => !c.url.includes("?"))).toHaveLength(SMARTRECRUITERS_DETAILS);
    expect(postings.filter((p) => p.description)).toHaveLength(SMARTRECRUITERS_DETAILS);
    expect(postings).toHaveLength(list.length - 10);
    // As 10 mais antigas mudaram, mas não couberam nesta leitura: continuam com o texto que têm.
    expect(seen).toEqual(list.slice(-10).map((p) => p.id));
    expect(covered).toEqual([{ since: null }]);
  });

  it("quadro grande: acompanha as mais recentes e diz que as outras ficaram de fora", async () => {
    const list = many(SMARTRECRUITERS_MAX + 250);
    serve(list);
    const kept = list.slice(0, SMARTRECRUITERS_MAX);
    const { postings, seen, covered, note } = await fetchSmartRecruiters("bosch", null, remember(kept));
    expect([postings.length, seen!.length]).toEqual([0, SMARTRECRUITERS_MAX]);
    // Só dá para concluir que uma vaga saiu do ar se ela for mais nova do que a última lida.
    expect(covered).toEqual([{ since: new Date(kept.at(-1)!.releasedDate) }]);
    expect(note).toBe("O Farol acompanha as 1.000 vagas mais recentes das 1.250 deste quadro.");
  });

  it("limite da fonte no meio dos textos: para de abrir vagas e guarda o resto sem texto", async () => {
    const list = many(20);
    let details = 0;
    const calls = stubFetch((url) => {
      if (url.pathname.endsWith("/postings")) return { body: { offset: 0, limit: 100, totalFound: 20, content: list } };
      return ++details > 4 ? { status: 429 } : { body: detail };
    });
    const { postings } = await fetchSmartRecruiters("bosch", null, none);
    expect(postings).toHaveLength(20);
    expect(postings.filter((p) => p.description)).toHaveLength(4);
    expect(calls.length).toBeLessThan(12);
  });
});

describe("Workable, Recruitee e Personio", () => {
  it("Workable: país de cada vaga, jornada e nível só quando a escala diz alguma coisa", () => {
    const raws = parseWorkable(json("workable.json"), null);
    const [account, community, assistant] = raws.map((r) => norm("workable", r));
    expect(account).toMatchObject({ externalId: "C2BF69F889", company: "NeoWork", url: "https://apply.workable.com/j/C2BF69F889", workMode: "REMOTE", remoteScope: ["CO"], seniority: null, employmentText: "Tempo integral" });
    expect(community!.employmentText).toBe("Meio período");
    expect(assistant!.seniority).toBe("JUNIOR");
    expect(account!.description).not.toMatch(/<\w/);
    // "2026-10-22", sem a hora: é o dia 22 aqui também, e não as 21h do dia 21.
    expect(account!.postedAt).toEqual(new Date("2026-10-22T03:00:00Z"));
  });

  it("Workable: um local que a empresa escondeu não aparece", () => {
    const source = json("workable.json");
    const [open, hidden] = [{ country: "Brazil", countryCode: "BR", city: "Recife", region: "Pernambuco", hidden: false }, { country: "Chile", countryCode: "CL", city: "Santiago", region: null, hidden: true }];
    const job = { ...source.jobs[0], telecommuting: false, country: "Brazil", city: "Recife", state: "" };
    const parse = (locations: unknown[]) => norm("workable", parseWorkable({ name: "Empresa", jobs: [{ ...job, locations }] }, null)[0]!);
    expect(parse([open, hidden])).toMatchObject({ locationText: "Recife, Pernambuco, Brazil", countryCodes: ["BR"], workMode: null });
    expect(parse([hidden])).toMatchObject({ locationText: null, countryCodes: [] });
  });

  it("Recruitee: contrato, salário mensal, modalidade e o endereço da própria empresa", () => {
    const [france, support] = parseRecruitee(json("recruitee.json"), "channable", null).map((r) => norm("recruitee", r));
    expect(france).toMatchObject({
      company: "Channable",
      countryCodes: ["NL"],
      workMode: "HYBRID",
      contractType: "FIXED_TERM",
      employmentText: "Tempo integral",
      salaryMin: 3750,
      salaryMax: 5250,
      salaryCurrency: "EUR",
      salaryPeriod: "MONTH",
    });
    expect(france!.externalId).toMatch(/^channable:\d+$/);
    expect(new URL(france!.url).hostname).toBe("jobs.channable.com");
    expect(support).toMatchObject({ contractType: "PERMANENT", seniority: "JUNIOR", requiredLanguages: ["fr:FLUENT"] });
  });

  it("Personio: lê o XML, com vários escritórios, estágio e textos em blocos", () => {
    const [executive, student] = parsePersonio(file("personio.xml"), "personio", "Personio").map((r) => norm("personio", r));
    expect(executive).toMatchObject({
      externalId: "personio:2919688",
      title: "(Senior) Account Executive DACH - New Logo - Mid Market (d/f/m)",
      company: "Personio SE & Co. KG",
      locationText: "Munich; Berlin",
      countryCodes: ["DE"],
      contractType: "PERMANENT",
      url: "https://personio.jobs.personio.de/job/2919688",
    });
    // "full-or-part-time" é uma escolha de quem se candidata, não uma jornada só.
    expect(executive!.employmentText).toBe("Tempo integral ou meio período");
    expect(executive!.postedAt).toEqual(new Date("2026-12-03T10:48:29Z"));
    expect(executive!.description).toMatch(/^The Role: How you'll make an impact at Personio\nThis position is office-based hybrid/);
    expect(student).toMatchObject({ contractType: "INTERNSHIP", category: "INTERNSHIP", employmentText: "Meio período", tags: ["FLS", "accounting and finance"] });
  });

  it("Personio: o texto que não existe em inglês vem no idioma da empresa, e o endereço .com é a segunda tentativa", async () => {
    const empty = file("personio.xml").replace(/<jobDescriptions>[\s\S]*?<\/jobDescriptions>/, "<jobDescriptions></jobDescriptions>");
    const calls = stubFetch((url) => (url.hostname.endsWith(".de") ? { status: 404 } : { body: url.search ? empty : file("personio.xml").replace("The Role: How", "Deine Rolle: Wie") }));
    const jobs = await fetchPersonio("personio", "Personio");
    expect(calls.map((c) => c.url)).toEqual(["de/xml?language=en", "com/xml?language=en", "de/xml", "com/xml"].map((end) => `https://personio.jobs.personio.${end}`));
    // O nome da empresa está no endereço do servidor: nada de seguir para outro site.
    expect(calls.every((c) => c.init.redirect === "error")).toBe(true);
    expect(jobs.map((j) => j.description?.slice(0, 8))).toEqual(["Deine Ro", "The Role"]);
  });

  it("respostas fora do formato viram erro da fonte, e um endereço estranho no XML não vira link", async () => {
    expect(() => parseWorkable({ error: "x" }, null)).toThrow(SourceError);
    expect(() => parseRecruitee([], "x", null)).toThrow(SourceError);
    expect(() => parsePersonio("<html></html>", "x", null)).toThrow(SourceError);
    const other = file("personio.xml").replace("https://personio.jobs.personio.de/job/2919688", "https://example.com/entrar");
    expect(parsePersonio(other, "personio", null)[0]!.url).toBe("https://personio.jobs.personio.de/job/2919688");
  });

  it("quadro lido inteiro: o que não veio saiu do ar", async () => {
    stubFetch(() => ({ body: json("recruitee.json") }));
    const reading = await readBoard(parseBoardKey("recruitee:channable")!, null, none);
    expect(reading).toMatchObject({ covered: [{}] });
    expect(reading.postings).toHaveLength(2);
  });
});
