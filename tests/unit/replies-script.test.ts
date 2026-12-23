import { beforeEach, describe, expect, it } from "vitest";
import type { ApplicationClues } from "@/modules/replies/match";
import { REPLY_MANIFEST, replyScript } from "@/modules/replies/script";
import { gmailSearches, QUERIES_MAX } from "@/modules/replies/terms";
import { fakeGmail, gmailMatches, type FakeGmail, type FakeMessage } from "../gmail-script";

const NOW = new Date("2027-01-10T12:00:00Z");
const app = (patch: Partial<ApplicationClues> = {}): ApplicationClues => ({
  id: "a",
  stage: "SENT",
  title: "Analista de Dados",
  company: "Acme Tecnologia",
  jobUrl: "https://careers.acme.com/vagas/12",
  applyUrl: null,
  platform: null,
  since: NOW,
  emailTo: null,
  emailSubject: null,
  ...patch,
});
const message = (id: string, patch: Partial<FakeMessage> = {}): FakeMessage => ({ id, from: "Acme Tecnologia <rh@acme.com>", subject: "Sua candidatura", at: new Date(NOW.getTime() - 3_600_000), text: "Recebemos a sua candidatura.", ...patch });
const finds = (apps: ApplicationClues[], m: FakeMessage) => gmailSearches(apps).some((q) => gmailMatches(q, m, NOW));

describe("buscas no Gmail", () => {
  it("acha as respostas pelo domínio, pelo nome, pelo sistema de recrutamento e pela conversa", () => {
    expect(finds([app()], message("1", { from: "Pessoas <pessoas@acme.com>" }))).toBe(true);
    expect(finds([app()], message("2", { from: "Acme Tecnologia <no-reply@outro.example>" }))).toBe(true);
    expect(finds([app()], message("3", { from: "no-reply@us.greenhouse-mail.io", subject: "Thank you", text: "Thanks for your interest in Acme Tecnologia." }))).toBe(true);
    const byEmail = app({ company: "Contoso", jobUrl: "https://remotive.com/x/1", emailTo: "vagas@contoso.example", emailSubject: "Candidatura: Analista de Dados" });
    expect(finds([byEmail], message("4", { from: "vagas@contoso.example", subject: "Olá", text: "Tudo bem?" }))).toBe(true);
    expect(finds([byEmail], message("5", { from: "bruno@gmail.com", subject: "Re: Candidatura: Analista de Dados", text: "Tudo bem?" }))).toBe(true);
  });

  it("não traz o que não tem a ver", () => {
    // Da mesma empresa, mas sem nada de seleção de pessoal.
    expect(finds([app()], message("1", { subject: "Sua fatura", text: "Vence amanhã." }))).toBe(false);
    expect(finds([app()], message("2", { from: "Bruno <bruno@gmail.com>", subject: "Almoço", text: "A Acme Tecnologia abriu uma vaga." }))).toBe(false);
    expect(finds([app()], message("3", { at: new Date(NOW.getTime() - 20 * 86_400_000) }))).toBe(false);
    expect(finds([app()], message("4", { labels: ["SENT"] }))).toBe(false);
    expect(finds([app({ company: "Next" })], message("5", { from: "x@outro.example", subject: "Next steps", text: "Your application" }))).toBe(false);
    expect(gmailSearches([])).toEqual([]);
  });

  it("os sinais que o Gmail interpreta não quebram a busca", () => {
    for (const company of ['Acme "Labs" (Brasil)', "C&A {Modas}", "Banco: 24 horas", "\\"]) {
      const searches = gmailSearches([app({ company, emailTo: "x@y.example", emailSubject: 'Vaga "Dados" (remoto): Ana' })]);
      expect(() => searches.map((q) => gmailMatches(q, message("1"), NOW))).not.toThrow();
    }
    expect(finds([app({ company: "C&A Modas" })], message("1", { from: "C&A Modas <rh@cea.example>" }))).toBe(true);
  });

  it("com muitas candidaturas, as buscas continuam curtas e em número limitado", () => {
    const many = Array.from({ length: 200 }, (_, i) => app({ id: String(i), company: `Empresa Número ${i} de Tecnologia`, jobUrl: `https://empresa${i}.example/vagas/1` }));
    const searches = gmailSearches(many);
    expect(searches.length).toBe(QUERIES_MAX);
    expect(Math.max(...searches.map((q) => q.length))).toBeLessThanOrEqual(1_400);
    // Repetidas não ocupam espaço.
    expect(gmailSearches([app(), app(), app()])).toEqual(gmailSearches([app()]));
  });
});

describe("script do Gmail", () => {
  let gmail: FakeGmail;
  let received: { mensagens: Record<string, unknown>[] }[];
  let status: { busca: number; envio: number };
  let asked: number;

  beforeEach(() => {
    received = [];
    asked = 0;
    status = { busca: 200, envio: 200 };
    gmail = fakeGmail(
      replyScript("https://farol.example/", "farol_resposta_token"),
      ({ url, method, headers, payload }) => {
        expect(headers.Authorization).toBe("Bearer farol_resposta_token");
        if (url === "https://farol.example/api/v1/respostas/busca") {
          expect(method).toBe("get");
          asked++;
          return { status: status.busca, body: JSON.stringify({ buscas: gmailSearches([app()]) }) };
        }
        expect(url).toBe("https://farol.example/api/v1/respostas");
        if (status.envio === 200) received.push(JSON.parse(payload!) as (typeof received)[number]);
        return { status: status.envio, body: "{}" };
      },
      () => NOW,
    );
  });

  it("instala um acionador só, mesmo instalado duas vezes", () => {
    gmail.run("instalarFarol");
    gmail.run("instalarFarol");
    expect(gmail.triggers).toEqual([{ handler: "lerRespostas", minutes: 15 }]);
  });

  it("envia só o necessário de cada mensagem, uma vez", () => {
    gmail.messages = [
      message("18f0a", { threadId: "18f00", replyTo: "talentos@acme.com", authentication: "mx.google.com; dmarc=pass", text: `Recebemos a sua candidatura. ${"á".repeat(9_000)}` }),
      message("18f0b", { from: "Bruno <bruno@gmail.com>", subject: "Almoço", text: "Vamos?" }),
    ];
    gmail.run();
    expect(received).toHaveLength(1);
    const [sent] = received[0]!.mensagens;
    expect(received[0]!.mensagens).toHaveLength(1);
    expect(sent).toMatchObject({ id: "18f0a", conversa: "18f00", de: "Acme Tecnologia <rh@acme.com>", responderPara: "talentos@acme.com", assunto: "Sua candidatura", data: NOW.getTime() - 3_600_000, autenticacao: "mx.google.com; dmarc=pass", spam: false });
    expect((sent!.texto as string).length).toBe(6_000);
    // As outras mensagens nem são abertas.
    expect(gmail.opened).toEqual(["18f0a"]);

    gmail.run();
    expect(received).toHaveLength(1);
    expect(gmail.opened).toEqual(["18f0a"]);
    // As buscas ficam guardadas: o Farol só é acordado quando há novidade.
    expect(asked).toBe(1);
    expect(gmail.cache.get("farolBuscas")?.seconds).toBe(10_800);
  });

  it("marca o spam e ignora lixeira e enviados", () => {
    gmail.messages = [message("1", { labels: ["SPAM"] }), message("2", { labels: ["TRASH"] }), message("3", { labels: ["INBOX"] })];
    gmail.run();
    expect(received[0]!.mensagens.map((m) => [m.id, m.spam])).toEqual([["1", true], ["3", false]]);
    gmail.run();
    expect(received).toHaveLength(1);
  });

  it("lê mensagem só em HTML, em bytes e em outra codificação", () => {
    const html = "<html><head><title>x</title><style>p{color:red}</style></head><body><p>Ol&aacute;, Ana!</p><p>Recebemos a sua <b>candidatura</b>\n para a vaga.</p></body></html>";
    gmail.messages = [message("1", { text: "Veja em HTML.", html, asBytes: true }), message("2", { text: "Seleção: recebemos a sua candidatura.", charset: "latin1" })];
    gmail.run();
    const texts = Object.fromEntries(received[0]!.mensagens.map((m) => [m.id, m.texto]));
    expect(texts["1"]).toBe("Ol&aacute;, Ana!\n\nRecebemos a sua candidatura para a vaga.");
    expect(texts["2"]).toBe("Seleção: recebemos a sua candidatura.");
  });

  it("no máximo 20 por vez, e o resto na próxima", () => {
    gmail.messages = Array.from({ length: 30 }, (_, i) => message(`m${i}`, { at: new Date(NOW.getTime() - i * 1_000) }));
    gmail.run();
    gmail.run();
    gmail.run();
    expect(received.map((r) => r.mensagens.length)).toEqual([20, 10]);
    expect(new Set(received.flatMap((r) => r.mensagens.map((m) => m.id))).size).toBe(30);
  });

  it("a memória das mensagens vistas cabe no limite do Google", () => {
    gmail.properties.set("farolVistas", JSON.stringify(Array.from({ length: 400 }, (_, i) => `18f0a1b2c3d4${String(i).padStart(4, "0")}`)));
    gmail.messages = [message("18f0a1b2c3d4ffff")];
    gmail.run();
    const seen = JSON.parse(gmail.properties.get("farolVistas")!) as string[];
    expect(seen).toHaveLength(400);
    expect(seen.at(-1)).toBe("18f0a1b2c3d4ffff");
  });

  it("Farol fora do ar: tenta de novo depois; token recusado: avisa a pessoa pelo Google", () => {
    gmail.messages = [message("1")];
    status.envio = 503;
    gmail.run();
    expect(gmail.properties.has("farolVistas")).toBe(false);
    status.envio = 200;
    gmail.run();
    expect(received).toHaveLength(1);

    gmail.messages.push(message("2"));
    status.envio = 401;
    expect(() => gmail.run()).toThrow(/recusou o acesso/);
    gmail.cache.clear();
    status.busca = 429;
    expect(() => gmail.run()).not.toThrow();
    status.busca = 403;
    expect(() => gmail.run()).toThrow(/recusou o acesso/);
  });

  it("pede só leitura do Gmail e não usa nada que escreva", () => {
    const manifest = JSON.parse(REPLY_MANIFEST) as { oauthScopes: string[]; dependencies: { enabledAdvancedServices: { userSymbol: string }[] } };
    expect(manifest.oauthScopes.filter((s) => /gmail|mail/.test(s))).toEqual(["https://www.googleapis.com/auth/gmail.readonly"]);
    expect(manifest.dependencies.enabledAdvancedServices[0]!.userSymbol).toBe("Gmail");
    const source = replyScript("https://farol.example", null);
    expect(source).toContain("COLE_AQUI_O_TOKEN");
    expect(source).not.toMatch(/GmailApp|MailApp|\.send\(|\.modify\(|\.trash\(|\.remove\(|\.insert\(/);
  });
});
