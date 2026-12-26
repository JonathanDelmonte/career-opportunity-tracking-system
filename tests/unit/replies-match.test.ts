import { describe, expect, it } from "vitest";
import { domainNames, recognizeReply, titleForms, worthOpening, type ApplicationClues } from "@/modules/replies/match";
import type { IncomingMessage } from "@/modules/replies/message";
import { companyDomain, isAlertSender, rootDomain, siteOf } from "@/modules/replies/senders";

const DAY = 86_400_000;
const received = new Date("2027-01-10T12:00:00Z");

const app = (id: string, patch: Partial<ApplicationClues> = {}): ApplicationClues => ({
  id,
  stage: "SENT",
  title: "Analista de Dados",
  company: "Acme Tecnologia",
  jobUrl: "https://boards.greenhouse.io/acme/jobs/4567890",
  applyUrl: null,
  platform: "greenhouse",
  since: new Date(received.getTime() - 5 * DAY),
  emailTo: null,
  emailSubject: null,
  ...patch,
});
const mail = (patch: Partial<IncomingMessage>): IncomingMessage => ({ id: "m1", from: "Acme Tecnologia <no-reply@us.greenhouse-mail.io>", subject: "Obrigado por se candidatar", receivedAt: received, text: "Recebemos a sua candidatura.", ...patch });
const PASS = (domain: string) => `mx.google.com; dkim=pass header.i=@${domain}; dmarc=pass header.from=${domain}`;

describe("de quem é o domínio", () => {
  it("separa o domínio principal, também com dois finais", () => {
    expect(rootDomain("mail.rh.acme.com.br")).toBe("acme.com.br");
    expect(rootDomain("mail.acme.io")).toBe("acme.io");
    expect(rootDomain("acme.co.uk")).toBe("acme.co.uk");
    expect(rootDomain("vagas.acme.dev.br")).toBe("acme.dev.br");
  });

  it("reconhece sistemas de recrutamento, sites de vagas e endereços comuns", () => {
    expect(siteOf("us.greenhouse-mail.io")).toEqual({ kind: "system", platform: "greenhouse" });
    expect(siteOf("mail.gupy.com.br")).toEqual({ kind: "system", platform: "gupy" });
    expect(siteOf("inhire.app")).toEqual({ kind: "system", platform: null });
    expect(siteOf("linkedin.com")).toEqual({ kind: "board", platform: "linkedin" });
    expect(siteOf("gmail.com").kind).toBe("personal");
    expect(siteOf("acme.example").kind).toBe("own");
  });

  it("só considera da empresa o domínio que não é de um serviço usado por várias", () => {
    expect(companyDomain("careers.acme.com")).toBe("acme.com");
    for (const host of ["boards.greenhouse.io", "acme.gupy.io", "remotive.com", "www.adzuna.com.br", "github.com", "carreiras.iel.org.br", "careers.un.org", "gmail.com", "docs.google.com", null, "localhost"]) expect(companyDomain(host)).toBeNull();
  });

  it("compara o domínio com o nome da empresa", () => {
    for (const domain of ["acme.com.br", "mail.acme.io", "acmetecnologia.com", "acmecareers.com", "acme-jobs.com", "grupoacme.com.br"]) expect(domainNames(domain, "Acme Tecnologia Ltda.")).toBe(true);
    for (const domain of ["acmebolos.com", "outra.com", "macme.com"]) expect(domainNames(domain, "Acme Tecnologia Ltda.")).toBe(false);
    expect(domainNames("stone.com.br", "Stone")).toBe(true);
    expect(domainNames("com.br", null)).toBe(false);
  });

  it("alertas e propaganda não são resposta", () => {
    for (const a of ["jobalerts-noreply@linkedin.com", "alerta@vagas.com.br", "newsletter@acme.example", "marketing@acme.example"]) expect(isAlertSender(a)).toBe(true);
    for (const a of ["jobs-noreply@linkedin.com", "talentos@acme.example", "no-reply@greenhouse.io"]) expect(isAlertSender(a)).toBe(false);
  });

  it("cargo inteiro e sem o complemento", () => {
    expect(titleForms("Analista de Dados Júnior – Time de Produto (São Paulo)")).toEqual(["analista de dados junior time de produto sao paulo", "analista de dados junior"]);
    expect(titleForms("Software Engineer (m/w/d)")).toEqual(["software engineer"]);
  });
});

describe("ligação com a candidatura", () => {
  it("sistema de recrutamento em nome da empresa", () => {
    const found = recognizeReply(mail({}), [app("a"), app("b", { company: "Contoso", title: "Analista de Dados" })]);
    expect(found).toMatchObject({ kind: "received", warnings: [], matches: [{ applicationId: "a" }] });
    expect(found!.matches[0]!.evidence).toEqual(["platform", "company_sender"]);
  });

  it("o domínio da empresa e o nome dela no domínio", () => {
    const direct = app("a", { jobUrl: "https://careers.acme.com/vagas/12", platform: null });
    expect(recognizeReply(mail({ from: "Pessoas <pessoas@acme.com>", subject: "Convite para entrevista", text: "Podemos agendar uma entrevista?" }), [direct])).toMatchObject({ kind: "interview", matches: [{ evidence: ["domain"] }] });
    expect(recognizeReply(mail({ from: "Pessoas <pessoas@acme.com.br>", subject: "Entrevista", text: "Podemos agendar uma entrevista?" }), [app("a")])).toMatchObject({ kind: "interview", matches: [{ evidence: ["name_domain"] }] });
  });

  it("resposta ao e-mail de candidatura, até de outro endereço", () => {
    const byEmail = app("a", { platform: null, jobUrl: "https://remotive.com/remote-jobs/data/1", emailTo: "vagas@acme.example", emailSubject: "Candidatura: Analista de Dados (Ana Exemplo)" });
    const reply = recognizeReply(mail({ from: "Bruno <bruno.acme@gmail.com>", subject: "RES: Candidatura: Analista de Dados (Ana Exemplo)", text: "Oi, Ana. Obrigado pelo contato, já te retorno." }), [byEmail]);
    expect(reply?.matches[0]?.evidence).toContain("conversation");
    const direct = recognizeReply(mail({ from: "vagas@acme.example", subject: "Olá", text: "Fico à disposição." }), [byEmail]);
    expect(direct).toMatchObject({ kind: "other", matches: [{ evidence: ["address"] }] });
  });

  it("o link da vaga liga sozinho, mesmo com outro nome de empresa", () => {
    const found = recognizeReply(mail({ from: "Talentos <rh@holding.example>", subject: "Próximo passo", text: "Sobre https://boards.greenhouse.io/acme/jobs/4567890?utm_source=x: convidamos você para uma entrevista." }), [app("a", { company: "Outro Nome" })]);
    expect(found).toMatchObject({ kind: "interview", matches: [{ evidence: ["job_link"] }] });
  });

  it("consultoria com endereço próprio: precisa citar a empresa e a vaga", () => {
    const both = mail({ from: "Carla <carla@consultoria.example>", subject: "Analista de Dados", text: "Sou recrutadora da vaga na Acme Tecnologia. Podemos agendar uma conversa?" });
    expect(recognizeReply(both, [app("a")])).toMatchObject({ kind: "interview", matches: [{ evidence: ["title_subject", "company_text"] }] });
    expect(recognizeReply({ ...both, text: "Sou recrutadora. Podemos agendar uma conversa sobre a vaga?" }, [app("a")])).toBeNull();
  });

  it("site de vagas: a confirmação vale, o resto não", () => {
    const linkedin = app("a", { platform: "linkedin", jobUrl: "https://www.linkedin.com/jobs/view/3812345678/" });
    expect(recognizeReply(mail({ from: "LinkedIn <jobs-noreply@linkedin.com>", subject: "Sua candidatura foi enviada à Acme Tecnologia", text: "Analista de Dados" }), [linkedin])).toMatchObject({ kind: "received", matches: [{ evidence: ["platform", "title_text", "company_subject"] }] });
    expect(recognizeReply(mail({ from: "LinkedIn <jobs-noreply@linkedin.com>", subject: "Acme Tecnologia: Analista de Dados e outras vagas", text: "Veja as vagas novas de Analista de Dados na Acme Tecnologia." }), [linkedin])).toBeNull();
  });

  it("um sistema precisa citar a empresa: o mesmo cargo em outra não conta", () => {
    expect(recognizeReply(mail({ from: "Contoso <no-reply@us.greenhouse-mail.io>", subject: "Analista de Dados", text: "Recebemos a sua candidatura para Analista de Dados na Contoso." }), [app("a")])).toBeNull();
    // Sem empresa na candidatura, o cargo é o que há.
    expect(recognizeReply(mail({ from: "Contoso <no-reply@us.greenhouse-mail.io>", subject: "Analista de Dados", text: "Recebemos a sua candidatura para Analista de Dados na Contoso." }), [app("a", { company: null })])).toMatchObject({ matches: [{ evidence: ["platform", "title_subject"] }] });
  });

  it("nome de empresa que é palavra comum não prova nada sozinho", () => {
    const next = app("a", { company: "Next" });
    expect(recognizeReply(mail({ from: "Contoso <no-reply@us.greenhouse-mail.io>", subject: "Next steps", text: "Thank you for applying. What happens next?" }), [next])).toBeNull();
    expect(recognizeReply(mail({ from: "Next <no-reply@us.greenhouse-mail.io>", subject: "Thank you for applying" }), [next])).toMatchObject({ matches: [{ applicationId: "a" }] });
  });

  it("cliente da empresa: boleto e propaganda do mesmo domínio ficam de fora", () => {
    const bank = app("a", { company: "Stone", jobUrl: "https://stone.com.br/carreiras/9", platform: null });
    for (const [subject, text] of [
      ["Sua fatura chegou", "O valor é de R$ 120,00. Obrigado pelo interesse em nossos produtos."],
      ["Vagas limitadas para o nosso evento", "Garanta a sua. Confirmamos a sua inscrição na newsletter."],
      ["Novidade para você", "Complete seu cadastro e ganhe pontos."],
    ])
      expect(recognizeReply(mail({ from: "Stone <contato@stone.com.br>", subject, text }), [bank]), subject).toBeNull();
    expect(recognizeReply(mail({ from: "Stone <contato@stone.com.br>", subject: "Sua candidatura", text: "Agradecemos o interesse, mas decidimos seguir com outros candidatos." }), [bank])).toMatchObject({ kind: "rejection" });
  });

  it("amigo que comenta a vaga não vira resposta", () => {
    expect(recognizeReply(mail({ from: "Bruno <bruno@gmail.com>", subject: "Olha isso", text: "Vi uma vaga de Analista de Dados na Acme Tecnologia, combina com você!" }), [app("a")])).toBeNull();
  });

  it("mensagem de antes da candidatura não é sobre ela", () => {
    expect(recognizeReply(mail({ receivedAt: new Date(received.getTime() - 12 * DAY) }), [app("a")])).toBeNull();
    // Quem registra dois dias depois ainda recebe a confirmação.
    expect(recognizeReply(mail({ receivedAt: new Date(received.getTime() - 7 * DAY) }), [app("a")])).not.toBeNull();
  });

  it("duas vagas na mesma empresa: o cargo decide; sem ele, a pessoa escolhe", () => {
    const two = [app("a"), app("b", { title: "Engenheira de Software", jobUrl: "https://boards.greenhouse.io/acme/jobs/999" })];
    expect(recognizeReply(mail({}), two)?.matches.map((m) => m.applicationId)).toEqual(["a", "b"]);
    expect(recognizeReply(mail({ subject: "Sua candidatura para Engenheira de Software" }), two)?.matches.map((m) => m.applicationId)).toEqual(["b"]);
  });

  it("entre a enviada e a que está em preparação, vale a enviada", () => {
    const two = [app("a", { stage: "SELECTED", title: "Engenheira de Software" }), app("b")];
    expect(recognizeReply(mail({}), two)?.matches.map((m) => m.applicationId)).toEqual(["b"]);
    expect(recognizeReply(mail({}), [two[0]!])?.matches.map((m) => m.applicationId)).toEqual(["a"]);
  });
});

describe("motivos para desconfiar", () => {
  const direct = app("a", { jobUrl: "https://careers.acme.com/vagas/12", platform: null });

  it("remetente que o serviço não confirmou perde os indícios de domínio", () => {
    const fake = mail({ from: "Acme Tecnologia <rh@acme.com>", subject: "Proposta de trabalho para Analista de Dados", text: "Envie os documentos admissionais.", authentication: "mx.google.com; spf=fail; dmarc=fail header.from=acme.com" });
    const found = recognizeReply(fake, [direct])!;
    expect(found.warnings).toEqual(["unverified"]);
    expect(found.matches[0]!.evidence).not.toContain("domain");
    expect(recognizeReply({ ...fake, authentication: PASS("acme.com") }, [direct])).toMatchObject({ warnings: [], matches: [{ evidence: expect.arrayContaining(["domain"]) }] });
  });

  it("spam e endereço comum são avisados", () => {
    expect(recognizeReply(mail({ spam: true }), [app("a")])?.warnings).toEqual(["spam"]);
    const gmail = mail({ from: "Acme Tecnologia RH <acme.rh@gmail.com>", subject: "Entrevista para Analista de Dados", text: "Podemos agendar?" });
    expect(recognizeReply(gmail, [direct])?.warnings).toEqual(["personal"]);
    // A pessoa se candidatou por esse endereço: não há o que estranhar.
    expect(recognizeReply(gmail, [app("a", { emailTo: "acme.rh@gmail.com" })])?.warnings).toEqual([]);
  });
});

describe("o que vale abrir no Outlook", () => {
  const own = app("a", { jobUrl: "https://careers.acme.com/vagas/12", platform: null, emailTo: "selecao@acme.com", emailSubject: "Candidatura: Analista de Dados" });
  const opens = (from: string, subject: string, replyTo?: string) => worthOpening({ from, subject, replyTo }, [own]);

  it("abre o que vem da empresa, de um sistema de recrutamento ou fala de um processo seletivo", () => {
    expect(opens("Maria <maria@acme.com>", "Olá")).toBe(true);
    expect(opens("Acme <no-reply@us.greenhouse-mail.io>", "Update")).toBe(true);
    expect(opens("RH <contato@outra.example>", "Convite para entrevista")).toBe(true);
    expect(opens("RH <contato@outra.example>", "Retorno: Analista de Dados")).toBe(true);
    expect(opens("RH <contato@outra.example>", "Re: Candidatura: Analista de Dados")).toBe(true);
  });

  it("não abre o resto da caixa", () => {
    expect(opens("Bruno <bruno@gmail.com>", "Almoço")).toBe(false);
    expect(opens("Loja <ofertas@loja.example>", "Só hoje: 30% de desconto")).toBe(false);
    expect(opens("Banco <aviso@banco.example>", "Sua fatura fechou")).toBe(false);
    expect(opens("LinkedIn <jobalerts-noreply@linkedin.com>", "Analista de Dados e mais 20 vagas")).toBe(false);
    expect(opens("", "Convite para entrevista")).toBe(false);
  });
});
