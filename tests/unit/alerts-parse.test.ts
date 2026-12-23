import { describe, expect, it } from "vitest";
import { extractAlertJobs, matchJobUrl } from "@/modules/alerts/parse";
import { alertScript, TOKEN_PLACEHOLDER } from "@/modules/alerts/script";

// E-mails sintéticos no formato dos alertas reais (empresas e vagas fictícias).

describe("matchJobUrl", () => {
  it.each([
    ["https://apply.workable.com/empresa/j/c2bf69f889/apply/?utm_source=x", { site: "workable", id: "C2BF69F889", url: "https://apply.workable.com/j/C2BF69F889" }],
    ["https://empresa.recruitee.com/o/analista-de-dados/c/new", { site: "recruitee", id: "empresa:analista-de-dados", url: "https://empresa.recruitee.com/o/analista-de-dados" }],
    ["https://empresa.jobs.personio.com/job/2919688?language=en#apply", { site: "personio", id: "empresa:2919688", url: "https://empresa.jobs.personio.com/job/2919688" }],
  ])("sistemas de vagas das empresas: %s", (raw, expected) => {
    expect(matchJobUrl(raw)).toEqual(expected);
  });

  it("páginas gerais desses sistemas não são vagas", () => {
    for (const raw of ["https://apply.workable.com/empresa/", "https://empresa.recruitee.com/", "https://empresa.jobs.personio.de/?language=en", "https://www.workable.com/j/preco"]) expect(matchJobUrl(raw)).toBeNull();
  });

  it("reconhece vagas do LinkedIn e limpa o rastreamento", () => {
    expect(matchJobUrl("https://www.linkedin.com/comm/jobs/view/3912345678/?trackingId=abc%3D%3D&refId=xyz&midToken=AQ")).toEqual({
      site: "linkedin",
      id: "3912345678",
      url: "https://www.linkedin.com/jobs/view/3912345678/",
    });
    expect(matchJobUrl("https://br.linkedin.com/jobs/view/desenvolvedor-python-at-empresa-exemplo-4012345678")?.id).toBe("4012345678");
    expect(matchJobUrl("https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4011112222")?.id).toBe("4011112222");
    // Busca, perfil e configurações não são vagas.
    expect(matchJobUrl("https://www.linkedin.com/jobs/search/?keywords=python")).toBeNull();
    expect(matchJobUrl("https://www.linkedin.com/comm/in/alguem")).toBeNull();
  });

  it("reconhece Indeed pelo jk, inclusive em links de clique", () => {
    expect(matchJobUrl("https://br.indeed.com/rc/clk/dl?jk=0a1b2c3d4e5f6789&from=ja&qd=x")).toEqual({
      site: "indeed",
      id: "0a1b2c3d4e5f6789",
      url: "https://br.indeed.com/viewjob?jk=0a1b2c3d4e5f6789",
    });
    expect(matchJobUrl("https://cts.indeed.com/v3/abc?jk=0A1B2C3D4E5F6789")?.url).toBe("https://br.indeed.com/viewjob?jk=0a1b2c3d4e5f6789");
    expect(matchJobUrl("https://br.indeed.com/pagead/clk?mo=r&ad=-6NYlbfkN0")).toBeNull();
  });

  it("reconhece Gupy nos dois formatos de endereço", () => {
    expect(matchJobUrl("https://empresaexemplo.gupy.io/jobs/7654321?jobBoardSource=gupy_public_page")).toEqual({
      site: "gupy",
      id: "7654321",
      url: "https://empresaexemplo.gupy.io/jobs/7654321",
    });
    const encoded = Buffer.from(JSON.stringify({ jobId: 7654322, source: "gupy_portal" })).toString("base64");
    expect(matchJobUrl(`https://empresaexemplo.gupy.io/job/${encodeURIComponent(encoded)}?jobBoardSource=gupy_portal`)?.id).toBe("7654322");
    expect(matchJobUrl("https://login.gupy.io/candidates/jobs/123456")).toBeNull();
  });

  it("reconhece os sites brasileiros e os quadros oficiais", () => {
    expect(matchJobUrl("https://www.catho.com.br/vagas/desenvolvedor-python/31234567/?origem=alerta")?.url).toBe(
      "https://www.catho.com.br/vagas/desenvolvedor-python/31234567/",
    );
    expect(matchJobUrl("https://www.infojobs.com.br/vaga-de-analista-de-dados-em-sao-paulo__9876543.aspx?utm_source=alerta")?.id).toBe("9876543");
    expect(matchJobUrl("https://www.vagas.com.br/vagas/v2345678/estagio-em-ti?utm_campaign=alerta")?.url).toBe("https://www.vagas.com.br/vagas/v2345678/estagio-em-ti");
    expect(matchJobUrl("https://www.glassdoor.com.br/partner/jobListing.htm?pos=101&jobListingId=1009123456789")?.id).toBe("1009123456789");
    expect(matchJobUrl("https://boards.greenhouse.io/exemplo/jobs/4567890")?.url).toBe("https://job-boards.greenhouse.io/exemplo/jobs/4567890");
    expect(matchJobUrl("https://jobs.lever.co/exemplo/0f3c2a1b-1234-4abc-9def-0123456789ab?lever-source=alerta")?.site).toBe("lever");
    expect(matchJobUrl("https://exemplo.wd5.myworkdayjobs.com/pt-BR/Externo/job/Sao-Paulo/Engenheiro-de-Software_R12345")?.id).toBe("exemplo:R12345");
  });

  it("desembrulha links de rastreamento que trazem o destino num parâmetro, sem seguir redirecionamentos", () => {
    const wrapped = `https://click.exemplo-email.com/track?u=${encodeURIComponent("https://www.vagas.com.br/vagas/v2345679/desenvolvedor")}`;
    expect(matchJobUrl(wrapped)?.id).toBe("2345679");
    expect(matchJobUrl("https://u123.ct.sendgrid.net/ls/click?upn=opaco123")).toBeNull();
    expect(matchJobUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("extractAlertJobs", () => {
  it("lê o cartão de cada vaga e ignora botões, logotipos e links de busca", () => {
    const html = `
      <p>Olá! Novas vagas para "desenvolvedor"</p>
      <a href="https://www.linkedin.com/comm/jobs/view/3912345678/?trackingId=a&amp;refId=b"><img alt="Logo da Empresa Exemplo" src="https://media.licdn.com/x.png"></a>
      <a href="https://www.linkedin.com/comm/jobs/view/3912345678/?trackingId=a&amp;refId=c" style="font-weight:600">
        <table><tr><td>Desenvolvedor(a) Python Júnior</td></tr><tr><td>Empresa Exemplo · São Paulo, SP (Híbrido)</td></tr></table>
      </a>
      <a href="https://www.linkedin.com/comm/jobs/view/3912345678/?trackingId=a">Candidatura simplificada</a>
      <a href="https://www.linkedin.com/comm/jobs/view/3998765432/"><span>Estágio em Dados</span><br><span>Outra Empresa Ltda.</span><br><span>Há 2 dias</span></a>
      <a href="https://www.linkedin.com/comm/jobs/search/?keywords=desenvolvedor">Ver todas as vagas</a>
      <a href="https://www.linkedin.com/comm/psettings/email">Cancelar inscrição</a>`;
    const jobs = extractAlertJobs(html, null);
    expect(jobs).toEqual([
      {
        site: "linkedin",
        id: "3912345678",
        url: "https://www.linkedin.com/jobs/view/3912345678/",
        title: "Desenvolvedor(a) Python Júnior",
        detail: "Empresa Exemplo · São Paulo, SP (Híbrido)",
      },
      { site: "linkedin", id: "3998765432", url: "https://www.linkedin.com/jobs/view/3998765432/", title: "Estágio em Dados", detail: "Outra Empresa Ltda." },
    ]);
  });

  it("aceita e-mails só em texto: o título é o que vem antes do endereço na linha", () => {
    const texto = [
      "Vagas recomendadas para você",
      "Analista de Suporte Júnior: https://www.infojobs.com.br/vaga-de-analista-de-suporte__1234567.aspx",
      "https://empresaexemplo.gupy.io/jobs/7654321",
      "Ver mais: https://www.infojobs.com.br/vagas-de-emprego.aspx",
    ].join("\n");
    const jobs = extractAlertJobs(null, texto);
    expect(jobs.map((j) => [j.site, j.id, j.title])).toEqual([
      ["infojobs", "1234567", "Analista de Suporte Júnior"],
      ["gupy", "7654321", null],
    ]);
  });

  it("junta o HTML e o texto do mesmo e-mail sem duplicar vagas", () => {
    const html = `<a href="https://www.vagas.com.br/vagas/v2345678/estagio-em-ti">Estágio em TI</a>`;
    const texto = "Estágio em TI https://www.vagas.com.br/vagas/v2345678/estagio-em-ti?utm_source=x\nOutra https://www.vagas.com.br/vagas/v2345680/suporte";
    const jobs = extractAlertJobs(html, texto);
    expect(jobs.map((j) => j.id)).toEqual(["2345678", "2345680"]);
    expect(jobs[0]?.title).toBe("Estágio em TI");
  });

  it("nunca devolve e-mails nem endereços como título", () => {
    const html = `<a href="https://www.vagas.com.br/vagas/v2345678/x">contato@exemplo.com.br</a><a href="https://www.vagas.com.br/vagas/v2345679/y">https://www.vagas.com.br/vagas/v2345679/y</a>`;
    expect(extractAlertJobs(html, null).map((j) => j.title)).toEqual([null, null]);
  });

  it("limita a 100 vagas por e-mail e aguenta HTML malformado sem travar", () => {
    const many = Array.from({ length: 150 }, (_, i) => `<a href="https://www.vagas.com.br/vagas/v${3000000 + i}/x">Vaga ${i} de teste</a>`).join("");
    expect(extractAlertJobs(many, null)).toHaveLength(100);

    const hostile = `${"<a ".repeat(20000)}${"<a href='https://www.vagas.com.br/vagas/v2345678/x'>".repeat(50)}${"x".repeat(100000)}`;
    const started = Date.now();
    const jobs = extractAlertJobs(hostile, hostile);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(jobs.map((j) => j.id)).toEqual(["2345678"]);
  });
});

describe("alertScript", () => {
  it("monta o script com o endereço do Farol e o token, sem dados da pessoa", () => {
    const script = alertScript("https://farol.exemplo.app/", "farol_alerta_abc123");
    expect(script).toContain('const FAROL_URL = "https://farol.exemplo.app/api/v1/alertas/email";');
    expect(script).toContain('const FAROL_TOKEN = "farol_alerta_abc123";');
    expect(script).toContain("everyMinutes(15)");
    expect(alertScript("https://farol.exemplo.app", null)).toContain(`const FAROL_TOKEN = "${TOKEN_PLACEHOLDER}";`);
  });
});
