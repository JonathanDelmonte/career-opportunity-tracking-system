import { NextRequest } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as exportReport } from "@/app/api/v1/market-reports/[reportId]/export/route";
import { prisma } from "@/lib/db";
import { deleteAccount, exportAccountData } from "@/modules/account/service";
import { setAdapterForTests } from "@/modules/ai/adapters";
import { grantAiConsent } from "@/modules/ai/consent";
import { saveAiCredential } from "@/modules/ai/credentials";
import { AiAccessError } from "@/modules/ai/errors";
import { enqueueTask, processTask } from "@/modules/ai/queue";
import type { AdapterRequest } from "@/modules/ai/types";
import { acceptPrivacyPolicy } from "@/modules/auth/consent";
import { sniffFile } from "@/modules/documents/sniff";
import { forgetFacts } from "@/modules/market/facts";
import { occupationBySlug } from "@/modules/market/occupations";
import { saveOccupation, saveWeights } from "@/modules/market/preferences";
import { DEFAULT_WEIGHTS } from "@/modules/market/ranking";
import { reportText } from "@/modules/market/reports/model";
import type { RawReading } from "@/modules/market/reports/reading";
import { createReport, deleteReport, findReport, listReports, ReportLimitError, REPORTS_MAX, reportInput, type ReportInput } from "@/modules/market/reports/service";
import { NotFoundError } from "@/modules/profiles/access";
import { deleteProfile } from "@/modules/profiles/profile-service";
import { META, PASSWORD, makeProfile, makeUser, resetDatabase } from "./helpers";
import { DEV, fill, fillMarket, NOW, setClock } from "./market-fixture";

/** Relatórios de mercado de ponta a ponta. O provedor de IA é falso: nenhuma API de verdade é chamada. */

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/modules/auth/dal", () => ({ getAuthenticatedUser: async () => (session.userId ? { id: session.userId } : null) }));
vi.mock("@/modules/audit/request-meta", () => ({ requestMeta: async () => ({ ipAddress: "203.0.113.10", userAgent: "vitest/relatorio" }) }));

const COUNTRIES: ReportInput = { kind: "COUNTRIES", countries: ["BR", "US", "PT", "GB"], occupation: DEV };
const OCCUPATION: ReportInput = { kind: "OCCUPATION", occupation: DEV };
const plain = (s: string) => s.replace(/\u00a0/g, " ");

let ana: { userId: string; profileId: string };

beforeEach(async () => {
  setClock();
  await resetDatabase();
  forgetFacts();
  await fillMarket();
  const userId = await makeUser("ana@example.com");
  ana = { userId, profileId: (await makeProfile(userId, { label: "Ana Beatriz" })).id };
  session.userId = userId;
});
afterEach(() => {
  vi.useRealTimers();
  setAdapterForTests("groq", null);
});

const create = (input: ReportInput = COUNTRIES) => createReport(ana.userId, ana.profileId, input);
const find = async (id: string) => (await findReport(ana.userId, id))!;

describe("escolhas do relatório", () => {
  it("só aceita países e profissão do catálogo, de dois a seis países, sem repetição", () => {
    const countries = (list: string[]) => reportInput.safeParse({ kind: "COUNTRIES", countries: list, occupation: DEV });
    expect(countries(["br", "US", "BR", "XX"]).data).toEqual({ kind: "COUNTRIES", countries: ["BR", "US"], occupation: DEV });
    expect(countries(["BR"]).error?.issues[0]?.message).toBe("Escolha pelo menos dois países.");
    // Lista vazia não vira a comparação padrão sem a pessoa saber.
    expect(countries([]).success).toBe(false);
    expect(countries(["BR", "US", "PT", "GB", "CA", "DE", "FR"]).data).toMatchObject({ countries: ["BR", "US", "PT", "GB", "CA", "DE"] });
    expect(reportInput.safeParse({ kind: "OCCUPATION", occupation: "astronauta" }).error?.issues[0]?.message).toBe("Escolha uma profissão da lista.");
  });
});

describe("relatório de países", () => {
  it("guarda os números com a fonte, a data e a confiança, e destaca o que é do perfil", async () => {
    const { id, title } = await create();
    expect(title).toBe("Desenvolvimento de software: Brasil, Estados Unidos, Portugal e Reino Unido");
    const { data, input, reading, profile } = await find(id);
    expect(input).toEqual(COUNTRIES);
    expect(reading).toBeNull();
    expect(profile.label).toBe("Ana Beatriz");
    expect(data.blocks.map((b) => [b.key, Boolean(b.personal)])).toEqual([["ranking", true], ["comparacao", false], ["vistos", false]]);
    expect(data.highlights.map((h) => [plain(h.text), Boolean(h.personal)])).toEqual([
      [expect.stringMatching(/^Com os pesos do perfil Ana Beatriz, a ordem é /), true],
      ["O salário declarado em tecnologia compra mais nos Estados Unidos: o mesmo que R$ 18.750 por mês no Brasil, já sem o imposto.", false],
      ["O emprego em tecnologia que mais cresceu em três anos foi o de Portugal: +50%.", false],
      ["O desemprego é menor nos Estados Unidos: 4%.", false],
      ["O perfil depende de visto de trabalho em: Portugal, Estados Unidos e Reino Unido.", true],
    ]);
    expect(data.chart?.bars.map((b) => b.code)).toEqual(["US", "GB", "PT", "BR"]);

    // Todo número do quadro de países diz de onde veio, de quando é e quanto confiar.
    const rows = data.blocks.find((b) => b.key === "comparacao")!.table.sections.flatMap((s) => s.rows);
    for (const r of rows.filter((x) => !["languages", "visa"].includes(x.key))) {
      expect(r.providers.length, r.label).toBeGreaterThan(0);
      expect(r.trust, r.label).not.toBeNull();
      for (const c of r.cells) if (c) expect(c.detail, `${r.label}: ${c.text}`).toBeTruthy();
    }
    expect(data.sources.map((s) => s.dataset)).toEqual(expect.arrayContaining(["worldbank", "oecd_tax", "ilostat", "so_salaries", "ashe"]));
    for (const s of data.sources) expect([s.provider, s.period, s.url, s.license].every(Boolean), s.dataset).toBe(true);
    expect(data.sources.find((s) => s.dataset === "so_salaries")).toMatchObject({ sample: expect.stringMatching(/respostas$/) });
  });

  it("o relatório salvo não muda quando as fontes mudam nem quando o perfil troca os pesos", async () => {
    const { id } = await create();
    const before = JSON.stringify((await find(id)).data);
    await fill("worldbank", [{ indicator: "price.ppp", country: "US", period: "2025", value: 9 }], new Date(NOW.getTime() + 60_000));
    await saveWeights(ana.profileId, { ...DEFAULT_WEIGHTS, pay: 5 });
    expect(JSON.stringify((await find(id)).data)).toBe(before);
    // Refazer usa as mesmas escolhas com os números de agora, ao lado do antigo.
    const again = await create((await find(id)).input!);
    expect(JSON.stringify((await find(again.id)).data)).not.toBe(before);
    expect((await listReports(ana.profileId)).map((r) => [r.title, r.read])).toEqual([[again.title, false], [again.title, false]]);
  });
});

describe("relatório de uma profissão", () => {
  it("junta salário, perspectiva, formação e tecnologias, sem nada do perfil", async () => {
    const { id, title } = await create(OCCUPATION);
    expect(title).toBe("Desenvolvimento de software");
    const { data } = await find(id);
    expect(data.blocks.map((b) => b.key)).toEqual(["salarios", "perspectiva", "compra", "formacao", "tecnologias", "pedidos", "definicoes"]);
    expect(data.blocks.some((b) => b.personal) || data.highlights.some((h) => h.personal)).toBe(false);
    expect(data.highlights.map((h) => plain(h.text))).toEqual([
      "Nos Estados Unidos, o emprego na profissão deve crescer 10% até 2035, com 130 mil vagas por ano.",
      "Em dólares com o mesmo poder de compra, a mediana oficial vai de US$ 33.600 por ano no Brasil a US$ 136.000 nos Estados Unidos.",
      "Depois do imposto e do custo de vida, o salário declarado compra mais nos Estados Unidos, no Reino Unido e no Canadá.",
      "70% de quem trabalha na profissão nos Estados Unidos diz que o nível exigido para começar é graduação.",
    ]);
  });

  it("sem dado de um quadro, ele não aparece", async () => {
    const { id } = await create({ kind: "OCCUPATION", occupation: "qualidade-de-software" });
    expect((await find(id)).data.blocks.map((b) => b.key)).not.toEqual(expect.arrayContaining(["salarios"]));
  });
});

describe("posse e limite", () => {
  it("outra conta não lê, não cria nem exclui", async () => {
    const bruno = await makeUser("bruno@example.com");
    const { id } = await create();
    expect(await findReport(bruno, id)).toBeNull();
    await expect(createReport(bruno, ana.profileId, COUNTRIES)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteReport(bruno, id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await deleteReport(ana.userId, id)).toEqual({ profileId: ana.profileId });
    await expect(deleteReport(ana.userId, id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.marketReport.count()).toBe(0);
  });

  it(`cada perfil guarda até ${REPORTS_MAX} relatórios`, async () => {
    await prisma.marketReport.createMany({ data: Array.from({ length: REPORTS_MAX }, (_, i) => ({ profileId: ana.profileId, kind: "OCCUPATION" as const, title: `R${i}`, params: {}, data: {} })) });
    await expect(create()).rejects.toBeInstanceOf(ReportLimitError);
    const other = await makeProfile(ana.userId, { label: "Outro" });
    expect((await createReport(ana.userId, other.id, OCCUPATION)).id).toBeTruthy();
  });

  it("um relatório salvo em formato antigo é tratado como inexistente, sem quebrar a tela", async () => {
    const { id } = await prisma.marketReport.create({ data: { profileId: ana.profileId, kind: "OCCUPATION", title: "Antigo", params: {}, data: { version: 0 } } });
    expect(await findReport(ana.userId, id)).toBeNull();
  });
});

describe("arquivos", () => {
  const get = (id: string, format: string) => exportReport(new NextRequest(`https://farol.exemplo.org/api/v1/market-reports/${id}/export?format=${format}`), { params: Promise.resolve({ reportId: id }) });

  it("PDF e planilha trazem os números, as fontes e os endereços completos", async () => {
    await acceptPrivacyPolicy(ana.userId, META);
    const { id } = await create(OCCUPATION);
    const csv = await get(id, "csv");
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(decodeURIComponent(csv.headers.get("content-disposition")!)).toContain("Relatório - Desenvolvimento de software - 2026-12-23.csv");
    const text = plain(await csv.text());
    expect(text).toContain("Faixa de salário;Estados Unidos;Mediana;US$ 136.000 por ano;136000;2025;");
    // A fonte própria aponta para uma página do Farol: no arquivo, o endereço precisa do domínio.
    expect(text).toMatch(/https?:\/\/[^/;]+\/inteligencia\/fontes#farol_vacancies/);

    const pdf = await get(id, "pdf");
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    const bytes = Buffer.from(await pdf.arrayBuffer());
    expect(sniffFile(bytes)).toBe("pdf");
    const doc = await getDocumentProxy(new Uint8Array(bytes));
    try {
      const { text: pages } = await extractText(doc, { mergePages: false });
      const all = plain(pages.join("\n"));
      for (const part of ["Desenvolvimento de software", "Faixa de salário", "US$ 136.000", "Banco Mundial", "Confiança"]) expect(all).toContain(part);
      // O rodapé com o número da página aparece em todas.
      pages.forEach((page, i) => expect(page, `página ${i + 1}`).toContain(`${i + 1} de ${pages.length}`));
    } finally {
      await doc.loadingTask.destroy();
    }
    expect(await prisma.auditLog.findMany({ where: { action: "market.report.export" }, select: { entityId: true, metadata: true }, orderBy: { createdAt: "asc" } })).toEqual([{ entityId: id, metadata: { format: "csv" } }, { entityId: id, metadata: { format: "pdf" } }]);
  });

  it("exige entrar, aceitar a política e ser da conta", async () => {
    const { id } = await create(OCCUPATION);
    expect((await get(id, "csv")).status).toBe(403);
    const bruno = await makeUser("bruno@example.com");
    await acceptPrivacyPolicy(bruno, META);
    session.userId = bruno;
    expect((await get(id, "csv")).status).toBe(404);
    session.userId = null;
    expect((await get(id, "csv")).status).toBe(401);
  });
});

describe("leitura por IA", () => {
  const READING: RawReading = {
    summary: "Os Estados Unidos pagam US$ 120.000 por ano, o que compra R$ 18.750 por mês no Brasil. A Suíça paga mais.",
    points: [
      { title: "Portugal cresce mais", text: "O emprego em tecnologia de Portugal cresceu 50% de 2022 a 2025, e o dos Estados Unidos, 10%." },
      { title: "Reino Unido", text: "O Reino Unido cresceu 4%." },
    ],
    cautions: ["Em Portugal, só 120 pessoas responderam à pesquisa de salários."],
  };
  function provider(...answers: unknown[]): AdapterRequest[] {
    const calls: AdapterRequest[] = [];
    setAdapterForTests("groq", {
      async complete(req) {
        calls.push(req);
        return { text: JSON.stringify(answers[Math.min(calls.length, answers.length) - 1]), inputTokens: 3_000, outputTokens: 400, reportedCostMicroUsd: null, servedModels: ["openai/gpt-oss-120b"], iterations: [] };
      },
      async verifyKey() {},
    });
    return calls;
  }
  const allow = async () => {
    await saveAiCredential(ana.userId, "groq", `gsk_${"t".repeat(40)}`, { plan: "free" }, { status: "ok" });
    await grantAiConsent(ana.userId, ana.profileId, META);
  };
  const ask = (reportId: string) => enqueueTask({ userId: ana.userId, profileId: ana.profileId, type: "MARKET_REPORT", params: { reportId }, dedupe: reportId }, META);
  const run = async (taskId: string) => {
    await processTask(taskId, { deadline: Date.now() + 280_000 });
    return prisma.aiTask.findUniqueOrThrow({ where: { id: taskId } });
  };

  it("recebe só os números, e o que escreve é conferido antes de aparecer", async () => {
    await allow();
    const calls = provider(READING);
    const { id } = await create();
    const task = await run((await ask(id)).id);
    expect(task).toMatchObject({ status: "DONE", result: { reportId: id, removed: 2 } });

    // Nada do perfil no pedido: nem o nome, nem a nota, nem os idiomas ou o direito de trabalho.
    expect(calls).toHaveLength(1);
    const sent = `${calls[0]!.system}\n${calls[0]!.prompt}`;
    expect(sent).toContain("RELATÓRIO: Desenvolvimento de software: Brasil, Estados Unidos, Portugal e Reino Unido");
    for (const secret of ["Ana Beatriz", "ana@example.com", "Nota para o perfil", "Precisa de visto", "depende de visto", "Belo Horizonte", "2000-05-10", "peso 3"]) expect(sent).not.toContain(secret);
    // Cabe no limite por minuto do plano gratuito.
    expect(sent.length).toBeLessThan(16_000);

    const { reading, readAt } = await find(id);
    expect(reading).toMatchObject({
      summary: "Os Estados Unidos pagam US$ 120.000 por ano, o que compra R$ 18.750 por mês no Brasil.",
      points: [{ title: "Portugal cresce mais" }],
      cautions: ["Em Portugal, só 120 pessoas responderam à pesquisa de salários."],
      removed: [{ reason: "cita Suíça, que não está no relatório" }, { reason: "troca o sinal de 4%" }],
    });
    expect(reading!.model).toBe("GPT-OSS 120B");
    expect(readAt).toEqual(NOW);
    expect((await listReports(ana.profileId))[0]).toMatchObject({ id, read: true });
  });

  it("se nada do resumo se sustenta, nada é publicado", async () => {
    await allow();
    provider({ ...READING, summary: "A Suíça paga US$ 500.000 por ano." });
    const { id } = await create();
    const task = await run((await ask(id)).id);
    expect(task.status).toBe("FAILED");
    expect(task.error).toContain("não estão no relatório");
    expect((await find(id)).reading).toBeNull();
  });

  it("relatório excluído antes da leitura encerra o pedido sem chamar o provedor", async () => {
    await allow();
    const calls = provider(READING);
    const { id } = await create();
    const { id: taskId } = await ask(id);
    await deleteReport(ana.userId, id);
    expect(await run(taskId)).toMatchObject({ status: "FAILED", error: "O relatório não existe mais." });
    expect(calls).toHaveLength(0);
  });

  it("sem autorização do perfil ou sem chave, o pedido nem entra na fila; o mesmo pedido não entra duas vezes", async () => {
    const { id } = await create();
    await expect(ask(id)).rejects.toBeInstanceOf(AiAccessError);
    await allow();
    const first = await ask(id);
    expect(await ask(id)).toEqual({ id: first.id, existing: true });
  });

  it("todos os relatórios de verdade cabem no pedido", async () => {
    for (const input of [COUNTRIES, OCCUPATION]) {
      const { id, title } = await create(input);
      const text = reportText(title, (await find(id)).data, 10_000);
      expect(text.length).toBeLessThanOrEqual(10_000);
      expect(text.match(/^## /gm)!.length).toBeGreaterThan(1);
    }
  });
});

describe("dados da conta (LGPD)", () => {
  it("a exportação traz as escolhas e os relatórios; excluir o perfil ou a conta leva tudo, menos as estatísticas públicas", async () => {
    await saveWeights(ana.profileId, { ...DEFAULT_WEIGHTS, language: 5 });
    await saveOccupation(ana.profileId, occupationBySlug("ciencia-de-dados")!);
    await create();
    const [exported] = (await exportAccountData(ana.userId, META)).profiles;
    expect(exported?.marketPreference).toMatchObject({ occupation: "ciencia-de-dados", weights: { ...DEFAULT_WEIGHTS, language: 5 } });
    expect(exported?.marketReports).toMatchObject([{ kind: "COUNTRIES", params: { countries: COUNTRIES.kind === "COUNTRIES" ? COUNTRIES.countries : [], occupation: DEV } }]);

    const facts = await prisma.marketObservation.count();
    const other = await makeProfile(ana.userId, { label: "Outro" });
    await saveWeights(other.id, { ...DEFAULT_WEIGHTS, pay: 1 });
    await createReport(ana.userId, other.id, OCCUPATION);
    await deleteProfile(ana.userId, other.id, META);
    expect([await prisma.marketReport.count(), await prisma.marketPreference.count()]).toEqual([1, 1]);
    expect(await deleteAccount(ana.userId, PASSWORD, "EXCLUIR", META)).toEqual({ ok: true });
    expect([await prisma.marketReport.count(), await prisma.marketPreference.count(), await prisma.marketObservation.count()]).toEqual([0, 0, facts]);
  });
});
