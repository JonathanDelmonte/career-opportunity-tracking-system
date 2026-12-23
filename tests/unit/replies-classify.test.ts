import { describe, expect, it } from "vitest";
import type { ReplyKind } from "@/modules/replies/catalog";
import { REPLY_KINDS, suggestedStage } from "@/modules/replies/catalog";
import { callLink, classifyReply, interviewTime } from "@/modules/replies/classify";
import { cleanText, decodeWords, parseAddress, parsePasted, senderVerified, withoutQuote } from "@/modules/replies/message";

type Case = [kind: ReplyKind, subject: string, text: string];

/** Mensagens fictícias, no jeito em que as empresas e os sistemas de recrutamento escrevem. */
const PORTUGUESE: Case[] = [
  ["received", "Recebemos sua candidatura!", "Olá, Ana!\n\nObrigado por se candidatar à vaga de Analista de Dados na Acme. Nosso time vai analisar o seu perfil e, se ele for compatível com a vaga, entraremos em contato para agendar uma entrevista."],
  ["received", "Candidatura enviada com sucesso", "Sua candidatura para a vaga Pessoa Desenvolvedora foi enviada. Acompanhe o andamento pelo portal."],
  ["received", "Acme | Confirmação de inscrição", "Oi, Ana. Confirmamos a sua inscrição no processo seletivo.\n\nCaso seja selecionada, você receberá um convite para a próxima etapa."],
  ["received", "Obrigado pelo seu interesse na Acme", "Agradecemos o seu interesse em fazer parte do nosso time. Se o seu perfil não for selecionado, manteremos o currículo no nosso banco de talentos."],
  ["in_review", "Atualização do seu processo", "Olá! Passando para dizer que a sua candidatura está em análise pelo time de tecnologia. Em breve teremos novidades."],
  ["in_review", "Você avançou no processo seletivo!", "Parabéns, Ana! Você avançou para a próxima etapa do processo. Em breve o time de Pessoas trará mais detalhes."],
  ["in_review", "Boas notícias", "Você foi aprovada para a próxima fase do nosso processo seletivo."],
  ["test", "Próximo passo: teste técnico", "Parabéns! Você passou para a próxima etapa. Agora você precisa realizar o teste de lógica pela plataforma até sexta-feira."],
  ["test", "Desafio técnico - Acme", "Oi, Ana! Segue o link do desafio técnico. Você tem 5 dias para concluir."],
  ["test", "Avaliação pendente", "Para seguir no processo, você precisa responder o questionário de perfil comportamental."],
  ["info_request", "Informações adicionais", "Olá, Ana. Para dar sequência, poderia nos informar a sua pretensão salarial e a disponibilidade para início?"],
  ["info_request", "Sua candidatura está incompleta", "Conclua o seu cadastro para participar do processo seletivo da Acme."],
  ["interview", "Convite para entrevista", "Oi, Ana! Gostamos do seu perfil e queremos te convidar para uma entrevista com a liderança do time."],
  ["interview", "Vaga de Analista de Dados", "Olá! Tudo bem? Podemos agendar um bate-papo de 30 minutos nesta semana? Qual a sua disponibilidade?"],
  ["interview", "Entrevista confirmada", "Sua entrevista foi confirmada para 15/01/2027 às 14h, por videochamada."],
  ["interview", "Processo seletivo Acme", "Olá, Ana. Recebemos a sua candidatura e gostaríamos de conversar com você. Escolha um horário pelo link."],
  ["offer", "Proposta de trabalho - Acme", "Ana, é com grande alegria que enviamos a sua carta-proposta. Leia com calma e nos responda até sexta."],
  ["offer", "Você foi aprovada!", "Parabéns! Você foi aprovada no nosso processo seletivo. Para a contratação, envie os documentos admissionais."],
  ["rejection", "Atualização sobre a sua candidatura", "Olá, Ana. Agradecemos a sua participação no processo seletivo. Neste momento, decidimos seguir com outros candidatos."],
  ["rejection", "Retorno do processo seletivo", "Infelizmente, não seguiremos com a sua candidatura para esta vaga. Desejamos sucesso!"],
  ["rejection", "Processo encerrado", "Informamos que a vaga de Analista de Dados foi preenchida. Obrigado pelo interesse."],
  ["rejection", "Feedback", "Você não foi selecionada para a próxima etapa, mas o seu currículo continua no nosso banco de talentos."],
  ["rejection", "Sobre a sua entrevista", "Ana, agradecemos pela entrevista da semana passada. Optamos por outra pessoa que tem mais experiência com a ferramenta."],
  ["other", "Olá", "Oi, Ana! Meu nome é Bruno e cuido das vagas de dados da Acme. Fico à disposição."],
];

const ENGLISH: Case[] = [
  ["received", "Thank you for applying to Acme", "Hi Ana,\n\nThank you for your interest in Acme! We've received your application for Data Analyst and will review it. If your background is a match, a recruiter will reach out to schedule an interview."],
  ["received", "Application received", "Your application was successfully submitted. We will contact you if there is a fit."],
  ["received", "Thanks for applying!", "We wanted to let you know we received your application. If you are not selected for this position, keep an eye on our jobs page."],
  ["in_review", "Your application at Acme", "Your application is currently under review by the hiring team."],
  ["in_review", "Good news from Acme", "We'd like to move you forward to the next stage of our process. More details soon."],
  ["test", "Next step: coding challenge", "Congratulations! Please complete the online assessment within 7 days."],
  ["test", "Acme assessment", "We invite you to take a short skills test as part of our process."],
  ["info_request", "Quick question about your application", "Could you please send us your salary expectations and notice period?"],
  ["interview", "Interview with Acme", "Hi Ana, we would love to schedule a call with you to talk about the role. What is your availability next week?"],
  ["interview", "Next steps", "We were impressed by your background and would like to invite you to a 30-minute phone screen."],
  ["interview", "Your upcoming interview", "Your interview is confirmed for January 12, 2027 at 10:00 AM EST."],
  ["offer", "Your offer from Acme", "Hi Ana, we are thrilled to extend you an offer to join Acme as a Data Analyst!"],
  ["rejection", "Update on your application", "Thank you for taking the time to apply. After careful consideration, we have decided not to move forward with your application at this time."],
  ["rejection", "Your application to Acme", "Unfortunately, we won't be moving forward with your candidacy."],
  ["rejection", "Acme - Data Analyst", "We've decided to pursue other candidates whose experience more closely matches our needs."],
  ["rejection", "Regarding your application", "The position has been filled. We encourage you to apply again."],
  ["rejection", "Application status", "You were not selected for this role, but we will keep your resume on file."],
  ["rejection", "Data Analyst", "We regret to inform you that your application was unsuccessful."],
  ["other", "Welcome to our talent community", "Here is what our engineers have been building this month."],
];

const OTHER_LANGUAGES: Case[] = [
  ["received", "Hemos recibido tu candidatura", "Gracias por tu interés en Acme. Revisaremos tu perfil y, si encaja con la vacante, nos pondremos en contacto contigo."],
  ["interview", "Entrevista Acme", "Hola Ana, nos gustaría invitarte a una entrevista por videollamada. ¿Qué disponibilidad tienes?"],
  ["rejection", "Tu candidatura", "Lamentamos informarte de que no has sido seleccionada para este puesto."],
  ["rejection", "Proceso de selección", "En esta ocasión hemos decidido continuar con otros candidatos."],
  ["received", "Votre candidature", "Bonjour, nous avons bien reçu votre candidature et nous vous remercions de votre intérêt. Si votre profil est retenu, nous vous recontacterons."],
  ["rejection", "Votre candidature chez Acme", "Nous sommes au regret de vous informer que nous n'avons pas retenu votre candidature."],
  ["interview", "Entretien", "Nous souhaitons vous inviter à un entretien en visioconférence."],
  ["received", "Eingangsbestätigung", "Vielen Dank für Ihre Bewerbung. Sollte Ihr Profil passen, melden wir uns bei Ihnen."],
  ["rejection", "Ihre Bewerbung", "Leider müssen wir Ihnen mitteilen, dass wir uns für einen anderen Bewerber entschieden haben."],
  ["interview", "Einladung zum Vorstellungsgespräch", "Wir möchten Sie gerne zu einem Gespräch einladen."],
  ["received", "Abbiamo ricevuto la tua candidatura", "Grazie per il tuo interesse. Se il tuo profilo sarà ritenuto idoneo, ti contatteremo."],
  ["rejection", "La tua candidatura", "Ti informiamo che abbiamo deciso di proseguire con altri candidati."],
  ["interview", "Colloquio conoscitivo", "Vorremmo invitarti a un colloquio con il nostro team."],
];

describe("tipo da resposta", () => {
  for (const [name, cases] of [["português", PORTUGUESE], ["inglês", ENGLISH], ["outros idiomas", OTHER_LANGUAGES]] as const) {
    it.each(cases)(`${name}: %s — %s`, (kind, subject, text) => {
      expect(classifyReply(subject, text)).toBe(kind);
    });
  }

  it("o e-mail citado embaixo não conta: vale o que a empresa escreveu", () => {
    const text = "Oi, Ana! Podemos agendar uma conversa amanhã?\n\nEm seg., 4 de jan. de 2027 às 09:12, Ana Exemplo <ana@example.com> escreveu:\n> Infelizmente não seguiremos com a sua candidatura foi o que me disseram antes.";
    expect(classifyReply("Re: Candidatura: Analista de Dados", text)).toBe("interview");
    expect(withoutQuote(text)).toBe("Oi, Ana! Podemos agendar uma conversa amanhã?");
  });

  it("um texto encaminhado inteiro continua valendo", () => {
    const text = "---------- Forwarded message ---------\nFrom: Acme <rh@acme.example>\nSubject: Entrevista\n\nGostaríamos de agendar uma entrevista com você.";
    expect(classifyReply("Fwd: Acme", text)).toBe("interview");
  });

  it("linhas quebradas no meio da frase não atrapalham", () => {
    expect(classifyReply("Acme", "Informamos que, neste momento, não\nseguiremos com a sua\ncandidatura.")).toBe("rejection");
  });
});

describe("etapa sugerida", () => {
  it("só avança, e uma encerrada só reabre com convite ou proposta", () => {
    expect(suggestedStage("received", "SENT")).toBe("CONFIRMED");
    expect(suggestedStage("received", "RESUME_READY")).toBe("CONFIRMED");
    expect(suggestedStage("received", "UNDER_REVIEW")).toBeNull();
    expect(suggestedStage("interview", "INTERVIEW")).toBeNull();
    expect(suggestedStage("rejection", "INTERVIEW")).toBe("REJECTED");
    expect(suggestedStage("offer", "INTERVIEW")).toBe("APPROVED");
    expect(suggestedStage("in_review", "REJECTED")).toBeNull();
    expect(suggestedStage("rejection", "CLOSED")).toBeNull();
    expect(suggestedStage("interview", "CLOSED")).toBe("INTERVIEW");
    expect(suggestedStage("other", "SENT")).toBeNull();
    expect(REPLY_KINDS).toHaveLength(8);
  });
});

describe("data da entrevista", () => {
  const received = new Date("2027-01-05T12:00:00Z");
  const at = (subject: string, text: string, zone = "America/Sao_Paulo") => interviewTime(subject, text, received, zone)?.toISOString() ?? null;

  it.each([
    ["Sua entrevista será no dia 15/01/2027, às 14h30, por vídeo.", "2027-01-15T17:30:00.000Z"],
    ["Sua entrevista foi marcada para 15/01 às 14h (horário de Brasília).", "2027-01-15T17:00:00.000Z"],
    ["Entrevista na quinta-feira, 14 de janeiro, das 14 às 15h.", "2027-01-14T17:00:00.000Z"],
    ["Data: 14/01/2027\nHorário: 09:00", "2027-01-14T12:00:00.000Z"],
    ["Às 16h do dia 20/01, no nosso escritório.", "2027-01-20T19:00:00.000Z"],
    ["We confirmed your interview for January 12, 2027 at 10:00 AM EST with the team.", "2027-01-12T15:00:00.000Z"],
    ["Your interview is on Jan 12, 2027, 2-3pm (GMT-3), with you and the team.", "2027-01-12T17:00:00.000Z"],
    ["Your interview with the team: Jan 12, 2027, 11-1pm UTC for you.", "2027-01-12T11:00:00.000Z"],
    ["Ihr Gespräch findet am 14. Januar 2027 um 15 Uhr (MEZ) statt.", "2027-01-14T14:00:00.000Z"],
  ])("%s", (text, expected) => {
    expect(at("Entrevista", text)).toBe(expected);
  });

  it("o fuso do perfil vale quando o texto não diz qual é", () => {
    expect(at("Entrevista", "Entrevista em 15/01/2027 às 14h.", "Europe/Lisbon")).toBe("2027-01-15T14:00:00.000Z");
  });

  it.each([
    ["duas opções", "Podemos falar em 14/01 às 10h ou em 15/01 às 16h?"],
    ["um período", "Temos horários de 11 a 15 de janeiro, das 9h às 18h."],
    ["só o prazo da resposta", "Escolha um horário até 08/01 às 18h."],
    ["data que já passou", "Recebemos o seu contato em 04/01/2027 às 10h."],
    ["data sem horário", "A entrevista será em 15/01/2027."],
    ["data ambígua em inglês", "Your interview with the team is on 02/03/2027 at 10am for you."],
    ["longe demais", "Entrevista em 15/12/2027 às 14h."],
  ])("não sugere nada com %s", (_, text) => {
    expect(at("Entrevista", text)).toBeNull();
  });

  it("vira o ano quando a data sem ano já passou", () => {
    expect(interviewTime("Entrevista", "Entrevista dia 08/01 às 10h.", new Date("2026-12-28T12:00:00Z"), "America/Sao_Paulo")?.toISOString()).toBe("2027-01-08T13:00:00.000Z");
  });

  it("acha o link da chamada, e só de serviços conhecidos", () => {
    expect(callLink("Entre por https://meet.google.com/abc-defg-hij.")).toBe("https://meet.google.com/abc-defg-hij");
    expect(callLink("Entre por https://chamada.example/abc")).toBeNull();
  });
});

describe("leitura da mensagem", () => {
  it("lê o remetente em todos os formatos", () => {
    expect(parseAddress("Acme Talentos <No-Reply@Mail.Acme.com.br>")).toEqual({ name: "Acme Talentos", address: "no-reply@mail.acme.com.br", domain: "mail.acme.com.br" });
    expect(parseAddress('"Silva, Ana (Acme)" <ana.silva@acme.example>')).toMatchObject({ name: "Silva, Ana (Acme)", address: "ana.silva@acme.example" });
    expect(parseAddress("rh@acme.example")).toEqual({ name: "", address: "rh@acme.example", domain: "acme.example" });
    expect(parseAddress("=?UTF-8?Q?Sele=C3=A7=C3=A3o_Acme?= <rh@acme.example>")?.name).toBe("Seleção Acme");
    expect(parseAddress("Acme")).toBeNull();
    expect(parseAddress(null)).toBeNull();
  });

  it("decodifica assuntos com acento, inteiros ou em pedaços", () => {
    expect(decodeWords("=?utf-8?B?U2VsZcOnw6Nv?=")).toBe("Seleção");
    expect(decodeWords("=?ISO-8859-1?Q?Sele=E7=E3o?= =?ISO-8859-1?Q?_Acme?=")).toBe("Seleção Acme");
    expect(decodeWords("Seleção normal")).toBe("Seleção normal");
  });

  it("limpa entidades, espaços e imagens do texto", () => {
    expect(cleanText("Ol&aacute;,&nbsp;&nbsp;Ana!\r\n\r\n\r\n\r\n[image: logo] Tudo   bem?")).toBe("Olá, Ana!\n\nTudo bem?");
  });

  it("sabe se o serviço de e-mail confirmou o remetente", () => {
    const pass = "mx.google.com; dkim=pass header.i=@acme.example header.s=s1; spf=pass smtp.mailfrom=bounce@mail.acme.example; dmarc=pass (p=REJECT) header.from=acme.example";
    expect(senderVerified(pass, "acme.example")).toBe(true);
    expect(senderVerified("mx.google.com; spf=fail smtp.mailfrom=x@outro.example; dmarc=fail header.from=acme.example", "acme.example")).toBe(false);
    // Sem DMARC, vale a assinatura do próprio domínio; a de outro domínio não prova nada.
    expect(senderVerified("mx.google.com; dkim=pass header.i=@acme.example; spf=neutral", "mail.acme.example")).toBe(true);
    expect(senderVerified("mx.google.com; dkim=pass header.i=@outro.example; spf=pass smtp.mailfrom=outro.example", "acme.example")).toBeNull();
    expect(senderVerified("spf=pass (sender IP is 192.0.2.1) smtp.mailfrom=acme.example; dkim=none; dmarc=none action=none header.from=acme.example;compauth=pass reason=100", "acme.example")).toBe(true);
    expect(senderVerified(null, "acme.example")).toBeNull();
  });

  it("separa as linhas de cabeçalho de um e-mail colado", () => {
    const pasted = parsePasted("De: Acme Talentos <rh@acme.example>\nEnviado em: terça-feira, 5 de janeiro de 2027 10:12\nPara: ana@example.com\nAssunto: Convite para entrevista\n\nOi, Ana! Podemos conversar?");
    expect(pasted).toEqual({ from: "Acme Talentos <rh@acme.example>", subject: "Convite para entrevista", text: "Oi, Ana! Podemos conversar?" });
    expect(parsePasted("Oi, Ana! Podemos conversar?")).toEqual({ from: "", subject: "", text: "Oi, Ana! Podemos conversar?" });
    // Uma frase com dois-pontos não é cabeçalho.
    expect(parsePasted("Data: 14/01\nHorário: 9h\nOi, Ana!").text).toContain("Horário: 9h");
  });
});
