import { describe, expect, it } from "vitest";
import { addDays, clockLabel, formatDayTime, isTimeZone, parseLocalInput, parseTimeInput, toLocalInput, toTimeInput, zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import { dialCode, parsePhone } from "@/lib/phone";
import { checkLimits, usage, type LimitSettings, type SentRecord } from "@/modules/applications/limits";
import { applyUrlFor, findApplicationEmail, greenhouseJob, planChannel, platformOf, requestedSubject } from "@/modules/applications/channel";
import { BOARD_COLUMNS, STAGES, STAGE_LABELS, columnOf, milestonesAfter } from "@/modules/applications/stages";

const SP = "America/Sao_Paulo";

describe("fuso horário", () => {
  it("converte entre horário local e UTC, com e sem horário de verão", () => {
    // São Paulo: UTC-3 o ano todo desde 2019.
    expect(zonedTimeToUtc({ year: 2026, month: 12, day: 22 }, 8 * 60, SP).toISOString()).toBe("2026-12-22T11:00:00.000Z");
    // Lisboa: UTC+0 no inverno, UTC+1 no verão.
    expect(zonedTimeToUtc({ year: 2026, month: 1, day: 10 }, 9 * 60, "Europe/Lisbon").toISOString()).toBe("2026-01-10T09:00:00.000Z");
    expect(zonedTimeToUtc({ year: 2026, month: 7, day: 10 }, 9 * 60, "Europe/Lisbon").toISOString()).toBe("2026-07-10T08:00:00.000Z");
    expect(zonedParts(new Date("2026-12-22T02:30:00Z"), SP)).toMatchObject({ year: 2026, month: 12, day: 21, hour: 23, minute: 30, weekday: 1 });
    expect(zonedParts(new Date("2026-12-20T15:00:00Z"), SP).weekday).toBe(7);
  });

  it("lê e escreve campos de data e hora", () => {
    const d = parseLocalInput("2027-01-05T14:30", SP)!;
    expect(d.toISOString()).toBe("2027-01-05T17:30:00.000Z");
    expect(toLocalInput(d, SP)).toBe("2027-01-05T14:30");
    expect(parseLocalInput("2027-02-30T10:00", SP)).toBeNull();
    expect(parseLocalInput("ontem", SP)).toBeNull();
    expect(parseTimeInput("08:05")).toBe(485);
    expect(parseTimeInput("24:00")).toBeNull();
    expect(toTimeInput(485)).toBe("08:05");
    expect(clockLabel(480)).toBe("8h");
    expect(clockLabel(1170)).toBe("19h30");
    expect(isTimeZone(SP)).toBe(true);
    expect(isTimeZone("Lua/Mar")).toBe(false);
    expect(addDays({ year: 2026, month: 12, day: 31 }, 1)).toEqual({ year: 2027, month: 1, day: 1 });
  });

  it("diz hoje, amanhã e ontem pelo dia de quem lê, não pelo do servidor", () => {
    const now = new Date("2026-12-22T01:30:00Z"); // 21 de dezembro, 22h30 em São Paulo; já dia 22 em Lisboa.
    const at = new Date("2026-12-22T12:00:00Z");
    expect(formatDayTime(at, now, SP)).toBe("amanhã às 09:00");
    expect(formatDayTime(at, now, "Europe/Lisbon")).toBe("hoje às 12:00");
    expect(formatDayTime(new Date("2026-12-20T15:00:00Z"), now, SP)).toBe("ontem às 12:00");
    expect(formatDayTime(new Date("2026-12-28T17:05:00Z"), now, SP)).toBe("28 de dez. às 14:05");
    expect(formatDayTime(new Date("2027-01-03T17:00:00Z"), now, SP)).toBe("3 de jan. de 2027 às 14:00");
  });
});

describe("telefone", () => {
  it("separa país e número", () => {
    expect(parsePhone("+55 (11) 98765-4321", "BR")).toMatchObject({ e164: "+5511987654321", country: "BR", dial: "55", national: "11987654321" });
    expect(parsePhone("(11) 98765-4321", "BR")).toMatchObject({ e164: "+5511987654321", national: "11987654321" });
    expect(parsePhone("011 98765-4321", "BR")?.e164).toBe("+5511987654321");
    expect(parsePhone("55 11 98765-4321", "BR")?.e164).toBe("+5511987654321");
    expect(parsePhone("+351 912 345 678", "BR")).toMatchObject({ country: "PT", national: "912345678" });
    expect(parsePhone("+1 416 555 0100", "CA")).toMatchObject({ country: "CA", dial: "1" });
    expect(parsePhone("+1 212 555 0100", "BR")).toMatchObject({ country: "US" });
    expect(parsePhone("06 1234 5678", "IT")?.e164).toBe("+390612345678");
  });
  it("não inventa país e recusa o que não é telefone", () => {
    expect(parsePhone("98765-4321", null)).toMatchObject({ e164: null, country: null, national: "987654321" });
    expect(parsePhone("ramal", "BR")).toBeNull();
    expect(parsePhone("", "BR")).toBeNull();
    expect(dialCode("br")).toBe("55");
    expect(dialCode("ZZ")).toBeNull();
  });
});

const limits: LimitSettings = {
  dailyLimit: 3,
  weeklyLimit: 10,
  sourceDailyLimit: 2,
  operationDailyLimit: 2,
  minIntervalMinutes: 10,
  weekdays: [1, 2, 3, 4, 5],
  windowStart: 8 * 60,
  windowEnd: 20 * 60,
  timeZone: SP,
  pausedAt: null,
  pausedReason: null,
};
const at = (iso: string, source = "greenhouse", operationIds: string[] = []): SentRecord => ({ sentAt: new Date(iso), source, operationIds });
const target = { source: "greenhouse", operationIds: ["op1"] };

describe("limites de envio", () => {
  // 22/12/2026 é uma terça-feira.
  const tuesdayNoon = new Date("2026-12-22T15:00:00Z");

  it("libera quando nada impede", () => {
    expect(checkLimits(limits, [], target, tuesdayNoon)).toEqual({ ok: true, reasons: [], nextAt: tuesdayNoon });
  });

  it("respeita o intervalo mínimo", () => {
    const r = checkLimits(limits, [at("2026-12-22T14:55:00Z", "lever")], target, tuesdayNoon);
    expect(r.ok).toBe(false);
    expect(r.reasons.map((x) => x.code)).toEqual(["interval"]);
    expect(r.nextAt?.toISOString()).toBe("2026-12-22T15:05:00.000Z");
  });

  it("limite por dia vale para o dia local e libera no próximo dia permitido, no início do horário", () => {
    const sent = [at("2026-12-22T11:00:00Z", "a"), at("2026-12-22T12:00:00Z", "b"), at("2026-12-22T13:00:00Z", "c")];
    const r = checkLimits(limits, sent, target, tuesdayNoon);
    expect(r.reasons.map((x) => x.code)).toEqual(["daily"]);
    expect(r.nextAt?.toISOString()).toBe("2026-12-23T11:00:00.000Z");
    // 23h30 de ontem em São Paulo (02h30 UTC de hoje) não conta para hoje.
    expect(checkLimits(limits, [at("2026-12-22T02:30:00Z", "a"), ...sent.slice(1)], target, tuesdayNoon).ok).toBe(true);
  });

  it("limite por fonte e por operação", () => {
    const sameSource = [at("2026-12-22T11:00:00Z"), at("2026-12-22T12:00:00Z")];
    expect(checkLimits(limits, sameSource, target, tuesdayNoon).reasons[0]?.code).toBe("source");
    expect(checkLimits(limits, sameSource, { source: "lever", operationIds: [] }, tuesdayNoon).ok).toBe(true);
    const sameOperation = [at("2026-12-22T11:00:00Z", "x", ["op1"]), at("2026-12-22T12:00:00Z", "y", ["op1", "op2"])];
    expect(checkLimits(limits, sameOperation, { source: "z", operationIds: ["op1"] }, tuesdayNoon).reasons[0]?.code).toBe("operation");
  });

  it("limite de 7 dias corridos libera quando o mais antigo completa uma semana", () => {
    const week = Array.from({ length: 10 }, (_, i) => at(new Date(Date.UTC(2026, 11, 16, 13 + i * 14)).toISOString(), `s${i}`));
    const r = checkLimits({ ...limits, dailyLimit: 10 }, week, target, new Date("2026-12-22T15:00:00Z"));
    expect(r.reasons.map((x) => x.code)).toContain("weekly");
    expect(r.nextAt?.toISOString()).toBe("2026-12-23T13:00:00.000Z");
  });

  it("fora do horário e nos dias não permitidos, aponta o próximo horário", () => {
    const night = checkLimits(limits, [], target, new Date("2026-12-23T01:00:00Z"));
    expect(night.reasons[0]).toMatchObject({ code: "window", message: "Fora do horário permitido (das 8h às 20h)." });
    expect(night.nextAt?.toISOString()).toBe("2026-12-23T11:00:00.000Z");
    // Sábado → segunda às 8h.
    const saturday = checkLimits(limits, [], target, new Date("2026-12-26T15:00:00Z"));
    expect(saturday.reasons[0]?.code).toBe("weekday");
    expect(saturday.nextAt?.toISOString()).toBe("2026-12-28T11:00:00.000Z");
  });

  it("janela que passa da meia-noite e janela aberta o dia todo", () => {
    const overnight = { ...limits, windowStart: 22 * 60, windowEnd: 6 * 60, weekdays: [1, 2, 3, 4, 5, 6, 7] };
    expect(checkLimits(overnight, [], target, new Date("2026-12-23T04:00:00Z")).ok).toBe(true); // 1h
    expect(checkLimits(overnight, [], target, tuesdayNoon).nextAt?.toISOString()).toBe("2026-12-23T01:00:00.000Z"); // 22h
    expect(checkLimits({ ...limits, windowStart: 0, windowEnd: 0 }, [], target, new Date("2026-12-23T04:00:00Z")).ok).toBe(true);
  });

  it("em pausa não há próximo horário; limite zero nunca libera", () => {
    const paused = checkLimits({ ...limits, pausedAt: tuesdayNoon, pausedReason: "Três erros seguidos." }, [], target, tuesdayNoon);
    expect(paused).toEqual({ ok: false, reasons: [{ code: "paused", message: "Três erros seguidos." }], nextAt: null });
    expect(checkLimits({ ...limits, dailyLimit: 0 }, [], target, tuesdayNoon).nextAt).toBeNull();
    expect(checkLimits({ ...limits, weekdays: [] }, [], target, tuesdayNoon).nextAt).toBeNull();
  });

  it("mostra o uso do dia e da semana", () => {
    expect(usage(limits, [at("2026-12-22T12:00:00Z"), at("2026-12-20T12:00:00Z"), at("2026-12-10T12:00:00Z")], tuesdayNoon)).toEqual({ today: 1, week: 2 });
  });
});

describe("canal da candidatura", () => {
  it("reconhece os sistemas de vagas pelo endereço", () => {
    expect(platformOf("https://job-boards.greenhouse.io/empresa/jobs/123").key).toBe("greenhouse");
    expect(platformOf("https://jobs.eu.lever.co/empresa/abc").key).toBe("lever");
    expect(platformOf("https://empresa.gupy.io/jobs/1")).toMatchObject({ key: "gupy", channel: "PORTAL", fill: "fill" });
    for (const url of ["https://carreiras.iel.org.br/ES/vaga/estagio/1/vaga", "https://talento.ielpr.com.br/vaga/1"]) expect(platformOf(url)).toMatchObject({ key: "iel", channel: "PORTAL", fill: "fill" });
    expect(platformOf("https://careers.un.org/jobSearchDescription/900001?language=en")).toMatchObject({ key: "un", channel: "PORTAL", help: expect.stringContaining("A ONU não cobra nada") });
    expect(platformOf("https://vagas.fun.org/1").key).toBe("site");
    expect(platformOf("https://www.linkedin.com/jobs/view/1")).toMatchObject({ key: "linkedin", fill: "copy" });
    expect(platformOf("https://www.instagram.com/p/1")).toMatchObject({ key: "blocked", fill: "copy" });
    expect(platformOf("https://empresa.com/vagas?gh_jid=99").key).toBe("greenhouse");
    // Domínio parecido não é o site.
    expect(platformOf("https://notgupy.io.exemplo.com/x").key).toBe("site");
    expect(platformOf("sem endereço").key).toBe("site");
  });

  it("monta o endereço do formulário", () => {
    expect(applyUrlFor("https://jobs.lever.co/empresa/abc?utm=1")).toBe("https://jobs.lever.co/empresa/abc/apply");
    expect(applyUrlFor("https://jobs.ashbyhq.com/empresa/abc/")).toBe("https://jobs.ashbyhq.com/empresa/abc/application");
    expect(applyUrlFor("https://jobs.lever.co/empresa/abc/apply")).toBeNull();
    expect(applyUrlFor("https://job-boards.greenhouse.io/empresa/jobs/1")).toBeNull();
  });

  it("identifica a vaga do Greenhouse", () => {
    expect(greenhouseJob("https://boards.greenhouse.io/Empresa/jobs/123?gh_src=1")).toEqual({ board: "empresa", jobId: "123" });
    expect(greenhouseJob("https://boards.greenhouse.io/embed/job_app?for=empresa&token=77")).toEqual({ board: "empresa", jobId: "77" });
    expect(greenhouseJob("https://empresa.com/vagas?gh_jid=99")).toBeNull();
  });

  it("acha o e-mail que recebe currículos e o assunto pedido", () => {
    expect(findApplicationEmail('Interessados devem enviar o currículo para vagas@empresa.com.br com o assunto "Estágio em TI".')).toEqual({ email: "vagas@empresa.com.br", subject: "Estágio em TI" });
    expect(findApplicationEmail("Send your resume to jobs [at] company [dot] com. Subject: Backend Developer")).toEqual({ email: "jobs@company.com", subject: "Backend Developer" });
    // Entre dois endereços, o de recrutamento perto do pedido de currículo.
    expect(findApplicationEmail("Dúvidas sobre a vaga: contato@empresa.com. Envie seu CV para rh@empresa.com até sexta.")?.email).toBe("rh@empresa.com");
    expect(requestedSubject("Coloque no assunto do e-mail: Vaga 123")).toBe("Vaga 123");
  });

  it.each([
    // "Buscamos" e "deficiência" não são motivo para descartar o endereço.
    ["Buscamos auxiliar administrativo com conhecimento de TI. Envie seu currículo para vagas@empresa.com.", "vagas@empresa.com"],
    ["Vaga aberta também para pessoas com deficiência. Envie seu currículo para rh@empresa.com", "rh@empresa.com"],
    ["Vaga exclusiva para pessoas com deficiência: envie o currículo com laudo para pcd@empresa.com", "pcd@empresa.com"],
    ["Os seus dados pessoais seguem a LGPD.\nInteressados: maria.souza@empresa.com.br", "maria.souza@empresa.com.br"],
    ["Como participar: envie o seu CV\nAssunto: Estágio\nE-mail: selecao@empresa.com", "selecao@empresa.com"],
    ["Gostou da vaga? Mande para talentos@empresa.com", "talentos@empresa.com"],
    ["Para mais informações e envio de currículos: contato@empresa.com", "contato@empresa.com"],
  ])("reconhece o pedido em: %s", (text, email) => {
    expect(findApplicationEmail(text)?.email).toBe(email);
  });

  it.each([
    "Candidate-se pelo site com o seu currículo. Dúvidas: contato@empresa.com",
    "Dúvidas? Fale com maria@empresa.com. Para se candidatar, use o botão.",
    "Apply on our website. Questions? Email jobs@company.com",
    "Envie as suas dúvidas para contato@empresa.com",
    "Candidaturas só pelo site: não envie currículo para contato@empresa.com",
    "A empresa nunca pede dinheiro a quem se candidata. Denuncie golpes em rh@empresa.com",
  ])("não confunde com o endereço de candidatura: %s", (text) => {
    expect(findApplicationEmail(text)).toBeNull();
  });

  it("ignora caixas que não recebem candidaturas", () => {
    expect(findApplicationEmail("If you need an accommodation to apply, contact accommodations@company.com.")).toBeNull();
    expect(findApplicationEmail("If you need reasonable accommodation to complete your application, email jobs@company.com.")).toBeNull();
    expect(findApplicationEmail("Tratamos os dados da candidatura conforme a política: privacidade@empresa.com")).toBeNull();
    expect(findApplicationEmail("Fale com a imprensa: maria@empresa.com")).toBeNull();
    expect(findApplicationEmail(null)).toBeNull();
  });

  it("em sistema de vagas, o formulário vence o e-mail do texto", () => {
    const text = "Envie seu currículo para vagas@empresa.com";
    expect(planChannel({ url: "https://jobs.lever.co/empresa/1", source: "lever", description: text })).toMatchObject({ channel: "FORM", platform: "lever", email: null, applyUrl: "https://jobs.lever.co/empresa/1/apply" });
    expect(planChannel({ url: "https://empresa.com/vagas/1", source: "jooble", description: text })).toMatchObject({ channel: "EMAIL", platform: null, viaAggregator: true });
    expect(planChannel({ url: "https://remotive.com/remote-jobs/1", source: "remotive", description: "Apply on the site." })).toMatchObject({ channel: "FORM", viaAggregator: true });
  });

  it("em site que só publica o anúncio, o texto diz o caminho", () => {
    const plan = (description: string | null) => planChannel({ url: "https://www.linkedin.com/jobs/view/3912345678/", source: "link", description });
    expect(plan(null)).toMatchObject({ channel: "PORTAL", platform: "linkedin", email: null, applyUrl: null });
    expect(plan("Envie seu currículo para vagas@empresa.com")).toMatchObject({ channel: "EMAIL", platform: "linkedin", email: { email: "vagas@empresa.com" } });
    expect(plan("Requisitos\nPython\n\nComo se candidatar\nInscreva-se em https://empresa.gupy.io/jobs/12345.")).toMatchObject({ channel: "PORTAL", platform: "gupy", applyUrl: "https://empresa.gupy.io/jobs/12345" });
    expect(plan("Dúvidas: privacidade@empresa.com")).toMatchObject({ channel: "PORTAL", platform: "linkedin", email: null });
  });

  it.each([
    ["https://jobs.smartrecruiters.com/Empresa/744000168706195", "smartrecruiters"],
    ["https://apply.workable.com/j/C2BF69F889", "workable"],
    ["https://empresa.recruitee.com/o/analista", "recruitee"],
    ["https://empresa.jobs.personio.de/job/2919688", "personio"],
  ])("formulário sem login em %s", (url, platform) => {
    expect(planChannel({ url, source: platform, description: "Dúvidas: vagas@empresa.com" })).toMatchObject({ channel: "FORM", platform, email: null, applyUrl: null, viaAggregator: false });
    expect(platformOf(url).fill).toBe("fill");
  });

  describe("publicação numa comunidade do GitHub", () => {
    const plan = (description: string) => planChannel({ url: "https://github.com/backend-br/vagas/issues/1", source: "github", description });

    it("pede o currículo por e-mail", () => {
      expect(plan("Sobre a vaga\n\nComo se candidatar\nPor favor envie um email para vagas@example.com com seu CV anexado - enviar no assunto: Vaga Back-end")).toMatchObject({
        channel: "EMAIL",
        email: { email: "vagas@example.com", subject: "Vaga Back-end" },
      });
    });

    it("indica outra página: vale o sistema de vagas de lá", () => {
      const text = (url: string) => `Descrição\nVeja https://example.com/sobre\n\nComo se candidatar\nInscrições pelo nosso formulário (${url}).\n`;
      expect(plan(text("https://empresa.gupy.io/jobs/12345"))).toMatchObject({ channel: "PORTAL", platform: "gupy", applyUrl: "https://empresa.gupy.io/jobs/12345" });
      expect(plan(text("https://jobs.lever.co/empresa/1"))).toMatchObject({ channel: "FORM", platform: "lever", applyUrl: "https://jobs.lever.co/empresa/1/apply" });
      expect(plan(text("https://example.com/vaga?a=1&b=2"))).toMatchObject({ channel: "FORM", platform: null, applyUrl: "https://example.com/vaga?a=1&b=2" });
    });

    it("sem indicação clara: leva à publicação, só com os textos para copiar", () => {
      for (const text of ["Veja https://example.com/sobre", "Como se candidatar\nMe chame no https://www.linkedin.com/in/pessoa ou https://wa.me/5500000000000", ""]) {
        const p = plan(text);
        expect(p).toMatchObject({ channel: "PORTAL", platform: "github", applyUrl: null, email: null });
      }
      expect(platformOf("https://github.com/backend-br/vagas/issues/1")).toMatchObject({ fill: "copy", help: expect.stringContaining("os comentários de lá são públicos") });
    });
  });
});

describe("etapas", () => {
  it("toda etapa tem nome e coluna", () => {
    for (const s of STAGES) {
      expect(STAGE_LABELS[s]).toBeTruthy();
      expect(columnOf(s).stages).toContain(s);
    }
    expect(BOARD_COLUMNS.flatMap((c) => c.stages)).toHaveLength(STAGES.length);
  });

  it("marcos acompanham a etapa, e voltar atrás desfaz os marcos", () => {
    const none = { sentAt: null, respondedAt: null, interviewedAt: null };
    const now = new Date("2026-12-22T12:00:00Z");
    const later = new Date("2026-12-25T12:00:00Z");
    const sent = milestonesAfter(none, "SENT", now, false);
    expect(sent).toEqual({ sentAt: now, respondedAt: null, interviewedAt: null });
    const interview = milestonesAfter(sent, "INTERVIEW", later, false);
    expect(interview).toEqual({ sentAt: now, respondedAt: later, interviewedAt: later });
    expect(milestonesAfter(interview, "REJECTED", later, false)).toEqual(interview);
    expect(milestonesAfter(interview, "SENT", later, false)).toEqual({ sentAt: now, respondedAt: null, interviewedAt: null });
    expect(milestonesAfter(sent, "RESUME_READY", later, false)).toEqual(none);
    // Com registro de envio, a data de envio não se perde ao corrigir a etapa.
    expect(milestonesAfter(sent, "RESUME_READY", later, true).sentAt).toEqual(now);
    expect(milestonesAfter(sent, "CLOSED", later, true)).toEqual(sent);
  });
});
