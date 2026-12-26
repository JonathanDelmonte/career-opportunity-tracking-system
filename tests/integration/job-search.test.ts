import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { EMPTY_SEARCH, type JobSearch } from "@/modules/job-search/criteria";
import { jobSourceStates, readJobSources, type JobSourceState } from "@/modules/job-search/refresh";
import { saveFoundJob, searchJobs } from "@/modules/job-search/search";
import { noticeSourcesDown } from "@/modules/notifications/watch";
import { setAdText, setMatchStatus } from "@/modules/opportunities/service";
import { NotFoundError } from "@/modules/profiles/access";
import { saveCredential } from "@/modules/search/credentials";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { feedReadings, maintenance } from "@/modules/search/scheduler";
import { upsertPostings } from "@/modules/search/store";
import { consumeUsage, usageToday } from "@/modules/search/usage";
import { normalizePosting } from "@/modules/sources/normalize";
import type { RawPosting, SourceKey } from "@/modules/sources/types";
import { META, makeProfile, makeUser, resetDatabase } from "./helpers";

/** Pesquisa avulsa: o que ela acha, o que ela guarda e o que ela diz sobre cada fonte. */

const fixture = (name: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, "../fixtures/sources", name), "utf8"));
const NOW = new Date("2026-12-25T15:20:00Z");
const DAY = 86_400_000;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const search = (over: Partial<JobSearch> = {}): JobSearch => ({ ...EMPTY_SEARCH, ...over });

const posting = (raw: Partial<RawPosting> & { externalId: string; title: string }, source: SourceKey = "remotive") =>
  normalizePosting(source, { url: `https://example.com/${source}/${raw.externalId}`, sourceUrl: null, company: `Empresa ${raw.externalId}`, postedAt: new Date(NOW.getTime() - DAY), ...raw }, { feedKey: source })!;

let userId: string;
let profileId: string;
beforeEach(async () => {
  await resetDatabase();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  userId = await makeUser("ana@example.com");
  profileId = (await makeProfile(userId)).id;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const find = async (criteria: Partial<JobSearch>, opts: { uninformed?: boolean; page?: number } = {}) =>
  searchJobs(profileId, { criteria: search(criteria), uninformed: opts.uninformed ?? false, page: opts.page ?? 1 }, { ctx: await eligibilityContextFor(profileId), now: new Date() });
const ids = (r: { items: { posting: { url: string } }[] }) => r.items.map((i) => i.posting.url.split("/").at(-1));
const idOf = async (externalId: string) => (await prisma.opportunity.findFirstOrThrow({ where: { externalId }, select: { id: true } })).id;

describe("o que a pesquisa acha", () => {
  it("a mesma vaga em duas fontes aparece uma vez; a cópia entra quando só ela serve", async () => {
    const same = { title: "Desenvolvedor Java", company: "Exemplo", remoteRestriction: "Brazil", workMode: "REMOTE" as const };
    await upsertPostings([posting({ externalId: "primeira", ...same })], { now: NOW });
    await upsertPostings([posting({ externalId: "copia", ...same, tags: ["kotlin"] }, "jobicy")], { now: later(1) });
    expect((await prisma.opportunity.findFirstOrThrow({ where: { externalId: "copia" } })).canonicalId).toBe(await idOf("primeira"));
    expect(ids(await find({ keywords: ["java"] }))).toEqual(["primeira"]);
    expect(ids(await find({ keywords: ["kotlin"] }))).toEqual(["copia"]);
    // A primeira saiu do ar: a cópia, ainda aberta, continua valendo.
    await prisma.opportunity.updateMany({ where: { externalId: "primeira" }, data: { closedAt: NOW } });
    expect(ids(await find({ keywords: ["java"] }))).toEqual(["copia"]);
  });

  it("vaga que não informa o que foi pedido fica de fora, contada, e entra a pedido", async () => {
    await upsertPostings([
      posting({ externalId: "estagio", title: "Estágio em Marketing" }),
      posting({ externalId: "clt", title: "Analista de Marketing Pleno", employmentFields: ["CLT"] }),
      posting({ externalId: "sem", title: "Marketing" }),
    ]);
    const asked = await find({ keywords: ["marketing"], contractTypes: ["INTERNSHIP"] });
    expect([ids(asked), asked.uninformed]).toEqual([["estagio"], 1]);
    const all = await find({ keywords: ["marketing"], contractTypes: ["INTERNSHIP"] }, { uninformed: true });
    expect([ids(all).sort(), all.uninformed]).toEqual([["estagio", "sem"], 0]);
  });

  it("sem lugar, diz quantas servem a quem mora no país da pessoa", async () => {
    await upsertPostings([
      posting({ externalId: "br", title: "Data Analyst", workMode: "REMOTE", remoteRestriction: "Brazil" }),
      posting({ externalId: "us", title: "Data Analyst", workMode: "REMOTE", remoteRestriction: "USA" }),
      posting({ externalId: "mundo", title: "Data Analyst", workMode: "REMOTE", remoteRestriction: "Worldwide" }),
    ]);
    const anywhere = await find({ keywords: ["data analyst"] });
    expect([anywhere.total, anywhere.atHome]).toEqual([3, { country: "BR", count: 2 }]);
    const home = await find({ keywords: ["data analyst"], countries: ["BR"] });
    expect([ids(home).sort(), home.atHome]).toEqual([["br", "mundo"], null]);
    // A elegibilidade é a do perfil, calculada na hora.
    expect(Object.fromEntries(anywhere.items.map((i) => [i.posting.url.split("/").at(-1), i.evaluation.eligibilityStatus]))).toMatchObject({ br: "ELIGIBLE", us: "INELIGIBLE" });
  });

  it("com poucas vagas, mostra as pesquisas em volta que acham mais", async () => {
    await upsertPostings([
      posting({ externalId: "bh", title: "Enfermeiro", locationText: "Belo Horizonte, MG, Brasil", workMode: "ONSITE" }),
      posting({ externalId: "sp", title: "Enfermeiro", locationText: "São Paulo, SP, Brasil", workMode: "ONSITE" }),
      posting({ externalId: "lisboa", title: "Enfermeiro", locationText: "Lisboa, Portugal", workMode: "ONSITE" }),
      posting({ externalId: "remoto", title: "Enfermeiro", workMode: "REMOTE", remoteRestriction: "Brazil" }),
      posting({ externalId: "texto", title: "Cuidador de idosos", locationText: "Belo Horizonte, MG, Brasil", workMode: "ONSITE", description: "Apoio ao enfermeiro da casa." }),
      posting({ externalId: "antiga", title: "Enfermeiro", locationText: "Belo Horizonte, MG, Brasil", workMode: "ONSITE", postedAt: new Date(NOW.getTime() - 60 * DAY) }),
    ]);
    const r = await find({ keywords: ["enfermeiro"], cities: ["Belo Horizonte, MG"], workModes: ["ONSITE", "HYBRID"], maxAgeDays: 30 });
    expect(ids(r)).toEqual(["bh"]);
    expect(r.nearby.map((n) => [n.kind, n.count, n.country])).toEqual([
      ["description", 2, null],
      ["country", 2, "BR"],
      ["remote", 1, "BR"],
      ["anywhere", 3, null],
      ["date", 2, null],
    ]);
    // Cada sugestão é uma pesquisa pronta, que acha o que promete.
    for (const n of r.nearby) expect((await find(n.criteria)).total, n.kind).toBe(n.count);
  });

  it("só vagas públicas e abertas, e a página pedida além do fim vira a última", async () => {
    await upsertPostings(Array.from({ length: 35 }, (_, i) => posting({ externalId: `v${String(i).padStart(2, "0")}`, title: "Vendedor", postedAt: new Date(NOW.getTime() - i * 60_000) })));
    await upsertPostings([posting({ externalId: "alheia", title: "Vendedor" }, "link")], { ownerProfileId: profileId });
    await upsertPostings([posting({ externalId: "vencida", title: "Vendedor", expiresAt: new Date(NOW.getTime() - DAY) })]);
    const first = await find({ keywords: ["vendedor"] });
    expect([first.total, first.pages, ids(first)[0], first.items.length]).toEqual([35, 2, "v00", 30]);
    const last = await find({ keywords: ["vendedor"] }, { page: 9 });
    expect([last.page, ids(last)]).toEqual([2, ["v30", "v31", "v32", "v33", "v34"]]);
  });
});

describe("salvar uma vaga achada", () => {
  const same = { title: "Desenvolvedor Java", company: "Exemplo", remoteRestriction: "Brazil", workMode: "REMOTE" as const };
  const matches = () => prisma.opportunityMatch.findMany({ select: { id: true, status: true, opportunityId: true, foundVia: true, operationIds: true, eligibilityStatus: true, eligibilityKey: true, seenAt: true } });

  it("entra nas Oportunidades já avaliada, e a lista passa a mostrar isso", async () => {
    await upsertPostings([posting({ externalId: "a", ...same })]);
    const { matchId } = await saveFoundJob(userId, profileId, await idOf("a"), META);
    const [saved] = await matches();
    expect(saved).toMatchObject({ id: matchId, status: "SAVED", foundVia: ["remotive"], operationIds: [], eligibilityStatus: "ELIGIBLE", seenAt: NOW });
    expect(saved!.eligibilityKey).toBeTruthy();
    expect((await find({ keywords: ["java"] })).items[0]!.match).toMatchObject({ id: matchId, status: "SAVED", application: null });
    expect(await prisma.auditLog.count({ where: { action: "opportunity.status", entityId: matchId, userId } })).toBe(1);
    // De novo não duplica nem muda nada.
    expect(await saveFoundJob(userId, profileId, await idOf("a"), META)).toEqual({ matchId });
    expect(await matches()).toHaveLength(1);
    // O texto que a pessoa colar nela vale também aqui.
    await setAdText(userId, profileId, matchId, "Vaga para trabalhar com Java e Spring. Exige inglês fluente.", META);
    const [shown] = (await find({ keywords: ["java"] })).items;
    expect(shown!.posting.requiredLanguages).toEqual(["en:FLUENT"]);
    expect(shown!.evaluation.eligibilityKey).toBe((await matches())[0]!.eligibilityKey);
  });

  it("dois cliques ao mesmo tempo guardam uma vez só", async () => {
    await upsertPostings([posting({ externalId: "a", ...same })]);
    const id = await idOf("a");
    const saved = await Promise.all([1, 2, 3, 4].map(() => saveFoundJob(userId, profileId, id, META)));
    expect(new Set(saved.map((s) => s.matchId)).size).toBe(1);
    expect(await matches()).toHaveLength(1);
  });

  it("a vaga descartada volta a ser salva", async () => {
    await upsertPostings([posting({ externalId: "a", ...same })]);
    const { matchId } = await saveFoundJob(userId, profileId, await idOf("a"), META);
    await setMatchStatus(userId, profileId, matchId, "DISCARDED", META);
    expect((await find({ keywords: ["java"] })).items[0]!.match).toMatchObject({ status: "DISCARDED" });
    await saveFoundJob(userId, profileId, await idOf("a"), META);
    expect((await matches())[0]).toMatchObject({ id: matchId, status: "SAVED" });
  });

  it("a cópia guarda a vaga de referência enquanto ela está aberta", async () => {
    await upsertPostings([posting({ externalId: "primeira", ...same })], { now: NOW });
    await upsertPostings([posting({ externalId: "copia", ...same, tags: ["kotlin"] }, "jobicy")], { now: later(1) });
    const [first, copy] = [await idOf("primeira"), await idOf("copia")];
    await saveFoundJob(userId, profileId, copy, META);
    expect(await matches()).toMatchObject([{ opportunityId: first, foundVia: ["remotive", "jobicy"] }]);
    // A cópia achada pela etiqueta mostra que a vaga já está salva.
    expect((await find({ keywords: ["kotlin"] })).items[0]!.match?.status).toBe("SAVED");
    await prisma.opportunityMatch.deleteMany();
    await prisma.opportunity.update({ where: { id: first }, data: { closedAt: NOW } });
    await saveFoundJob(userId, profileId, copy, META);
    expect(await matches()).toMatchObject([{ opportunityId: copy, foundVia: ["jobicy"] }]);
  });

  it("vaga de canal privado de outra pessoa não existe para esta", async () => {
    const other = await makeUser("caio@example.com");
    const theirs = await makeProfile(other);
    await upsertPostings([posting({ externalId: "privada", ...same }, "link")], { ownerProfileId: theirs.id });
    await expect(saveFoundJob(userId, profileId, await idOf("privada"), META)).rejects.toBeInstanceOf(NotFoundError);
    expect(await matches()).toHaveLength(0);
  });
});

type Answer = { status?: number; body?: unknown; headers?: Record<string, string> };
const HOSTS: Record<string, unknown> = {
  "remotive.com": fixture("remotive.json"),
  "www.arbeitnow.com": fixture("arbeitnow.json"),
  "remoteok.com": fixture("remoteok.json"),
  "himalayas.app": fixture("himalayas.json"),
  "jobicy.com": fixture("jobicy.json"),
  "jobsearch.api.jobtechdev.se": fixture("jobtech.json"),
  "api.github.com": [],
  "careers.un.org": readFileSync(path.join(import.meta.dirname, "../fixtures/sources/un.xml"), "utf8"),
  "api.adzuna.com": { results: [] },
};
const IEL_HOST = "carreiras.iel.org.br";
const IEL_PAGES: Record<string, string> = {
  "/robots.txt": "User-agent: *\nDisallow: /api/",
  "/sitemap.xml": "<loc>https://carreiras.iel.org.br/ES/vaga/estagio/101/vaga</loc>",
  "/ES": readFileSync(path.join(import.meta.dirname, "../fixtures/sources/iel-es.html"), "utf8"),
};
/** Responde por todas as fontes; `special` muda o que uma delas devolve. */
function serve(special: (url: URL) => Answer | undefined = () => undefined): URL[] {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    const { status = 200, body, headers }: Answer = special(url) ?? { body: url.hostname === IEL_HOST ? (IEL_PAGES[url.pathname] ?? "") : HOSTS[url.hostname] };
    return new Response(typeof body === "string" ? body : JSON.stringify(body ?? {}), { status, headers });
  });
  return calls;
}

describe("a consulta às fontes", () => {
  const WORDS = ["developer", "engineer", "backend", "frontend", "devops"];
  const who = () => ({ userId, residence: "BR" });
  const read = (criteria: Partial<JobSearch>, more = false) => readJobSources(search(criteria), who(), { more, deadline: Date.now() + 60_000 });
  const states = async (criteria: Partial<JobSearch>) => Object.fromEntries((await jobSourceStates(search(criteria), who(), { now: new Date(), timeZone: "America/Sao_Paulo" })).map((s) => [s.source, s])) as Record<string, JobSourceState>;
  const asked = (calls: URL[], host: string) => calls.filter((c) => c.hostname === host).map((c) => c.searchParams.get("q") ?? c.searchParams.get("tag") ?? c.searchParams.get("what"));

  it("faz as primeiras consultas, conta quanto foi coberto e continua só a pedido", async () => {
    const calls = serve();
    const before = await states({ keywords: WORDS });
    expect(before.himalayas).toMatchObject({ status: "waiting", due: true, more: false, message: "Ainda não foi consultada para esta pesquisa." });
    expect(before.remotive).toMatchObject({ status: "waiting", due: true, message: "Ainda não foi lida." });

    await read({ keywords: WORDS });
    expect(asked(calls, "himalayas.app")).toEqual(["developer", "engineer", "backend"]);
    expect(asked(calls, "jobicy.com")).toEqual(["developer", "engineer"]);
    const first = await states({ keywords: WORDS });
    expect(first.himalayas).toMatchObject({ status: "partial", due: false, more: true, message: "Consultada com 3 dos 5 termos da busca, com 9 anúncios devolvidos, em 25/12 às 12:20." });
    expect(first.remotive).toMatchObject({ status: "ok", due: false, more: false, message: "Lista lida em 25/12 às 12:20, com 3 vagas abertas." });
    expect(first.adzuna).toMatchObject({ status: "skipped", message: expect.stringContaining("Cadastre a chave") });
    expect(first.jobtech).toMatchObject({ status: "skipped", message: expect.stringContaining("Suécia") });

    // Recarregar a página, ou abrir em outra aba, não repete nada.
    const done = calls.length;
    await Promise.all([read({ keywords: WORDS }), read({ keywords: WORDS })]);
    expect(calls).toHaveLength(done);

    await read({ keywords: WORDS }, true);
    expect(asked(calls, "himalayas.app").slice(3)).toEqual(["frontend", "devops"]);
    expect((await states({ keywords: WORDS })).himalayas).toMatchObject({ status: "ok", due: false, more: false, message: expect.stringContaining("Consultada com os 5 termos da busca") });
    // Uma pesquisa parecida aproveita as perguntas já respondidas.
    expect((await states({ keywords: ["backend"] })).himalayas).toMatchObject({ status: "ok", due: false, message: expect.stringMatching(/^Consultada, com 3 anúncios/) });
    // Passado o intervalo da fonte, as primeiras vencem de novo.
    vi.setSystemTime(later(60));
    expect((await states({ keywords: WORDS })).himalayas).toMatchObject({ due: true });
  });

  it("duas abas abertas juntas dividem as consultas em vez de repetir", async () => {
    const calls = serve();
    await Promise.all([read({ keywords: WORDS }), read({ keywords: WORDS })]);
    expect(asked(calls, "himalayas.app").sort()).toEqual(["backend", "developer", "engineer"]);
    expect(calls.filter((c) => c.hostname === "remotive.com")).toHaveLength(1);
  });

  it("deixa parte da cota do dia para as operações, e diz isso", async () => {
    const calls = serve();
    // Himalayas sem chave: 200 consultas por dia na instalação; a pesquisa avulsa para nas 150.
    await consumeUsage({ scope: "himalayas:global", limit: 200, amount: 149, now: NOW });
    await read({ keywords: WORDS });
    expect(asked(calls, "himalayas.app")).toEqual(["developer"]);
    const state = (await states({ keywords: WORDS })).himalayas!;
    expect(state).toMatchObject({ status: "partial", due: false, more: false, reading: false });
    expect(state.message).toContain("Consultada com 1 dos 5 termos");
    expect(state.message).toContain("Das 200 consultas do dia a esta fonte, as que sobram ficam para as operações automáticas. Volta a ser consultada depois de 25/12 às 21:05.");
    // Outra pesquisa encontra a mesma porta fechada, sem gastar nada.
    await read({ keywords: ["designer"] }, true);
    expect(asked(calls, "himalayas.app")).toHaveLength(1);
    expect((await states({ keywords: ["designer"] })).himalayas).toMatchObject({ status: "error", due: false });
    expect(await consumeUsage({ scope: "himalayas:global", limit: 200, now: NOW })).toBe(true);
    // No dia seguinte, volta.
    vi.setSystemTime(new Date("2026-12-26T00:06:00Z"));
    expect((await states({ keywords: WORDS })).himalayas).toMatchObject({ due: true });
  });

  it("a fonte pediu para esperar: ninguém pergunta de novo antes da hora", async () => {
    let limited = true;
    const calls = serve((url) => (url.hostname === "himalayas.app" && limited ? { status: 429, headers: { "retry-after": "5400" } } : undefined));
    await read({ keywords: WORDS });
    expect(asked(calls, "himalayas.app")).toHaveLength(1);
    expect((await states({ keywords: WORDS })).himalayas).toMatchObject({ status: "error", due: false, more: false, reading: false, message: expect.stringContaining("Volta a ser consultada depois de 25/12 às 13:50.") });
    limited = false;
    await read({ keywords: WORDS }, true);
    expect(asked(calls, "himalayas.app")).toHaveLength(1);
    vi.setSystemTime(later(91));
    await read({ keywords: WORDS });
    expect(asked(calls, "himalayas.app")).toHaveLength(4);
  });

  it("chave recusada: a fonte espera, e salvar a chave de novo a libera", async () => {
    let refused = true;
    const calls = serve((url) => (url.hostname === "api.adzuna.com" && refused ? { status: 401 } : undefined));
    await saveCredential(userId, "adzuna", { appId: "app-teste", appKey: "chave-de-teste" }, { dailyLimit: 80 });
    await read({ keywords: ["enfermeiro"], cities: ["Juiz de Fora, MG"] });
    const denied = (await states({ keywords: ["enfermeiro"], cities: ["Juiz de Fora, MG"] })).adzuna!;
    expect(denied).toMatchObject({ status: "error", due: false });
    expect(denied.message).toContain("Confira a chave em Configurações › Integrações.");
    expect(await prisma.sourceCredential.findFirstOrThrow({ where: { userId } })).toMatchObject({ lastStatus: "error" });

    refused = false;
    await saveCredential(userId, "adzuna", { appId: "app-teste", appKey: "outra-chave-de-teste" }, { dailyLimit: 80 });
    expect((await states({ keywords: ["enfermeiro"], cities: ["Juiz de Fora, MG"] })).adzuna).toMatchObject({ status: "waiting", due: true });
    await read({ keywords: ["enfermeiro"], cities: ["Juiz de Fora, MG"] });
    const last = calls.filter((c) => c.hostname === "api.adzuna.com").at(-1)!;
    expect([last.pathname, last.searchParams.get("what"), last.searchParams.get("where")]).toEqual(["/v1/api/jobs/br/search/1", "enfermeiro", "Juiz de Fora"]);
    expect(await prisma.sourceCredential.findFirstOrThrow({ where: { userId } })).toMatchObject({ lastStatus: "ok", lastError: null });
    expect(await usageToday(`adzuna:${userId}`)).toBe(2);
  });

  it("uma falha não apaga o que já se sabe: a fonte fica consultada em parte", async () => {
    const calls = serve((url) => (url.hostname === "himalayas.app" && url.searchParams.get("q") === "engineer" ? { status: 503 } : undefined));
    await read({ keywords: ["developer", "engineer"] });
    expect(asked(calls, "himalayas.app")).toContain("developer");
    const state = (await states({ keywords: ["developer", "engineer"] })).himalayas!;
    expect(state).toMatchObject({ status: "partial", due: false, reading: false });
    expect(state.message).toMatch(/^Consultada com 1 dos 2 termos .* Himalayas/);
  });

  it("estágio no Brasil: o IEL é lido uma vez, e as vagas dele aparecem na pesquisa", async () => {
    const calls = serve();
    const criteria = { keywords: ["engenharia"], contractTypes: ["INTERNSHIP"] as JobSearch["contractTypes"], countries: ["BR"] };
    await read(criteria);
    expect(calls.filter((c) => c.hostname === IEL_HOST).map((c) => c.pathname)).toEqual(["/robots.txt", "/sitemap.xml", "/ES"]);
    expect((await states(criteria)).iel).toMatchObject({ status: "ok", message: expect.stringContaining("com 5 vagas abertas") });
    expect((await find(criteria)).items.map((i) => i.posting.title)).toEqual(["ESTÁGIO EM ENGENHARIA ELÉTRICA"]);
    await read({ ...criteria, keywords: ["mecânica"] });
    expect(calls.filter((c) => c.hostname === IEL_HOST)).toHaveLength(3);
  });

  it("fonte que não serve à pesquisa diz por quê e não é consultada", async () => {
    const calls = serve();
    const onsite = { keywords: ["enfermeiro"], cities: ["Lisboa"], workModes: ["ONSITE"] as JobSearch["workModes"] };
    await read(onsite);
    const s = await states(onsite);
    expect([s.remotive!.status, s.himalayas!.status, s.jobicy!.status, s.remoteok!.status]).toEqual(["skipped", "skipped", "skipped", "skipped"]);
    for (const brazilian of [s.github, s.iel]) expect(brazilian).toMatchObject({ status: "skipped", message: "Só tem vagas no Brasil." });
    for (const anywhere of [s.arbeitnow, s.un]) expect(anywhere).toMatchObject({ status: "ok" });
    expect(new Set(calls.map((c) => c.hostname))).toEqual(new Set(["www.arbeitnow.com", "careers.un.org"]));
    // Sem palavra, área, contrato nem nível, só as listas têm o que responder.
    expect((await states({ countries: ["SE"] })).himalayas).toMatchObject({ status: "skipped", message: "Precisa de palavras para procurar." });
  });

  it("o controle das perguntas não aparece como fonte, não vira aviso e some em dois dias", async () => {
    serve((url) => (url.hostname === "himalayas.app" ? { status: 503 } : undefined));
    await read({ keywords: WORDS });
    const rows = await prisma.sourceFeed.findMany({ where: { source: "search" } });
    expect(rows.length).toBeGreaterThan(0);
    // Nem as palavras nem a pessoa ficam no controle.
    expect(JSON.stringify(rows)).not.toMatch(/developer|engineer/);
    expect(JSON.stringify(rows)).not.toContain(userId);
    expect((await feedReadings()).some((f) => f.key.startsWith("pesquisa:"))).toBe(false);
    await prisma.sourceFeed.updateMany({ where: { source: "search" }, data: { consecutiveErrors: 9, lastSuccessAt: null } });
    await noticeSourcesDown();
    expect(await prisma.notification.count({ where: { kind: "source_down" } })).toBe(0);
    await maintenance(later(24 * 60));
    expect(await prisma.sourceFeed.count({ where: { source: "search" } })).toBe(rows.length);
    vi.setSystemTime(later(3 * 24 * 60));
    await maintenance(later(3 * 24 * 60));
    expect(await prisma.sourceFeed.count({ where: { source: "search" } })).toBe(0);
  });
});
