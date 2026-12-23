import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchGithub, GITHUB_COMMUNITIES, markdownToText, parseGithubIssues } from "@/modules/sources/connectors/github";
import { parseJobicy, searchJobicy } from "@/modules/sources/connectors/jobicy";
import { parseJobTech, searchJobTech } from "@/modules/sources/connectors/jobtech";
import { fetchRemoteOk, parseRemoteOk, repairEncoding } from "@/modules/sources/connectors/remoteok";
import { detectLanguage, detectRequiredLanguages, detectRestrictions, detectSeniority, levelHints } from "@/modules/sources/classify";
import { fetchJson, USER_AGENT } from "@/modules/sources/http";
import { parseLocation } from "@/modules/sources/location";
import { normalizePosting } from "@/modules/sources/normalize";
import { SourceError, type RawPosting, type SourceKey } from "@/modules/sources/types";

/**
 * Listas públicas e buscas sem chave. As fixtures do Remote OK, do Jobicy e do serviço sueco são respostas
 * reais, com poucos itens, textos cortados e sem contatos. As issues do GitHub são fictícias, no formato da
 * documentação oficial da API e dos modelos que as comunidades usam.
 */

const fixture = (name: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, "../fixtures/sources", name), "utf8"));
const norm = (source: SourceKey, raw: RawPosting) => normalizePosting(source, raw)!;

const NOW = new Date("2026-12-23T12:00:00Z");
beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Remote OK", () => {
  it("lê as vagas, pula os termos do primeiro item e leva à página do Remote OK", () => {
    const [lead, researcher, brazil, counsel] = parseRemoteOk(fixture("remoteok.json")).map((r) => norm("remoteok", r));
    expect(lead).toMatchObject({ title: "Incident and Security Operations Lead", workMode: "REMOTE", remoteScope: ["CA"], salaryMin: 110000, salaryMax: 130000, salaryCurrency: "USD", salaryPeriod: "YEAR" });
    // Termos da API: o link vai para a vaga no Remote OK.
    expect(new URL(lead!.url).hostname).toMatch(/remoteok\.com$/i);
    expect(lead!.sourceUrl).toBe(lead!.url);
    // "All Locations" é o mundo todo; valor 0 é salário não informado; as etiquetas genéricas ficam de fora.
    expect(researcher).toMatchObject({ remoteScope: ["WORLDWIDE"], salaryMin: null, salaryMax: null, tags: [] });
    expect(brazil!.remoteScope).toEqual(["BR"]);
    expect(counsel!.title).toBe("Senior Counsel II – Development Legal Business Partner");
  });

  it("tira a frase de controle, que valeria para o servidor e não para a pessoa", () => {
    for (const raw of parseRemoteOk(fixture("remoteok.json"))) {
      expect(raw.description).toBeTruthy();
      expect(raw.description).not.toMatch(/Please mention|MjAz|beta feature/);
    }
  });

  it("conserta só os acentos quebrados", () => {
    const broken = Buffer.from("São Paulo – “café” 5 €", "utf8").toString("latin1");
    expect(repairEncoding(broken)).toBe("São Paulo – “café” 5 €");
    for (const fine of ["São Paulo – “café”", "Ação e reação", "Zürich", "Ã", "naïve"]) expect(repairEncoding(fine)).toBe(fine);
  });

  it("sem local, a vaga fica sem local identificado; lista vazia é erro da fonte", async () => {
    const job = { id: "1", url: "https://remoteok.com/remote-jobs/1", position: "Editor", location: "", date: "2026-12-20T00:00:00+00:00" };
    expect(norm("remoteok", parseRemoteOk([{ legal: "x" }, job])[0]!)).toMatchObject({ locationText: null, remoteScope: [], company: null });
    vi.stubGlobal("fetch", async () => Response.json([{ legal: "x" }]));
    await expect(fetchRemoteOk()).rejects.toMatchObject({ kind: "invalid_response" });
  });
});

describe("Jobicy", () => {
  it("países aceitos, salário na moeda da vaga, nível e data em que sai do ar", () => {
    const [data, contract, backend, testing] = parseJobicy(fixture("jobicy.json")).map((r) => norm("jobicy", r));
    expect(data).toMatchObject({ remoteScope: ["CA", "US"], salaryMin: 146500, salaryMax: 192000, salaryCurrency: "USD", salaryPeriod: "YEAR", employmentText: "Tempo integral" });
    expect(data!.expiresAt?.toISOString().slice(0, 10)).toBe("2027-01-22");
    expect(contract).toMatchObject({ remoteScope: ["BR"], contractType: "FREELANCE", seniority: "SENIOR" });
    expect(backend).toMatchObject({ remoteScope: ["EUROPE"], seniority: "MID", salaryCurrency: "GBP" });
    expect(testing).toMatchObject({ remoteScope: ["WORLDWIDE"], seniority: null });
    expect(new URL(data!.url).hostname).toBe("jobicy.com");
  });

  it("“Director” não vira liderança: o site usa esse nível em vagas técnicas", () => {
    const base = fixture("jobicy.json").jobs[2];
    const level = (jobLevel: string, jobTitle = base.jobTitle) => norm("jobicy", parseJobicy({ jobs: [{ ...base, jobLevel, jobTitle }] })[0]!).seniority;
    expect([level("Director"), level("Entry-Level, Junior"), level("Senior"), level("Any"), level("Director", "Director of Engineering")]).toEqual([null, "JUNIOR", "SENIOR", null, "LEAD"]);
  });

  it("consulta só com a palavra-chave e identificação genérica", async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push([String(url), init]);
      return Response.json({ jobs: [] });
    });
    expect(await searchJobicy("engenheiro de dados")).toEqual([]);
    expect(calls[0]![0]).toBe("https://jobicy.com/api/jobs?count=100&tag=engenheiro+de+dados");
    expect((calls[0]![1].headers as Record<string, string>)["user-agent"]).toBe(USER_AGENT);
    expect(() => parseJobicy({ error: "x" })).toThrow(SourceError);
  });
});

describe("Serviço público de empregos da Suécia", () => {
  it("modalidade, contrato e local em sueco, com os horários da Suécia", () => {
    const [bank, embedded, junior] = parseJobTech(fixture("jobtech.json")).map((r) => norm("jobtech", r));
    expect(bank).toMatchObject({
      company: "Skandinaviska Enskilda Banken AB",
      locationText: "Solna, Stockholms län, Sverige",
      countryCodes: ["SE"],
      workMode: "HYBRID",
      contractType: "PERMANENT",
      employmentText: "Tempo integral",
      language: "en",
      url: "https://arbetsformedlingen.se/platsbanken/annonser/31893864",
    });
    // 16:53 em Estocolmo, no horário de inverno.
    expect(bank!.postedAt).toEqual(new Date("2026-12-22T15:53:00Z"));
    expect(embedded).toMatchObject({ workMode: "REMOTE", remoteScope: ["SE"], contractType: "FIXED_TERM", seniority: "SENIOR", language: "sv" });
    expect(junior).toMatchObject({ seniority: "JUNIOR", language: "sv", tags: expect.arrayContaining(["Data/IT"]) });
  });

  it("anúncio retirado e vaga fora da Suécia", () => {
    const hit = fixture("jobtech.json").hits[0];
    expect(parseJobTech({ hits: [{ ...hit, removed: true }] })).toEqual([]);
    const abroad = norm("jobtech", parseJobTech({ hits: [{ ...hit, workplace_address: { municipality: null, city: "Oslo", region: null, country: "Norge" } }] })[0]!);
    expect(abroad).toMatchObject({ countryCodes: ["NO"], locationText: "Oslo, Norge" });
  });

  it("pede só os campos da vaga, sem os contatos, e a idade máxima em minutos", async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push([String(url), init]);
      return Response.json({ total: { value: 0 }, hits: [] });
    });
    await searchJobTech({ keyword: "data engineer", maxDaysOld: 7 });
    const [url, init] = calls[0]!;
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ q: "data engineer", limit: "50", sort: "pubdate-desc", "published-after": "10080" });
    const headers = init.headers as Record<string, string>;
    expect(headers["x-fields"]).not.toMatch(/contact|phone|email|application_details/);
    expect(headers["x-feature-freetext-bool-method"]).toBe("and");
  });

  it("sueco: idioma do anúncio, nível exigido, senioridade e restrições", () => {
    const ad = "Vi söker en utvecklare som vill arbeta med våra system. Du har erfarenhet av Java och goda kunskaper i svenska och engelska. Det är meriterande om du även arbetar inom offentlig sektor.";
    expect(detectLanguage(ad)).toBe("sv");
    // Dinamarquês e norueguês são parecidos, mas não são identificados: melhor não dizer do que errar.
    expect(detectLanguage("Vi søger en udvikler til vores team i København. Du har erfaring med Java og kan arbejde selvstændigt, og du er god til at samarbejde med andre.")).not.toBe("sv");
    expect(detectRequiredLanguages("Flytande svenska i tal och skrift. God engelska.")).toEqual([{ lang: "sv", demand: "FLUENT" }, { lang: "en", demand: "FLUENT" }]);
    expect(detectRequiredLanguages("Swedish or English native speaker; svenska som modersmål").map((l) => l.lang)).toContain("en");
    expect(["Erfaren systemutvecklare", "Enhetschef IT", "Praktikant till HR", "Praktik inom rekrytering", "Veterinär blandad praktik", "Nyexaminerad ingenjör"].map((t) => detectSeniority(t))).toEqual(["SENIOR", "LEAD", "INTERN", "INTERN", null, "JUNIOR"]);
    expect(detectRestrictions("Krav: B-körkort. Du ska ha fyllt 18 år och kunna arbeta nattskift.")).toEqual(["ADULT_ONLY", "NIGHT", "DRIVING"]);
    expect([parseLocation("Göteborg, distans").workMode, parseLocation("Malmö (hybridarbete)").workMode, parseLocation("Uppsala, på plats").workMode]).toEqual(["REMOTE", "HYBRID", "ONSITE"]);
  });
});

describe("comunidades no GitHub", () => {
  const issue = (patch: Record<string, unknown>) => ({
    number: 101,
    title: "[São Paulo] Back-End Developer @ Empresa Exemplo",
    html_url: "https://github.com/backend-br/vagas/issues/101",
    body: "Texto da vaga",
    labels: [],
    created_at: "2026-12-20T14:00:00Z",
    user: { login: "pessoa-exemplo" },
    ...patch,
  });
  const read = (patch: Record<string, unknown>) => {
    const [raw] = parseGithubIssues([issue(patch)], "backend-br/vagas");
    return norm("github", raw!);
  };

  it("formato do modelo: local entre colchetes, cargo e empresa", () => {
    const p = read({});
    expect(p).toMatchObject({
      externalId: "backend-br/vagas#101",
      title: "Back-End Developer",
      company: "Empresa Exemplo",
      locationText: "São Paulo",
      countryCodes: ["BR"],
      workMode: null,
      url: "https://github.com/backend-br/vagas/issues/101",
    });
    expect(JSON.stringify(p)).not.toContain("pessoa-exemplo");
  });

  it.each([
    ["[Remoto] Desenvolvedor(a) Java Pleno na Empresa Exemplo", { title: "Desenvolvedor(a) Java Pleno", company: "Empresa Exemplo", workMode: "REMOTE", remoteScope: ["BR"], seniority: "MID" }],
    ["[São Paulo - Híbrido] Analista de Dados na Exemplo Tecnologia", { title: "Analista de Dados", company: "Exemplo Tecnologia", workMode: "HYBRID", countryCodes: ["BR"] }],
    ["[Remoto/CLT] Desenvolvedor Back-end Sênior @ Exemplo S.A.", { company: "Exemplo S.A.", workMode: "REMOTE", contractType: "CLT", seniority: "SENIOR" }],
    // "na Europa", "em São Paulo" e "no Brasil" dizem onde é a vaga, e não o nome da empresa.
    ["Pessoa Desenvolvedora em São Paulo", { title: "Pessoa Desenvolvedora em São Paulo", company: null }],
    ["[Remoto] Engenheira de Software na Europa", { title: "Engenheira de Software na Europa", company: null }],
    ["[Lisboa] Developer @ Exemplo Lda", { countryCodes: ["PT"], company: "Exemplo Lda" }],
    ["[CLT] [Pleno] Desenvolvedor PHP", { locationText: null, countryCodes: ["BR"], contractType: "CLT", seniority: "MID" }],
  ])("%s", (title, expected) => {
    expect(read({ title })).toMatchObject(expected);
  });

  it("etiquetas: contrato, nível e modalidade só quando há uma opção marcada", () => {
    expect(read({ title: "Desenvolvedor Front-end", labels: [{ name: "PJ" }, { name: "Pleno" }, "Remoto"] })).toMatchObject({ contractType: "PJ", seniority: "MID", workMode: "REMOTE" });
    expect(read({ title: "Desenvolvedor Front-end", labels: ["CLT", "PJ", "Júnior", "Pleno", "Remoto", "Híbrido"] })).toMatchObject({ contractType: null, seniority: null, workMode: null });
    expect(read({ title: "Programa de talentos", labels: ["Estágio"] })).toMatchObject({ contractType: "INTERNSHIP", category: "INTERNSHIP" });
  });

  it("pull requests e publicações que a comunidade encerrou ficam de fora", () => {
    const list = [issue({ pull_request: { url: "x" } }), issue({ labels: ["Stale"] }), issue({ labels: ["link-quebrado"] }), issue({ labels: ["em-triagem"], number: 7 }), issue({ html_url: undefined })];
    expect(parseGithubIssues(list, "backend-br/vagas").map((p) => p.externalId)).toEqual(["backend-br/vagas#7"]);
    expect(() => parseGithubIssues({ message: "Not Found" }, "x/y")).toThrow(SourceError);
  });

  it("Markdown vira texto: sem instruções do modelo, sem opções não marcadas e com os links à vista", () => {
    const body = [
      "<!-- Leia as regras antes de publicar -->",
      "## Descrição da vaga",
      "",
      "Buscamos uma pessoa para o time de **pagamentos**, com `Node.js` e _TypeScript_.",
      "",
      "- [x] Remoto",
      "- [ ] Presencial",
      "* Plano de saúde",
      "",
      "---",
      "## Como se candidatar",
      "Envie para [vagas@example.com](mailto:vagas@example.com) ou use o [formulário](https://example.com/vaga?a=1&b=2).",
      "![logo](https://example.com/logo.png)",
      "## Labels",
      "<!-- retire os labels que não fazem sentido à vaga -->",
      "- CLT",
      "- PJ",
      "- Alocado",
    ].join("\r\n");
    expect(markdownToText(body)).toBe(
      [
        "Descrição da vaga",
        "",
        "Buscamos uma pessoa para o time de pagamentos, com Node.js e TypeScript.",
        "",
        "• Remoto",
        "• Plano de saúde",
        "",
        "Como se candidatar",
        "Envie para vagas@example.com ou use o formulário (https://example.com/vaga?a=1&b=2).",
      ].join("\n"),
    );
    expect(markdownToText("Texto com <b>HTML</b> e snake_case_no_meio, 2 * 3 * 4 e C#")).toBe("Texto com HTML e snake_case_no_meio, 2 * 3 * 4 e C#");
    expect(markdownToText("Acesse <https://example.com/vaga> e boa sorte")).toBe("Acesse https://example.com/vaga e boa sorte");
    expect(markdownToText(null)).toBe("");
    // Texto feito para travar expressões mal escritas.
    const started = performance.now();
    markdownToText(`${"[".repeat(10_000)}${"*a ".repeat(3_000)}${"<!--".repeat(1_000)}`);
    markdownToText(`${"**".repeat(5_000)}x${"_ ".repeat(5_000)}`);
    markdownToText("- - - ".repeat(3_000) + "x");
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  const community = (url: string) => /repos\/([^/]+\/[^/]+)\/issues/.exec(url)![1]!;

  it("lê cada comunidade; numa página cheia, só vale concluir sobre as mais novas", async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push([String(url), init]);
      const full = community(url) === "frontendbr/vagas";
      return Response.json(Array.from({ length: full ? 100 : 2 }, (_, i) => issue({ number: 500 - i, created_at: new Date(Date.UTC(2026, 11, 20) - i * 86_400_000).toISOString() })));
    });
    const { postings, covered, failed } = await fetchGithub(null);
    expect(new Set(calls.map(([u]) => community(u)))).toEqual(new Set(GITHUB_COMMUNITIES));
    expect(calls[0]![0]).toContain("?state=open&sort=created&direction=desc&per_page=100");
    expect(calls[0]![1].headers).not.toHaveProperty("authorization");
    expect(postings).toHaveLength(100 + 2 * (GITHUB_COMMUNITIES.length - 1));
    expect(covered.find((c) => c.prefix === "frontendbr/vagas#")!.since).toEqual(new Date(Date.UTC(2026, 11, 20) - 99 * 86_400_000));
    expect(covered.find((c) => c.prefix === "backend-br/vagas#")!.since).toBeNull();
    expect(failed).toBeUndefined();
  });

  it("comunidade sem resposta: o resto vale, e a leitura fica marcada como incompleta", async () => {
    vi.stubGlobal("fetch", async (url: string) => (community(url) === "pydevbr/vagas" ? new Response("", { status: 404 }) : Response.json([issue({})])));
    const { postings, covered, failed } = await fetchGithub("token-de-teste");
    expect(postings).toHaveLength(GITHUB_COMMUNITIES.length - 1);
    expect(covered.some((c) => c.prefix === "pydevbr/vagas#")).toBe(false);
    expect(failed).toBe("Sem resposta de pydevbr/vagas: GitHub: não encontrado (HTTP 404).");
  });

  it("token recusado: lê sem ele, com um aviso, em vez de perder a fonte", async () => {
    const refused: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (!(init.headers as Record<string, string>).authorization) return Response.json([issue({})]);
      refused.push(url);
      return new Response("", { status: 401 });
    });
    const { postings, covered, failed, note } = await fetchGithub("token-vencido");
    expect(postings).toHaveLength(GITHUB_COMMUNITIES.length);
    expect(covered).toHaveLength(GITHUB_COMMUNITIES.length);
    expect(failed).toBeUndefined();
    expect(note).toContain("GITHUB_TOKEN");
    // Só as consultas que já tinham saído com o token são repetidas.
    expect(refused.length).toBeLessThanOrEqual(3);
  });

  it("limite do GitHub: para de consultar e espera a hora que ele informa", async () => {
    let calls = 0;
    const reset = Math.floor(NOW.getTime() / 1000) + 1_800;
    vi.stubGlobal("fetch", async () => {
      calls++;
      return new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) } });
    });
    await expect(fetchGithub(null)).rejects.toMatchObject({ kind: "rate_limited", retryAt: new Date(reset * 1000) });
    expect(calls).toBeLessThanOrEqual(3);
  });
});

describe("limites e níveis informados pelas fontes", () => {
  const answer = (status: number, headers: Record<string, string> = {}) => {
    vi.stubGlobal("fetch", async () => new Response("", { status, headers }));
    return fetchJson("https://example.com/api", "Fonte", { retry: false }).then(
      () => null,
      (err: SourceError) => [err.kind, err.retryAt?.toISOString() ?? null],
    );
  };

  it("Retry-After em segundos ou data; 403 só é limite quando a fonte diz que é", async () => {
    expect(await answer(429, { "retry-after": "120" })).toEqual(["rate_limited", "2026-12-23T12:02:00.000Z"]);
    expect(await answer(429, { "retry-after": "Wed, 23 Dec 2026 15:00:00 GMT" })).toEqual(["rate_limited", "2026-12-23T15:00:00.000Z"]);
    expect(await answer(429)).toEqual(["rate_limited", null]);
    expect(await answer(403, { "retry-after": "60" })).toEqual(["rate_limited", "2026-12-23T12:01:00.000Z"]);
    expect(await answer(403, { "x-ratelimit-remaining": "12" })).toEqual(["auth", null]);
  });

  it("escala do LinkedIn: o que junta níveis diferentes não vale como pista", () => {
    expect(levelHints("Mid-Senior level", "Associate", "Not Applicable", null, "")).toEqual([]);
    expect(levelHints("Internship", "Entry level", "Executive")).toEqual(["intern", "entry level", "executive"]);
  });
});
