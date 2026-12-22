import { describe, expect, it } from "vitest";
import { cardView } from "@/modules/applications/card";
import { cleanDraft } from "@/modules/applications/email/compose";
import type { ApplicationCard } from "@/modules/applications/service";
import { echoValues } from "@/lib/forms";

/** O cartão resume a situação em uma frase: ela precisa ser a mais urgente, e nunca prometer o que não dá para fazer. */

const NOW = new Date("2026-12-22T15:00:00Z"); // 12h em São Paulo
const ctx = { now: NOW, timeZone: "America/Sao_Paulo", emailReady: true };

const card = (over: Partial<ApplicationCard> = {}) =>
  ({
    id: "a1",
    title: "Pessoa Desenvolvedora",
    company: "Empresa Beta",
    locationText: "Remoto",
    stage: "RESUME_READY",
    origin: "MANUAL",
    channel: "FORM",
    platform: "greenhouse",
    jobUrl: "https://job-boards.greenhouse.io/empresabeta/jobs/1",
    applyUrl: null,
    aiScore: 80,
    resume: { id: "r1", title: "Currículo principal" },
    coverLetterId: null,
    openQuestions: 0,
    toReview: 0,
    submission: null,
    nextReminder: null,
    sentAt: null,
    ...over,
  }) as ApplicationCard;
const note = (over: Partial<ApplicationCard>, c = ctx) => cardView(card(over), c, "Greenhouse").note?.text ?? null;

describe("cartão da candidatura", () => {
  it("diz o que falta antes de aprovar", () => {
    expect(note({ resume: null, openQuestions: 2 })).toBe("Escolha o currículo");
    expect(note({ openQuestions: 1 })).toBe("Falta 1 resposta sua");
    expect(note({ openQuestions: 3 })).toBe("Faltam 3 respostas suas");
    expect(note({})).toBe("Pronta para aprovar");
    expect(note({ toReview: 2 })).toBe("Pronta; confira 2 respostas");
    expect(note({ channel: "EMAIL" })).toBe("Pronta para aprovar");
    expect(note({ channel: "EMAIL" }, { ...ctx, emailReady: false })).toBe("Conecte o Gmail ou envie por conta própria");
    expect(note({ applyUrl: "https://www.linkedin.com/jobs/view/1" })).toBe("Este site só aceita envio feito por você");
  });

  it("o que já foi aprovado não conta como esperando a pessoa", () => {
    const queued = cardView(card({ stage: "AWAITING_APPROVAL", submission: { status: "QUEUED", method: "EXTENSION", notBefore: null } as ApplicationCard["submission"] }), ctx, "Greenhouse");
    expect(queued).toMatchObject({ inFlight: true, note: { text: "Na fila da extensão" } });
    const waiting = { status: "QUEUED", method: "EMAIL", notBefore: new Date("2026-12-23T11:00:00Z") } as ApplicationCard["submission"];
    expect(note({ stage: "AWAITING_APPROVAL", submission: waiting })).toBe("E-mail sai amanhã às 08:00");
    const failed = cardView(card({ stage: "AWAITING_APPROVAL", submission: { status: "FAILED", method: "EMAIL", notBefore: null } as ApplicationCard["submission"] }), ctx, "E-mail");
    expect(failed).toMatchObject({ inFlight: false, note: { tone: "danger", text: "O envio falhou" } });
    // Um envio incerto antigo não prende o cartão de quem já seguiu para a entrevista.
    const later = card({ stage: "INTERVIEW", submission: { status: "SENT", method: "EMAIL", notBefore: null } as ApplicationCard["submission"] });
    expect(cardView(later, ctx, "E-mail").inFlight).toBe(false);
  });

  it("depois do envio, mostra o próximo compromisso", () => {
    const reminder = (kind: string, dueAt: string, title = "Teste de lógica") => ({ id: "l1", kind, title, dueAt: new Date(dueAt) }) as NonNullable<ApplicationCard["nextReminder"]>;
    expect(note({ stage: "INTERVIEW", nextReminder: reminder("INTERVIEW", "2026-12-23T17:00:00Z") })).toBe("Entrevista amanhã às 14:00");
    expect(note({ stage: "INTERVIEW", nextReminder: reminder("INTERVIEW", "2026-12-21T17:00:00Z") })).toBe("Entrevista foi ontem às 14:00");
    expect(note({ stage: "SENT", nextReminder: reminder("TASK", "2026-12-22T20:00:00Z") })).toBe("Teste de lógica: hoje às 17:00");
    expect(note({ stage: "INTERVIEW" })).toBe("Sem data marcada");
    // Cobrar retorno só aparece quando chega a hora.
    expect(note({ stage: "SENT", sentAt: new Date("2026-12-20T15:00:00Z"), nextReminder: reminder("FOLLOW_UP", "2026-12-27T15:00:00Z") })).toBe("Enviada anteontem");
    expect(note({ stage: "SENT", nextReminder: reminder("FOLLOW_UP", "2026-12-22T14:00:00Z") })).toBe("Sem resposta até agora");
    expect(note({ stage: "REJECTED", nextReminder: reminder("TASK", "2026-12-23T17:00:00Z") })).toBeNull();
  });
});

describe("texto do e-mail", () => {
  it("fica igual na tela e no servidor, sem deixar criar cabeçalhos", () => {
    expect(cleanDraft({ to: " RH@Empresa.example ", subject: "Vaga\r\nBcc: outro@example.com ", body: "Olá,\r\n\r\nTexto.  \n" })).toEqual({
      to: "rh@empresa.example",
      subject: "Vaga Bcc: outro@example.com",
      body: "Olá,\n\nTexto.",
    });
  });
});

describe("valores devolvidos ao formulário", () => {
  it("um número que não deu para ler volta como foi digitado; senhas e segredos, nunca", () => {
    const typed = new FormData();
    typed.set("dailyLimit", "dez");
    expect(echoValues({ dailyLimit: NaN, weeklyLimit: 30, apiToken: "x", senha: "y" }, [], typed)).toEqual({ dailyLimit: "dez", weeklyLimit: 30 });
    expect(echoValues({ dailyLimit: NaN })).toEqual({ dailyLimit: "" });
  });
});
