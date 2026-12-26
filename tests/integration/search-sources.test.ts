import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { EMPTY_SEARCH, type JobSearch } from "@/modules/job-search/criteria";
import { operationSchema } from "@/modules/operations/schemas";
import { operationDraft, OperationError, createOperation } from "@/modules/operations/service";
import { sourceDetail, unusedSources } from "@/modules/operations/options";
import { updateOperation } from "@/modules/operations/service";
import { parseFilters } from "@/modules/opportunities/filters";
import { listMatches, setAdText } from "@/modules/opportunities/service";
import { ensureFeeds, refreshFeed } from "@/modules/search/feeds";
import { runOperation } from "@/modules/search/runner";
import { usageToday } from "@/modules/search/usage";
import { GITHUB_COMMUNITIES } from "@/modules/sources/connectors/github";
import { jobOperation, META, makeProfile, makeUser, resetDatabase } from "./helpers";

/** Fontes da Fase 7 no banco: o que cada leitura grava, o que ela encerra e o que ela não pode concluir. */

const text = (name: string) => readFileSync(path.join(import.meta.dirname, "../fixtures/sources", name), "utf8");
const fixture = (name: string) => JSON.parse(text(name));
/** Meio da hora: o Jobicy pede para não ser consultado na virada. */
const NOW = new Date("2026-12-23T15:20:00Z");
const MIN = 60_000;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MIN);

type Answer = { status?: number; body?: unknown; text?: string; headers?: Record<string, string> };
function answer(respond: (url: URL) => Answer): URL[] {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    const { status = 200, body = {}, text, headers } = respond(url);
    return new Response(text ?? JSON.stringify(body), { status, headers });
  });
  return calls;
}

const input = (over: Record<string, unknown> = {}) => jobOperation({ name: "Backend", keywords: ["back-end"], sources: ["github"], ...over });

const issue = (repo: string, number: number, daysAgo: number, title = `[São Paulo] Pessoa Back-End ${number} @ Empresa ${number}`) => ({
  number,
  title,
  html_url: `https://github.com/${repo}/issues/${number}`,
  body: "## Descrição da vaga\nTexto da vaga.",
  labels: ["CLT"],
  created_at: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
});
const repoOf = (url: URL) => /^\/repos\/([^/]+\/[^/]+)\/issues$/.exec(url.pathname)?.[1] ?? "";
const open = async (feedKey: string) => (await prisma.opportunity.findMany({ where: { feedKey, closedAt: null }, select: { externalId: true }, orderBy: { externalId: "asc" } })).map((o) => o.externalId);
const feed = (key: string) => prisma.sourceFeed.findUniqueOrThrow({ where: { key } });

beforeEach(async () => {
  await resetDatabase();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("comunidades no GitHub", () => {
  const [first, second] = [GITHUB_COMMUNITIES[0]!, GITHUB_COMMUNITIES[1]!];

  it("encerra o que saiu de cada comunidade lida e não conclui nada sobre a que não respondeu", async () => {
    await ensureFeeds(["github"]);
    answer((url) => ({ body: repoOf(url) === first ? [issue(first, 3, 1), issue(first, 2, 2)] : repoOf(url) === second ? [issue(second, 9, 1)] : [] }));
    expect(await refreshFeed("github")).toMatchObject({ status: "ok", fetched: 3, created: 3, closed: 0 });
    expect(await feed("github")).toMatchObject({ lastStatus: "ok", itemCount: 3, note: null, nextFetchAt: later(180 - 15) });

    // A nº 2 foi fechada na primeira comunidade; a segunda está fora do ar.
    answer((url) => (repoOf(url) === second ? { status: 404 } : { body: repoOf(url) === first ? [issue(first, 3, 1)] : [] }));
    const partial = await refreshFeed("github", later(180));
    expect(partial).toMatchObject({ status: "partial", closed: 1, message: `Sem resposta de ${second}: GitHub: não encontrado (HTTP 404).` });
    expect(await open("github")).toEqual([`${first}#3`, `${second}#9`].sort());
    expect(await feed("github")).toMatchObject({ lastStatus: "partial", itemCount: 2, consecutiveErrors: 0, lastError: partial.message });
  });

  it("página cheia: o que é mais antigo que a última publicação lida continua aberto", async () => {
    await ensureFeeds(["github"]);
    const page = (from: number) => Array.from({ length: 100 }, (_, i) => issue(first, from - i, 200 - (from - i)));
    answer((url) => ({ body: repoOf(url) === first ? page(101) : [] }));
    await refreshFeed("github");
    // Chegou a nº 102; a nº 50 foi fechada, e a nº 2 só caiu para a segunda página.
    answer((url) => ({ body: repoOf(url) === first ? [...page(102).filter((i) => i.number !== 50), issue(first, 2.5, 197.5)].slice(0, 100) : [] }));
    expect((await refreshFeed("github", later(180))).closed).toBe(1);
    const ids = await open("github");
    expect(ids).toContain(`${first}#2`);
    expect(ids).not.toContain(`${first}#50`);
  });

  it("limite atingido: volta na hora que o GitHub informa, e as vagas lidas continuam valendo", async () => {
    await ensureFeeds(["github"]);
    answer((url) => ({ body: repoOf(url) === first ? [issue(first, 1, 1)] : [] }));
    await refreshFeed("github");
    answer(() => ({ status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(later(40).getTime() / 1000) } }));
    expect(await refreshFeed("github", NOW)).toMatchObject({ status: "rate_limited" });
    expect(await feed("github")).toMatchObject({ lastStatus: "rate_limited", nextFetchAt: later(40) });
    expect(await open("github")).toHaveLength(1);
  });
});

describe("IEL Carreiras", () => {
  const PAGE = text("iel-es.html");
  /** O portal com as páginas de alguns estados; um número é um código de erro. */
  const serve = (pages: Record<string, string | number>) =>
    answer(({ pathname }) => {
      if (pathname === "/robots.txt") return { text: "User-agent: *\nDisallow: /api/" };
      if (pathname === "/sitemap.xml") return { text: Object.keys(pages).map((state) => `<loc>https://carreiras.iel.org.br/${state}/vaga/estagio/1/vaga</loc>`).join("") };
      const page = pages[pathname.slice(1)] ?? 404;
      return typeof page === "number" ? { status: page } : { text: page };
    });

  it("encerra as vagas do estado que saiu do mapa e não conclui nada sobre o que não respondeu", async () => {
    await ensureFeeds(["iel"]);
    serve({ ES: PAGE, MG: PAGE });
    expect(await refreshFeed("iel")).toMatchObject({ status: "ok", fetched: 10, created: 10, closed: 0 });
    expect(await feed("iel")).toMatchObject({ itemCount: 10, note: "Estados com vagas no portal agora: ES, MG." });

    serve({ ES: 403, SP: "<h1>Nenhuma vaga encontrada!</h1>" });
    expect(await refreshFeed("iel", later(360))).toMatchObject({ status: "partial", closed: 5, message: "Sem resposta de ES: IEL Carreiras: acesso recusado (HTTP 403)." });
    expect(await open("iel")).toEqual(["ES/101", "ES/102", "ES/103", "ES/104", "ES/105"]);
  });

  it("a escolaridade da vaga é comparada com a do perfil, e a avaliação se refaz quando a formação muda", async () => {
    serve({ ES: PAGE });
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana, { birthDate: "2010-03-15" });
    const education = await prisma.education.create({ data: { profileId: profile.id, level: "MEDIO", status: "IN_PROGRESS", course: "Ensino médio", institution: "Escola Fictícia" } });
    const op = await createOperation(ana, profile.id, input({ keywords: ["engenharia elétrica", "recepção"], sources: ["iel"] }), { consent: false, meta: META });
    expect(await runOperation(op.id, "MANUAL", { deadline: Date.now() + 60_000 })).toMatchObject({ status: "SUCCESS" });

    const checks = async () => {
      const { rows } = await listMatches(ana, profile.id, parseFilters({ aba: "all" }));
      return Object.fromEntries(rows.map((r) => [r.opportunity.title, [r.eligibilityStatus, (r.eligibility as { checks: { kind: string; title: string }[] }).checks.find((c) => c.kind === "education")?.title]]));
    };
    expect(await checks()).toEqual({
      "ESTÁGIO EM ENGENHARIA ELÉTRICA": ["INELIGIBLE", "Pede ensino superior em andamento"],
      "Jovem Aprendiz - Recepção": ["CONDITIONAL", "Escolaridade compatível"],
    });
    // Ana entrou na faculdade.
    await prisma.education.update({ where: { id: education.id }, data: { level: "GRADUACAO", course: "Engenharia Elétrica" } });
    expect((await checks())["ESTÁGIO EM ENGENHARIA ELÉTRICA"]).toEqual(["CONDITIONAL", "Escolaridade compatível"]);
  });
});

describe("Nações Unidas", () => {
  const FEED = text("un.xml");
  /** O RSS sem as vagas de alguns números. */
  const without = (...ids: string[]) => FEED.replace(/ *<item>[\s\S]*?<\/item>\n/g, (item) => (ids.some((id) => item.includes(`Job ID : ${id} `)) ? "" : item));

  it("guarda a lista inteira, encerra o que saiu dela e não conclui nada de uma página de erro", async () => {
    await ensureFeeds(["un"]);
    answer(() => ({ text: FEED }));
    expect(await refreshFeed("un")).toMatchObject({ status: "ok", fetched: 7, created: 7, closed: 0 });
    expect(await feed("un")).toMatchObject({ itemCount: 7, note: expect.stringContaining("Ficaram de fora 2 vagas") });

    answer(() => ({ text: without("900003") }));
    expect(await refreshFeed("un", later(360))).toMatchObject({ status: "ok", created: 0, closed: 1 });
    answer(() => ({ text: "<html><body>Site em manutenção</body></html>" }));
    expect(await refreshFeed("un", later(720))).toMatchObject({ status: "error", closed: 0 });
    expect(await open("un")).toEqual(["900001", "900002", "900004", "900005", "900006", "900007"]);
  });

  it("busca por área e contrato em qualquer país: a vaga aparece com o que a ONU exige de quem se candidata", async () => {
    answer(() => ({ text: FEED }));
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana, { birthDate: "2004-03-15" });
    await prisma.education.create({ data: { profileId: profile.id, level: "GRADUACAO", status: "IN_PROGRESS", course: "Sistemas de Informação", institution: "Faculdade Fictícia" } });
    const op = await createOperation(ana, profile.id, input({ keywords: [], areas: ["SOFTWARE", "MARKETING"], sources: ["un"] }), { consent: false, meta: META });
    const run = await runOperation(op.id, "MANUAL", { deadline: Date.now() + 60_000 });
    expect(run).toMatchObject({ status: "SUCCESS" });

    const { rows } = await listMatches(ana, profile.id, parseFilters({ aba: "all" }));
    const seen = Object.fromEntries(rows.map((r) => [r.opportunity.title, (r.eligibility as { checks: { kind: string; status: string; title: string }[] }).checks.map((c) => `${c.title}: ${c.status}`)]));
    expect(Object.keys(seen).sort()).toEqual(["INFORMATION SYSTEMS OFFICER", "Intern - Public Information & Outreach"]);
    expect(seen["Intern - Public Information & Outreach"]).toEqual(expect.arrayContaining(["Escolaridade compatível: ELIGIBLE", "Exige visto para a Suíça: CONDITIONAL"]));
    expect(seen["INFORMATION SYSTEMS OFFICER"]).toEqual(expect.arrayContaining(["Pede ensino superior completo: CONDITIONAL", "Exige visto para o Haiti: CONDITIONAL"]));

    // Com o texto completo colado, a avaliação muda, e a busca seguinte não a desfaz.
    const { id } = rows.find((r) => r.opportunity.title === "INFORMATION SYSTEMS OFFICER")!;
    const stored = () => prisma.opportunityMatch.findUniqueOrThrow({ where: { id }, select: { eligibilityKey: true, eligibility: true } });
    const before = await stored();
    await setAdText(ana, profile.id, id, "The incumbent manages the information systems of the mission. For this position, fluent French is required.", META);
    const complete = await stored();
    expect(complete.eligibilityKey).not.toBe(before.eligibilityKey);
    expect(JSON.stringify(complete.eligibility)).toContain("francês");
    vi.setSystemTime(later(360));
    await runOperation(op.id, "MANUAL", { deadline: Date.now() + 60_000 });
    expect(await stored()).toEqual(complete);
  });
});

describe("quadro com o texto em páginas separadas", () => {
  const { page, detail } = fixture("smartrecruiters.json");
  const key = "smartrecruiters:boschgroup";

  it("na segunda leitura só abre a vaga nova, mantém os textos e encerra a que saiu", async () => {
    await ensureFeeds([key], { [key]: "Bosch Group" });
    const serve = (content: { id: string }[]) => answer((url) => ({ body: url.pathname.endsWith("/postings") ? { offset: 0, limit: 100, totalFound: content.length, content } : { ...detail, id: url.pathname.split("/").at(-1) } }));
    serve(page.content);
    expect(await refreshFeed(key)).toMatchObject({ status: "ok", fetched: 3, created: 3 });
    const texts = await prisma.opportunity.findMany({ where: { feedKey: key }, select: { externalId: true, description: true, updatedAt: true } });
    expect(texts.every((t) => t.description?.includes("Technische Expertenberatung"))).toBe(true);

    const fresh = { ...page.content[0], id: "744000199999999", name: "Outra vaga", releasedDate: later(60).toISOString() };
    const calls = serve([fresh, page.content[0], page.content[1]]);
    vi.setSystemTime(later(180));
    expect(await refreshFeed(key, later(180))).toMatchObject({ status: "ok", fetched: 3, created: 1, closed: 1 });
    expect(calls.map((c) => c.pathname.split("/").at(-1))).toEqual(["postings", fresh.id]);

    const kept = await prisma.opportunity.findFirstOrThrow({ where: { externalId: page.content[0].id } });
    expect(kept).toMatchObject({ lastSeenAt: later(180), closedAt: null });
    // A vaga vista de novo não conta como alterada: a avaliação incremental não a refaz.
    expect(kept.updatedAt).toEqual(texts.find((t) => t.externalId === kept.externalId)!.updatedAt);
    expect(await feed(key)).toMatchObject({ itemCount: 3, label: "Bosch Group" });
  });

  it("quadro maior do que o Farol acompanha: a observação fica guardada e aparece na execução", async () => {
    const content = Array.from({ length: 100 }, (_, i) => ({ ...page.content[1], id: `7440${1_000 - i}`, name: `Back-end ${i}`, releasedDate: new Date(NOW.getTime() - i * MIN).toISOString() }));
    answer((url) => {
      if (!url.pathname.endsWith("/postings")) return { body: detail };
      const offset = Number(url.searchParams.get("offset"));
      return { body: { offset, limit: 100, totalFound: 4_200, content: content.map((c, i) => ({ ...c, id: `${c.id}${offset}`, releasedDate: new Date(NOW.getTime() - (offset + i) * MIN).toISOString() })) } };
    });
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, input({ sources: [], boards: ["careers.smartrecruiters.com/BoschGroup"] }), { consent: false, meta: META });
    const run = await runOperation(op.id, "MANUAL", { deadline: Date.now() + 60_000 });
    expect(run.status).toBe("SUCCESS");
    expect(run.sources[0]).toMatchObject({ status: "ok", fetched: 1_000, message: "O Farol acompanha as 1.000 vagas mais recentes das 4.200 deste quadro." });
  });
});

describe("buscas sem chave", () => {
  const jobs = fixture("jobicy.json");
  const hits = fixture("jobtech.json");
  const serve = () => answer((url) => (url.hostname === "jobicy.com" ? { body: jobs } : url.hostname === "jobsearch.api.jobtechdev.se" ? { body: hits } : { status: 404 }));
  const create = async (overrides: Record<string, unknown>) => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    return { ana, op: await createOperation(ana, profile.id, input(overrides), { consent: false, meta: META }) };
  };
  const run = (id: string, now = NOW, trigger: "MANUAL" | "SCHEDULE" = "SCHEDULE") => {
    vi.setSystemTime(now);
    return runOperation(id, trigger, { deadline: now.getTime() + 60_000 });
  };

  it("Suécia só entra quando está nos países; ficar de fora por isso não deixa a busca parcial", async () => {
    const calls = serve();
    const { ana, op } = await create({ keywords: ["developer"], sources: ["jobicy", "jobtech"], countries: ["BR"] });
    const first = await run(op.id);
    expect(first.status).toBe("SUCCESS");
    expect(first.sources.map((s) => [s.source, s.status])).toEqual([["jobicy", "ok"], ["jobtech", "skipped"]]);
    expect(first.sources[1]!.message).toContain("só tem vagas na Suécia");
    expect(calls.map((c) => c.hostname)).toEqual(["jobicy.com"]);
    expect([await usageToday("jobicy:global"), await usageToday("jobtech:global")]).toEqual([1, 0]);

    await updateOperation(ana, op.id, input({ keywords: ["utvecklare"], sources: ["jobtech"], countries: ["SE"], maxAgeDays: 30 }), { consent: false, meta: META });
    const second = await run(op.id, later(30));
    expect(second.sources[0]).toMatchObject({ source: "jobtech", status: "ok", fetched: 3, matched: 1 });
    expect(calls.at(-1)!.searchParams.get("published-after")).toBe(String(30 * 24 * 60));
  });

  it("Jobicy: fora da virada da hora nas rodadas automáticas, e a cada 3 horas", async () => {
    const calls = serve();
    const { op } = await create({ keywords: ["developer"], sources: ["jobicy"] });
    const top = await run(op.id, new Date("2026-12-23T15:02:00Z"));
    expect(top.sources[0]).toMatchObject({ status: "up_to_date", message: expect.stringContaining("virada da hora") });
    expect(calls).toHaveLength(0);
    // Quem pede na tela não espera.
    await run(op.id, new Date("2026-12-23T15:03:00Z"), "MANUAL");
    expect(calls).toHaveLength(1);
    expect((await run(op.id, new Date("2026-12-23T17:33:00Z"))).sources[0]!.status).toBe("up_to_date");
    // Vencida com uma folga: a rodada das 18:00 não perde a vez por dois minutos.
    expect((await run(op.id, new Date("2026-12-23T18:01:00Z"), "MANUAL")).sources[0]!.status).toBe("ok");
    expect(calls).toHaveLength(2);
  });

  it("a fonte pede para esperar: a execução fica parcial e ninguém consulta de novo antes da hora", async () => {
    let limited = true;
    const calls = answer((url) => (url.hostname === "jobicy.com" ? (limited ? { status: 429, headers: { "retry-after": "5400" } } : { body: jobs }) : { body: hits }));
    const { op } = await create({ keywords: ["developer"], sources: ["jobicy", "jobtech"], countries: ["SE"] });
    const first = await run(op.id);
    expect(first.status).toBe("PARTIAL");
    expect(first.sources[0]).toMatchObject({ status: "rate_limited", message: "Jobicy: limite de consultas da fonte atingido (HTTP 429). Nova consulta depois das 13:50." });
    limited = false;
    const before = calls.length;
    expect((await run(op.id, later(60), "MANUAL")).sources[0]).toMatchObject({ status: "rate_limited", message: "A fonte pediu para esperar até 13:50." });
    expect(calls.filter((c) => c.hostname === "jobicy.com")).toHaveLength(1);
    expect(calls.length).toBeGreaterThan(before);
    expect((await run(op.id, later(91), "MANUAL")).sources[0]!.status).toBe("ok");
  });
});

describe("telas das operações", () => {
  it("rascunho: fontes sem chave que servem aos países, e o IEL para quem estuda ou procura estágio", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const sources = async (opts?: Parameters<typeof operationDraft>[1]) => (await operationDraft(profile.id, opts)).sources;
    const everywhere = ["remotive", "arbeitnow", "himalayas", "remoteok", "jobicy"];
    expect(await sources()).toEqual([...everywhere, "github", "un"]);
    expect(await sources({ country: "SE" })).toEqual([...everywhere, "un", "jobtech"]);
    expect(await sources({ search: { ...EMPTY_SEARCH, contractTypes: ["INTERNSHIP"] } })).toEqual([...everywhere, "github", "iel", "un"]);
    await prisma.education.create({ data: { profileId: profile.id, level: "TECNICO", status: "IN_PROGRESS", course: "Técnico em Informática", institution: "Escola Fictícia" } });
    expect(await sources()).toEqual([...everywhere, "github", "iel", "un"]);
    expect(await sources({ country: "PT" })).toEqual([...everywhere, "un"]);
  });

  it("rascunho a partir de uma pesquisa avulsa: os filtros dela, com as regiões abertas em países", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    await prisma.profilePreferences.upsert({ where: { profileId: profile.id }, create: { profileId: profile.id, desiredRoles: ["Analista de dados"] }, update: { desiredRoles: ["Analista de dados"] } });
    const draft = (over: Partial<JobSearch>) => operationDraft(profile.id, { search: { ...EMPTY_SEARCH, ...over } });

    const europe = await draft({ areas: ["MARKETING"], contractTypes: ["INTERNSHIP"], countries: ["EUROPE", "BR"], excludedCountries: ["EU"], cities: ["Curitiba, PR"] });
    // As preferências do perfil não entram: o que vale é o que está na tela.
    expect(europe).toMatchObject({ name: "Estágio · Marketing e comunicação · Curitiba, PR, Europa e mais 1", keywords: [], areas: ["MARKETING"], contractTypes: ["INTERNSHIP"], cities: ["Curitiba, PR"], maxAgeDays: null });
    expect(europe.countries).toEqual(expect.arrayContaining(["BR", "PT", "SE"]));
    expect(europe.excludedCountries).toHaveLength(27);
    expect(europe.sources).toContain("jobtech");
    expect((await draft({ keywords: ["dados"], countries: ["EMEA", "AMERICAS", "APAC"] })).countries.length).toBeGreaterThan(100);

    // O rascunho passa na conferência do formulário como veio.
    expect(operationSchema.safeParse({ ...europe, objective: europe.objective ?? "" }).error?.issues).toBeUndefined();
  });

  it("fontes que a operação ainda não usa: só as que serviriam a ela", () => {
    const names = (sources: string[], countries: string[], keyed: string[] = []) => unusedSources({ sources, countries }, keyed).map((o) => o.value);
    expect(names(["remotive", "arbeitnow", "himalayas"], ["BR"])).toEqual(["remoteok", "jobicy", "github", "iel", "un"]);
    expect(names(["remotive", "arbeitnow", "himalayas", "remoteok", "jobicy"], ["SE"], ["adzuna"])).toEqual(["un", "jobtech", "adzuna"]);
  });

  it("quadro inexistente ou endereço de outro site: a mensagem diz quais sistemas valem", async () => {
    answer(() => ({ status: 404 }));
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const create = (board: string) => createOperation(ana, profile.id, input({ boards: [board] }), { consent: false, meta: META });
    await expect(create("https://empresa.example.com/vagas")).rejects.toMatchObject({
      message: "“https://empresa.example.com/vagas” não é o endereço de um quadro do Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee ou Personio.",
      field: "boards",
    });
    await expect(create("nada.recruitee.com")).rejects.toBeInstanceOf(OperationError);
    expect(await prisma.searchOperation.count()).toBe(0);
  });

  it("leitura em parte conta o que veio e diz o que faltou", () => {
    expect(sourceDetail("JOBS", { status: "partial", fetched: 120, matched: 0, created: 0, message: "Sem resposta de uma comunidade." })).toBe("120 lidas · 0 compatíveis · 0 novas · Sem resposta de uma comunidade.");
    expect(sourceDetail("JOBS", { status: "error", fetched: 0, matched: 0, created: 0, message: "Fora do ar." })).toBe("Fora do ar.");
  });
});
