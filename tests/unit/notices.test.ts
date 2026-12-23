import { describe, expect, it } from "vitest";
import { channelsFor, NOTICE_KINDS, OUTSIDE_KINDS, parseChoices, typeOf, type Channel } from "@/modules/notifications/catalog";
import { emailText, lifetime, pushText, telegramHtml, type NoticeItem } from "@/modules/notifications/compose";
import { deviceLabel, isAppleMobile } from "@/modules/notifications/push/device-label";
import { DEFAULT_RULES, isQuiet, nextAt, planDeliveries, type NoticeRules } from "@/modules/notifications/plan";

const ALL = new Set<Channel>(["push", "email", "telegram"]);
const SP = "America/Sao_Paulo";
const rules = (over: Partial<NoticeRules> = {}): NoticeRules => ({ ...DEFAULT_RULES, ...over });
/** 23/12/2026, 15:00 em São Paulo. */
const NOW = new Date("2026-12-23T18:00:00Z");
const NIGHT = new Date("2026-12-24T02:30:00Z"); // 23:30 em São Paulo

describe("assuntos e canais", () => {
  it("vale a escolha do perfil, depois a da conta, depois o padrão", () => {
    expect(channelsFor("new_jobs", {}, null)).toEqual(["push", "email", "telegram"]);
    expect(channelsFor("new_jobs", { new_jobs: ["email"] }, null)).toEqual(["email"]);
    expect(channelsFor("new_jobs", { new_jobs: ["email"] }, { new_jobs: [] })).toEqual([]);
    expect(channelsFor("new_jobs", { new_jobs: ["email"] }, { interview: [] })).toEqual(["email"]);
  });

  it("assunto da conta não muda por perfil", () => {
    expect(channelsFor("security", { security: ["push"] }, { security: [] })).toEqual(["push"]);
  });

  it("lê só assuntos e canais que existem", () => {
    expect(parseChoices({ new_jobs: ["push", "fax"], antigo: ["push"], interview: "push" })).toEqual({ new_jobs: ["push"] });
    expect(parseChoices(null)).toEqual({});
    expect(parseChoices(["push"])).toEqual({});
  });

  it("todo assunto tem o tipo que a tela de notificações conhece", () => {
    for (const k of OUTSIDE_KINDS) expect(typeOf(k)).toBe(NOTICE_KINDS[k].type);
    expect(typeOf("system")).toBe("system");
  });
});

describe("quando sai", () => {
  const plan = (kind: Parameters<typeof planDeliveries>[0]["kind"], r: NoticeRules, now = NOW, available: Set<Channel> = ALL) =>
    planDeliveries({ kind, account: {}, available, rules: r, now }).map((p) => [p.channel, p.digest, p.notBefore.toISOString()]);

  it("sem canal ligado, nada sai; assunto de rotina também não", () => {
    expect(plan("new_jobs", rules(), NOW, new Set())).toEqual([]);
    expect(plan("system", rules())).toEqual([]);
  });

  it("push e Telegram na hora; o e-mail espera o resumo do dia", () => {
    expect(plan("new_jobs", rules())).toEqual([
      ["push", false, NOW.toISOString()],
      ["email", true, "2026-12-24T11:00:00.000Z"],
      ["telegram", false, NOW.toISOString()],
    ]);
    expect(plan("new_jobs", rules({ emailMode: "now" }), NOW, new Set(["email"]))).toEqual([["email", false, NOW.toISOString()]]);
  });

  it("no silêncio, espera o fim dele, menos o que é urgente", () => {
    const quiet = rules({ quietFrom: 22 * 60, quietTo: 7 * 60 });
    expect(plan("new_jobs", quiet, NIGHT, new Set(["push"]))).toEqual([["push", false, "2026-12-24T10:00:00.000Z"]]);
    expect(plan("interview", quiet, NIGHT, ALL)).toEqual([
      ["push", false, NIGHT.toISOString()],
      ["email", false, NIGHT.toISOString()],
      ["telegram", false, NIGHT.toISOString()],
    ]);
  });

  it("o relatório diário já nasce no horário do resumo e não espera o de amanhã", () => {
    expect(plan("search_report", rules(), NOW, new Set(["email"]))).toEqual([["email", true, NOW.toISOString()]]);
  });

  it("reconhece o silêncio que atravessa a meia-noite, no fuso da pessoa", () => {
    const q = { quietFrom: 22 * 60, quietTo: 7 * 60, timeZone: SP };
    expect(isQuiet(q, NIGHT)).toBe(true);
    expect(isQuiet(q, NOW)).toBe(false);
    expect(isQuiet({ ...q, quietFrom: 13 * 60, quietTo: 16 * 60 }, NOW)).toBe(true);
    expect(isQuiet({ ...q, quietFrom: null }, NIGHT)).toBe(false);
    expect(isQuiet({ ...q, timeZone: "Asia/Tokyo" }, NIGHT)).toBe(false);
  });

  it("o próximo horário é sempre depois de agora", () => {
    expect(nextAt(16 * 60, SP, NOW).toISOString()).toBe("2026-12-23T19:00:00.000Z");
    expect(nextAt(15 * 60, SP, NOW).toISOString()).toBe("2026-12-24T18:00:00.000Z");
  });
});

describe("texto dos avisos", () => {
  const item = (over: Partial<NoticeItem> = {}): NoticeItem => ({ id: "n1", kind: "new_jobs", title: "3 novas vagas em “Estágio”", body: "2 sem impedimento.", createdAt: NOW, profile: null, ...over });
  const APP = "https://farol.example.com";

  it("um aviso leva ao assunto; vários viram uma lista só", () => {
    expect(pushText([item()], { discreet: false, now: NOW })).toMatchObject({ title: "3 novas vagas em “Estágio”", url: "/notificacoes/abrir/n1", tag: "n1", urgent: false, ttlSeconds: 48 * 3600 });
    const many = pushText([item(), item({ id: "n2", kind: "interview", title: "Entrevista hoje" })], { discreet: false, now: NOW });
    expect(many).toMatchObject({ title: "2 avisos novos no Farol", body: "3 novas vagas em “Estágio”\nEntrevista hoje", url: "/notificacoes", urgent: true });
  });

  it("no modo discreto, nenhum canal conta o assunto", () => {
    const secret = [item({ title: "Entrevista na Empresa Exemplo", body: "Amanhã" })];
    const texts = [
      JSON.stringify(pushText(secret, { discreet: true, now: NOW })),
      telegramHtml(secret, { discreet: true, appUrl: APP }),
      JSON.stringify(emailText(secret, { digest: false, discreet: true, appUrl: APP, timeZone: SP, now: NOW })),
    ];
    for (const t of texts) {
      expect(t).not.toMatch(/Entrevista|Exemplo|Amanhã/);
      expect(t).toContain("Há um aviso novo");
    }
  });

  it("diz de qual perfil é, sem repetir quando o texto já diz", () => {
    expect(pushText([item({ profile: "Ana" })], { discreet: false, now: NOW }).body).toBe("2 sem impedimento. (Ana)");
    expect(pushText([item({ profile: "Ana", body: "2 no perfil Ana." })], { discreet: false, now: NOW }).body).toBe("2 no perfil Ana.");
  });

  it("no Telegram, o texto de fora não vira marcação e cabe no limite", () => {
    const html = telegramHtml([item({ title: "Dev <b>C&A</b>", body: "x".repeat(9_000) })], { discreet: false, appUrl: APP });
    expect(html).toContain("<b>Dev &lt;b&gt;C&amp;A&lt;/b&gt;</b>");
    expect(html.length).toBeLessThanOrEqual(4096);
    const many = telegramHtml(Array.from({ length: 14 }, (_, i) => item({ id: `n${i}`, title: "&".repeat(200), body: "y".repeat(500) })), { discreet: false, appUrl: APP });
    expect(many.replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt);/g, "x").length).toBeLessThanOrEqual(4096);
    expect(many).toContain("e mais 4 no Farol.");
  });

  it("o e-mail junta o resumo do dia, com hora e link de cada aviso", () => {
    const { subject, body } = emailText([item(), item({ id: "n2", title: "Candidatura enviada" })], { digest: true, discreet: false, appUrl: APP, timeZone: SP, now: new Date("2026-12-24T11:00:00Z") });
    expect(subject).toBe("Farol: resumo com 2 avisos novos");
    expect(body).toContain("ontem às 15:00 · https://farol.example.com/notificacoes/abrir/n1");
    expect(body).toContain("https://farol.example.com/configuracoes/notificacoes");
  });

  it("o aviso perde a validade conforme o assunto", () => {
    expect(lifetime(item({ kind: "interview" }), new Date(NOW.getTime() + 13 * 3_600_000))).toBe(0);
    expect(lifetime(item({ kind: "new_jobs" }), new Date(NOW.getTime() + 13 * 3_600_000))).toBe(35 * 3600);
  });
});

describe("nome do aparelho", () => {
  const UA = {
    android: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
    samsung: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36",
    edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
    firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0",
    mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  };

  it("diz navegador e sistema", () => {
    expect(deviceLabel(UA.android)).toBe("Chrome no Android");
    expect(deviceLabel(UA.samsung)).toBe("Samsung Internet no Android");
    expect(deviceLabel(UA.edge)).toBe("Edge no Windows");
    expect(deviceLabel(UA.firefox)).toBe("Firefox no Linux");
    expect(deviceLabel(UA.mac)).toBe("Safari no Mac");
    expect(deviceLabel("")).toBe("Navegador");
  });

  it("reconhece o aplicativo instalado e o iPad, que se apresenta como Mac", () => {
    expect(deviceLabel(UA.iphone, { touch: true, installed: true })).toBe("Farol instalado no iPhone");
    expect(deviceLabel(UA.mac, { touch: true, installed: true })).toBe("Farol instalado no iPad");
    expect([isAppleMobile(UA.iphone, true), isAppleMobile(UA.mac, true), isAppleMobile(UA.mac, false), isAppleMobile(UA.android, true)]).toEqual([true, true, false, false]);
  });
});
