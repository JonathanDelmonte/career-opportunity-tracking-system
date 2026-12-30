import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { POST } from "@/app/api/v1/alertas/email/route";
import { deleteAccount } from "@/modules/account/service";
import { ALERT_SCRIPT_VERSION } from "@/modules/alerts/script";
import { ALERT_TOKEN_PREFIX, alertsStatus, createAlertToken, EMAILS_PER_DAY, ingestAlertEmail, revokeEmailAlerts } from "@/modules/alerts/service";
import { registerLink } from "@/modules/opportunities/link";
import { parseFilters } from "@/modules/opportunities/filters";
import { getMatch, listMatches } from "@/modules/opportunities/service";
import { createOperation } from "@/modules/operations/service";
import { revokeGuardianConsent, saveGuardian } from "@/modules/profiles/profile-service";
import { saveCredential } from "@/modules/search/credentials";
import { upsertPostings } from "@/modules/search/store";
import { consumeUsage } from "@/modules/search/usage";
import { normalizePosting } from "@/modules/sources/normalize";
import { jobOperation, META, PASSWORD, exportedAccount, makeProfile, makeUser, resetDatabase } from "./helpers";

/**
 * Canais privados (alertas por e-mail e links registrados): o que chega por eles é só do perfil.
 * E-mails sintéticos no formato dos alertas reais, com empresas e vagas fictícias.
 */

const ALERT_HTML = `
  <p>Novas vagas para "desenvolvedor"</p>
  <a href="https://www.linkedin.com/comm/jobs/view/3912345678/?trackingId=a&amp;refId=b"><table><tr><td>Desenvolvedor(a) Python Júnior</td></tr><tr><td>Empresa Exemplo · São Paulo, SP (Híbrido)</td></tr></table></a>
  <a href="https://empresaexemplo.gupy.io/jobs/7654321?jobBoardSource=gupy_public_page">Estágio em Dados</a>
  <a href="https://www.linkedin.com/comm/jobs/search/?keywords=desenvolvedor">Ver todas as vagas</a>
  <a href="https://www.linkedin.com/comm/psettings/email">Cancelar inscrição</a>`;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const ALL = parseFilters({ aba: "all" });

async function setup() {
  const ana = await makeUser("ana@example.com");
  const profile = await makeProfile(ana);
  const token = await createAlertToken(ana, profile.id, { consent: true, meta: META });
  return { ana, profile, token };
}

beforeEach(resetDatabase);
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("alertas por e-mail: token e consentimento", () => {
  it("só gera o token com a autorização do perfil e guarda apenas a impressão dele", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    await expect(createAlertToken(ana, profile.id, { consent: false, meta: META })).rejects.toThrow("marque a autorização");
    expect(await prisma.emailAlertInbox.count()).toBe(0);

    const token = await createAlertToken(ana, profile.id, { consent: true, meta: META });
    expect(token.startsWith(ALERT_TOKEN_PREFIX)).toBe(true);
    expect(token.length).toBeGreaterThan(50);

    const inbox = await prisma.emailAlertInbox.findUniqueOrThrow({ where: { profileId: profile.id } });
    expect(inbox.tokenHash).toBe(sha256(token));
    expect(inbox.tokenHint).toBe(token.slice(-4));
    const consent = await prisma.consent.findFirstOrThrow({ where: { profileId: profile.id, kind: "email_alerts" } });
    expect(consent.version).toBe("2026-12");

    // O token em si não fica em lugar nenhum do banco.
    const everything = JSON.stringify([inbox, await prisma.auditLog.findMany(), await prisma.consent.findMany()]);
    expect(everything).not.toContain(token);
    expect(everything).not.toContain(token.slice(ALERT_TOKEN_PREFIX.length));
  });

  it("gerar outro token invalida o anterior na hora, sem duplicar a autorização", async () => {
    const { ana, profile, token } = await setup();
    const novo = await createAlertToken(ana, profile.id, { consent: false, meta: META });
    expect(novo).not.toBe(token);
    expect(await ingestAlertEmail(token, { html: ALERT_HTML })).toMatchObject({ ok: false, status: 401 });
    expect(await ingestAlertEmail(novo, { html: ALERT_HTML })).toMatchObject({ ok: true, found: 2 });
    expect(await prisma.consent.count({ where: { kind: "email_alerts" } })).toBe(1);
    const audits = await prisma.auditLog.findMany({ where: { action: "alerts.token.create" }, orderBy: { createdAt: "asc" } });
    expect(audits.map((a) => (a.metadata as { rotated: boolean }).rotated)).toEqual([false, true]);
  });

  it("limita a geração de tokens a 10 por hora", async () => {
    const { ana, profile } = await setup();
    for (let i = 0; i < 9; i++) await createAlertToken(ana, profile.id, { consent: false, meta: META });
    await expect(createAlertToken(ana, profile.id, { consent: false, meta: META })).rejects.toThrow("Muitos tokens");
  });

  it("perfil de menor só recebe alertas depois da autorização do responsável", async () => {
    const ana = await makeUser("ana@example.com");
    const minor = await makeProfile(ana, { label: "Irmão", fullName: "Pedro Teste", birthDate: "2010-06-01" });
    await expect(createAlertToken(ana, minor.id, { consent: true, meta: META })).rejects.toThrow("responsável");
    expect(await prisma.consent.count({ where: { kind: "email_alerts" } })).toBe(0);

    await saveGuardian(ana, minor.id, { guardianName: "Maria Responsável", guardianContact: null, consent: true }, META);
    const token = await createAlertToken(ana, minor.id, { consent: true, meta: META });
    expect(await ingestAlertEmail(token, { html: ALERT_HTML, versao: ALERT_SCRIPT_VERSION })).toMatchObject({ ok: true, found: 2 });
    expect(await alertsStatus(minor.id)).toBe("ok");

    // Sem ela de novo, os alertas param, e a tela diz por quê.
    await revokeGuardianConsent(ana, minor.id, META);
    expect(await ingestAlertEmail(token, { html: ALERT_HTML })).toMatchObject({ ok: false, status: 403 });
    expect(await alertsStatus(minor.id)).toBe("blocked");
  });

  it("diz se os alertas chegam e se o script instalado ficou para trás", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    expect(await alertsStatus(profile.id)).toBeNull();
    const token = await createAlertToken(ana, profile.id, { consent: true, meta: META });
    expect(await alertsStatus(profile.id)).toBe("waiting");
    // O primeiro script não dizia a versão.
    await ingestAlertEmail(token, { html: ALERT_HTML });
    expect(await alertsStatus(profile.id)).toBe("outdated");
    const novo = await createAlertToken(ana, profile.id, { consent: false, meta: META });
    expect(await alertsStatus(profile.id)).toBe("waiting");
    await ingestAlertEmail(novo, { html: ALERT_HTML, versao: ALERT_SCRIPT_VERSION });
    expect(await alertsStatus(profile.id)).toBe("ok");
    await revokeEmailAlerts(ana, profile.id, META);
    expect(await alertsStatus(profile.id)).toBeNull();
  });

  it("desativar recusa o script na hora e mantém as vagas já recebidas", async () => {
    const { ana, profile, token } = await setup();
    await ingestAlertEmail(token, { html: ALERT_HTML });

    expect(await revokeEmailAlerts(ana, profile.id, META)).toBe(true);
    expect(await ingestAlertEmail(token, { html: ALERT_HTML })).toMatchObject({ ok: false, status: 401 });
    expect(await prisma.emailAlertInbox.count()).toBe(0);
    const consent = await prisma.consent.findFirstOrThrow({ where: { kind: "email_alerts" } });
    expect(consent.revokedAt).not.toBeNull();
    expect(await prisma.opportunityMatch.count({ where: { profileId: profile.id } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: { in: ["alerts.token.revoke", "consent.email_alerts.revoke"] } } })).toBe(2);
    // Desativar de novo não faz nada.
    expect(await revokeEmailAlerts(ana, profile.id, META)).toBe(false);
  });
});

describe("alertas por e-mail: recebimento", () => {
  it("extrai as vagas do e-mail, guarda só para o perfil e não repete vagas já recebidas", async () => {
    const { profile, token } = await setup();
    const result = await ingestAlertEmail(token, { html: ALERT_HTML, texto: "Novas vagas para você" });
    expect(result).toEqual({ ok: true, found: 2, created: 2 });

    const matches = await prisma.opportunityMatch.findMany({ where: { profileId: profile.id }, include: { opportunity: true }, orderBy: { opportunity: { title: "asc" } } });
    expect(matches.map((m) => [m.opportunity.title, m.opportunity.url, m.status, m.foundVia])).toEqual([
      ["Desenvolvedor(a) Python Júnior", "https://www.linkedin.com/jobs/view/3912345678/", "NEW", ["email"]],
      ["Estágio em Dados", "https://empresaexemplo.gupy.io/jobs/7654321", "NEW", ["email"]],
    ]);
    for (const m of matches) {
      expect(m.opportunity.source).toBe("email");
      expect(m.opportunity.ownerProfileId).toBe(profile.id);
      expect(m.operationIds).toEqual([]);
      expect(m.eligibilityStatus).not.toBeNull();
    }
    expect(matches[0]!.opportunity.description).toBe("Empresa Exemplo · São Paulo, SP (Híbrido)");

    // O mesmo alerta de novo (o script pode reenviar): nada duplicado.
    expect(await ingestAlertEmail(token, { html: ALERT_HTML })).toEqual({ ok: true, found: 2, created: 0 });
    expect(await prisma.opportunity.count()).toBe(2);

    // E-mail sem vagas reconhecidas conta à parte (aparece na tela como aviso).
    expect(await ingestAlertEmail(token, { html: "<p>Atualize seu perfil</p>", texto: "Sem vagas hoje" })).toEqual({ ok: true, found: 0, created: 0 });

    const inbox = await prisma.emailAlertInbox.findUniqueOrThrow({ where: { profileId: profile.id } });
    expect(inbox).toMatchObject({ emailsReceived: 3, jobsFound: 4, emailsWithoutJobs: 1 });
    expect(inbox.lastReceivedAt).not.toBeNull();
  });

  it("e-mail só em texto: vaga sem título recebe um título que diz isso", async () => {
    const { profile, token } = await setup();
    await ingestAlertEmail(token, { texto: "Confira: https://empresaexemplo.gupy.io/jobs/7654321" });
    const [match] = await prisma.opportunityMatch.findMany({ where: { profileId: profile.id }, include: { opportunity: true } });
    expect(match!.opportunity.title).toBe("Vaga no Gupy (o alerta não trouxe o título)");
  });

  it("a mesma vaga em alertas de dois perfis fica separada, e um perfil nunca vê a do outro", async () => {
    const { ana, profile, token } = await setup();
    const bruno = await makeUser("bruno@example.com");
    const pb = await makeProfile(bruno, { fullName: "Bruno Teste" });
    const tokenB = await createAlertToken(bruno, pb.id, { consent: true, meta: META });

    await ingestAlertEmail(token, { html: ALERT_HTML });
    await ingestAlertEmail(tokenB, { html: ALERT_HTML });
    expect(await prisma.opportunity.count({ where: { ownerProfileId: profile.id } })).toBe(2);
    expect(await prisma.opportunity.count({ where: { ownerProfileId: pb.id } })).toBe(2);

    const anaList = await listMatches(ana, profile.id, ALL);
    const brunoList = await listMatches(bruno, pb.id, ALL);
    expect(anaList.total).toBe(2);
    expect(brunoList.total).toBe(2);
    const anaIds = new Set(anaList.rows.map((r) => r.opportunityId));
    for (const r of brunoList.rows) expect(anaIds.has(r.opportunityId)).toBe(false);

    // Bruno não abre a vaga da Ana nem lista o perfil dela.
    await expect(getMatch(bruno, anaList.rows[0]!.id)).rejects.toMatchObject({ name: "NotFoundError" });
    expect((await listMatches(bruno, profile.id, ALL)).total).toBe(0);
  });

  it("respeita o teto diário de e-mails por perfil", async () => {
    const { profile, token } = await setup();
    const inbox = await prisma.emailAlertInbox.findUniqueOrThrow({ where: { profileId: profile.id } });
    expect(await consumeUsage({ scope: `email:${inbox.id}`, limit: EMAILS_PER_DAY, amount: EMAILS_PER_DAY })).toBe(true);
    expect(await ingestAlertEmail(token, { html: ALERT_HTML })).toMatchObject({ ok: false, status: 429 });
    expect(await prisma.opportunityMatch.count()).toBe(0);
  });

  it("autorização revogada por fora (só o consentimento) também barra o recebimento", async () => {
    const { profile, token } = await setup();
    await prisma.consent.updateMany({ where: { profileId: profile.id, kind: "email_alerts" }, data: { revokedAt: new Date() } });
    expect(await ingestAlertEmail(token, { html: ALERT_HTML })).toMatchObject({ ok: false, status: 403 });
  });
});

describe("endereço que recebe os alertas (POST /api/v1/alertas/email)", () => {
  const post = (body: string, headers: Record<string, string> = {}) =>
    POST(new Request("https://farol.example.com/api/v1/alertas/email", { method: "POST", body, headers: { "content-type": "application/json", ...headers } }));

  it("aceita o token no cabeçalho Authorization e não devolve nada do e-mail", async () => {
    const { token } = await setup();
    const res = await post(JSON.stringify({ versao: ALERT_SCRIPT_VERSION, html: ALERT_HTML, texto: null }), { authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, vagas: 2, novas: 2 });
    expect(await prisma.emailAlertInbox.findFirst({ select: { scriptVersion: true } })).toEqual({ scriptVersion: ALERT_SCRIPT_VERSION });
  });

  it("recusa pedidos sem token, com token errado, com formato inválido ou grandes demais", async () => {
    const { token } = await setup();
    expect((await post(JSON.stringify({ html: ALERT_HTML }))).status).toBe(401);
    expect((await post(JSON.stringify({ html: ALERT_HTML }), { authorization: `Bearer ${ALERT_TOKEN_PREFIX}inexistente123` })).status).toBe(401);
    expect((await post(JSON.stringify({ html: ALERT_HTML }), { authorization: "Bearer outro-sistema-qualquer" })).status).toBe(401);
    expect((await post("isto não é JSON", { authorization: `Bearer ${token}` })).status).toBe(400);
    expect((await post(JSON.stringify({ html: 123 }), { authorization: `Bearer ${token}` })).status).toBe(400);
    expect((await post("{}", { authorization: `Bearer ${token}`, "content-length": "9999999" })).status).toBe(413);
    expect((await post(JSON.stringify({ html: "x".repeat(2_600_000) }), { authorization: `Bearer ${token}` })).status).toBe(413);
    expect(await prisma.opportunityMatch.count()).toBe(0);
  });
});

describe("vagas registradas por link", () => {
  it("LinkedIn: não abre a página; sem título pede o título, com título salva a vaga no perfil", async () => {
    const fetchSpy = vi.fn(async () => new Response("não deveria ser chamado", { status: 500 }));
    vi.stubGlobal("fetch", fetchSpy);
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const url = "https://www.linkedin.com/jobs/view/desenvolvedor-python-at-empresa-exemplo-3912345678/?trackingId=abc&utm_source=share";

    await expect(registerLink(ana, profile.id, { url, title: null, company: null }, META)).rejects.toMatchObject({ name: "LinkError", field: "title" });

    const result = await registerLink(ana, profile.id, { url, title: "Desenvolvedor Python", company: "Empresa Exemplo", location: "Recife, PE (híbrido)" }, META);
    expect(result).toMatchObject({ read: null, existing: false });
    expect(result.warning).toContain("LinkedIn");
    expect(fetchSpy).not.toHaveBeenCalled();

    const match = await prisma.opportunityMatch.findUniqueOrThrow({ where: { id: result.matchId }, include: { opportunity: true } });
    expect(match).toMatchObject({ status: "SAVED", foundVia: ["link"] });
    expect(match.opportunity).toMatchObject({
      source: "link",
      ownerProfileId: profile.id,
      title: "Desenvolvedor Python",
      company: "Empresa Exemplo",
      url: "https://www.linkedin.com/jobs/view/3912345678/",
      // O lugar digitado basta para conferir o direito de trabalho.
      countryCodes: ["BR"],
      workMode: "HYBRID",
    });

    // Registrar de novo (com outro formato do mesmo endereço) não duplica.
    const again = await registerLink(ana, profile.id, { url: "https://br.linkedin.com/jobs/view/3912345678", title: null, company: null }, META);
    expect(again).toMatchObject({ matchId: result.matchId, existing: true });
    expect(await prisma.opportunity.count()).toBe(1);
  });

  it("a vaga que chegou por alerta e depois foi registrada por link (ou o contrário) aparece uma vez só", async () => {
    const { ana, profile, token } = await setup();
    await ingestAlertEmail(token, { html: ALERT_HTML });
    const fromEmail = await prisma.opportunityMatch.findFirstOrThrow({ where: { profileId: profile.id, opportunity: { url: "https://www.linkedin.com/jobs/view/3912345678/" } } });

    const linked = await registerLink(ana, profile.id, { url: "https://www.linkedin.com/jobs/view/3912345678/?refId=xyz", title: null, company: null }, META);
    expect(linked).toMatchObject({ matchId: fromEmail.id, existing: true });
    const merged = await prisma.opportunityMatch.findUniqueOrThrow({ where: { id: fromEmail.id } });
    expect(merged).toMatchObject({ status: "SAVED", foundVia: ["email", "link"] });

    // O contrário: registrada primeiro por link, depois chega no alerta.
    const other = await registerLink(ana, profile.id, { url: "https://www.linkedin.com/jobs/view/3998765432/", title: "Estágio em TI", company: null }, META);
    const html = `<a href="https://www.linkedin.com/comm/jobs/view/3998765432/?trackingId=q">Estágio em TI</a>`;
    expect(await ingestAlertEmail(token, { html })).toMatchObject({ ok: true, found: 1, created: 0 });
    const both = await prisma.opportunityMatch.findUniqueOrThrow({ where: { id: other.matchId } });
    expect(both.foundVia).toEqual(["link", "email"]);
    expect(await prisma.opportunityMatch.count({ where: { profileId: profile.id } })).toBe(3);
    // A cópia do e-mail aponta para a vaga registrada (e aparece como "também em" na página da vaga).
    const detail = await getMatch(ana, other.matchId);
    expect(detail.duplicates.map((d) => d.source)).toEqual(["email"]);
  });

  it("recusa endereços internos ou sem ser http(s)", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    for (const url of ["http://localhost:3000/vaga", "http://127.0.0.1/admin", "ftp://exemplo.com/vaga", "https://intranet/vaga"])
      await expect(registerLink(ana, profile.id, { url, title: "Teste", company: null }, META)).rejects.toMatchObject({ name: "LinkError", field: "url" });
    expect(await prisma.opportunity.count()).toBe(0);
  });
});

describe("exportação e exclusão (LGPD)", () => {
  it("a exportação traz operações, vagas e alertas, sem token, impressão do token nem chaves de API", async () => {
    const { ana, profile, token } = await setup();
    await ingestAlertEmail(token, { html: ALERT_HTML });
    await createOperation(
      ana,
      profile.id,
      jobOperation({ name: "Python", keywords: ["python"], maxAgeDays: 30 }),
      { consent: false, meta: META },
    );
    await saveCredential(ana, "adzuna", { appId: "app-id-de-teste", appKey: "chave-secreta-de-teste-123" }, { dailyLimit: 100 });

    const data = await exportedAccount(ana);
    const [exported] = data.profiles;
    expect(exported!.operations).toHaveLength(1);
    expect(exported!.opportunities).toHaveLength(2);
    expect(exported!.opportunities[0]!.opportunity.source).toBe("email");
    expect(exported!.alertInbox).toMatchObject({ tokenHint: token.slice(-4), emailsReceived: 1, jobsFound: 2 });
    expect(data.sourceCredentials).toEqual([expect.objectContaining({ source: "adzuna", settings: { dailyLimit: 100 } })]);

    const json = JSON.stringify(data);
    for (const secret of [token, sha256(token), "tokenHash", "secretEnc", "chave-secreta-de-teste-123", "app-id-de-teste", "ownerProfileId", "leaseUntil"])
      expect(json).not.toContain(secret);
  });

  it("excluir a conta apaga operações, vagas privadas, alertas, chaves e cotas; vagas públicas ficam", async () => {
    const { ana, profile, token } = await setup();
    const bruno = await makeUser("bruno@example.com");
    await ingestAlertEmail(token, { html: ALERT_HTML });
    await saveCredential(ana, "jooble", { apiKey: "chave-jooble-de-teste" }, {});
    await consumeUsage({ scope: `jooble:${ana}`, limit: 100, userId: ana });
    const pub = normalizePosting("remotive", { externalId: "pub-1", url: "https://example.com/vaga/pub-1", sourceUrl: "https://example.com/vaga/pub-1", title: "Vaga pública" });
    const [ref] = await upsertPostings([pub!]);
    await prisma.opportunityMatch.create({ data: { profileId: profile.id, opportunityId: ref!.id, foundVia: ["remotive"] } });

    expect(await deleteAccount(ana, PASSWORD, "EXCLUIR", META)).toEqual({ ok: true });
    expect(await prisma.opportunity.count({ where: { source: "email" } })).toBe(0);
    expect(await prisma.opportunityMatch.count()).toBe(0);
    expect(await prisma.emailAlertInbox.count()).toBe(0);
    expect(await prisma.sourceCredential.count()).toBe(0);
    expect(await prisma.sourceUsage.count({ where: { userId: ana } })).toBe(0);
    expect(await prisma.opportunity.count({ where: { source: "remotive" } })).toBe(1);
    expect(await prisma.user.count({ where: { id: bruno } })).toBe(1);
  });
});
