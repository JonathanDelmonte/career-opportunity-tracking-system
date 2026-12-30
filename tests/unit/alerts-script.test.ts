import { beforeEach, describe, expect, it } from "vitest";
import { ALERT_SCRIPT_VERSION, alertScript, TOKEN_PLACEHOLDER } from "@/modules/alerts/script";
import { fakeGmail, type FakeGmail, type FakeMessage } from "../gmail-script";

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
/** Todas da mesma conversa: o Gmail junta ao alerta o que a pessoa respondeu ou encaminhou. */
const message = (id: string, patch: Partial<FakeMessage> = {}): FakeMessage => ({ id, threadId: "conversa", from: "Alertas de vagas do LinkedIn <jobalerts-noreply@linkedin.com>", subject: "2 novas vagas", at: ago(5), text: id, html: `<p>${id}</p>`, ...patch });

let gmail: FakeGmail;
let received: { versao: number; html: string; texto: string }[];
let status: number;

beforeEach(() => {
  received = [];
  status = 200;
  gmail = fakeGmail(alertScript("https://farol.example/", "farol_alerta_token"), ({ url, method, headers, payload }) => {
    expect([url, method, headers.Authorization]).toEqual(["https://farol.example/api/v1/alertas/email", "post", "Bearer farol_alerta_token"]);
    if (status === 200) received.push(JSON.parse(payload!));
    return { status, body: "{}" };
  });
});

/** Roda o script e diz quais mensagens chegaram ao Farol. */
function sent(...messages: FakeMessage[]): string[] {
  gmail.messages.push(...messages);
  const before = received.length;
  gmail.run("enviarAlertasAoFarol");
  return received.slice(before).map((r) => r.texto);
}

describe("script dos alertas de vagas", () => {
  it("leva o endereço do Farol e o token, sem dados da pessoa", () => {
    const script = alertScript("https://farol.example/", "farol_alerta_token");
    expect(script).toContain('const FAROL_URL = "https://farol.example/api/v1/alertas/email";');
    expect(script).toContain('const FAROL_TOKEN = "farol_alerta_token";');
    expect(alertScript("https://farol.example", null)).toContain(`const FAROL_TOKEN = "${TOKEN_PLACEHOLDER}";`);
  });

  it("instala uma vez só, a cada 15 minutos, e já manda o que chegou", () => {
    gmail.messages.push(message("alerta"));
    gmail.run("instalarFarol");
    gmail.run("instalarFarol");
    expect(gmail.triggers).toEqual([{ handler: "enviarAlertasAoFarol", minutes: 15 }]);
    expect(received).toEqual([{ versao: ALERT_SCRIPT_VERSION, html: "<p>alerta</p>", texto: "alerta" }]);
  });

  it("a resposta e o encaminhamento da pessoa ficam na conta dela", () => {
    const reply = message("resposta", { from: "Ana Teste <ana@example.com>", subject: "Re: 2 novas vagas", at: ago(4), labels: ["SENT"] });
    const forward = message("encaminhado", { from: "ana@example.com", subject: "Fwd: 2 novas vagas", at: ago(3), labels: ["SENT"] });
    const answer = message("de um amigo", { from: "Bruno, do linkedin.com <bruno@example.com>", at: ago(2) });
    expect(sent(message("alerta"), reply, forward, answer)).toEqual(["alerta"]);
    // Nem são abertas.
    expect(gmail.opened).toEqual(["alerta"]);
    expect(sent(message("outro alerta", { at: ago(1) }))).toEqual(["outro alerta"]);
  });

  it("vale o endereço de quem mandou, e não o nome nem um site parecido", () => {
    const from = (id: string, sender: string) => message(id, { threadId: id, from: sender });
    expect(sent(from("endereço", "jobs-noreply@linkedin.com"), from("site", "Indeed <Alerta@Indeed.com>"), from("dentro do site", "Vagas <alertas@mail.gupy.io>")).sort()).toEqual(["dentro do site", "endereço", "site"]);
    expect(sent(from("nome", "indeed.com <golpe@example.com>"), from("parecido", "x@indeed.com.example.com"), from("outro do mesmo site", "Pessoa <pessoa@linkedin.com>"))).toEqual([]);
  });

  it("alerta antigo ou apagado da mesma conversa fica de fora", () => {
    expect(sent(message("de duas semanas atrás", { at: ago(14 * 24) }), message("apagado", { labels: ["TRASH"] }), message("de hoje", { at: ago(1) }))).toEqual(["de hoje"]);
  });

  it("cada alerta vai uma vez, e o que o Farol não recebeu vai na próxima", () => {
    expect(sent(message("primeiro"))).toEqual(["primeiro"]);
    expect(sent()).toEqual([]);
    status = 503;
    expect(sent(message("segundo", { at: ago(1) }))).toEqual([]);
    status = 200;
    expect(sent()).toEqual(["segundo"]);
    status = 401;
    expect(() => sent(message("terceiro", { at: ago(0) }))).toThrow("O Farol recusou o envio");
  });
});
