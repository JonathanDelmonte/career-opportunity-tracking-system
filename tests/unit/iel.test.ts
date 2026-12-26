import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flightObjects } from "@/lib/flight";
import { contractAndLevel, formatSalary } from "@/modules/opportunities/present";
import { fetchIel, ielStates, parseIelState } from "@/modules/sources/connectors/iel";
import { USER_AGENT } from "@/modules/sources/http";
import { normalizePosting } from "@/modules/sources/normalize";

/** Página fictícia de um estado, com as mesmas linhas e campos das páginas reais do IEL Carreiras. */
const PAGE = readFileSync(path.join(import.meta.dirname, "../fixtures/sources/iel-es.html"), "utf8");
const EMPTY = "<html><body><h1>Nenhuma vaga encontrada!</h1></body></html>";
const read = (html = PAGE, state = "ES") => new Map(parseIelState(html, state).map((raw) => [raw.externalId, normalizePosting("iel", raw)!]));

beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00Z"), toFake: ["Date"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Página com os dados embutidos em pedaços. */
const page = (...parts: string[]) => parts.map((part) => `<script>self.__next_f.push([1,${JSON.stringify(part)}])</script>`).join("\n");

describe("dados embutidos na página", () => {
  it("junta os pedaços, conta os textos longos em bytes e troca as referências", () => {
    const text = "Atenção: é só um texto.\n3:não é uma linha";
    const row = `7:{"id":"1","texto":"$a","preco":"$$10","vazio":"$undefined","link":"$La","nome":"Ana"}\n`;
    const html = page(`a:T${Buffer.byteLength(text).toString(16)},${text.slice(0, 9)}`, `${text.slice(9)}${row.slice(0, 20)}`, row.slice(20), '8:["$","div",null,{"itens":[{"id":"2"}]}]\n9:I[1,["2"],"default"]\n');
    expect(flightObjects(html, "id")).toEqual([{ id: "1", texto: text, preco: "$10", vazio: undefined, link: undefined, nome: "Ana" }, { id: "2" }]);
  });

  it("página comum ou cortada: nada, sem erro", () => {
    expect(flightObjects("<html></html>", "id")).toEqual([]);
    expect(flightObjects(page('1:{"id":"1"'), "id")).toEqual([]);
    expect(flightObjects(page("1:Tff"), "id")).toEqual([]);
  });
});

describe("IEL Carreiras", () => {
  it("estágio: tipo, escolaridade, bolsa, cursos e texto limpo", () => {
    const job = read().get("ES/101")!;
    expect(job).toMatchObject({
      title: "ESTÁGIO EM ENGENHARIA ELÉTRICA",
      company: "COMPANHIA FICTÍCIA DE ENERGIA",
      url: "https://carreiras.iel.org.br/ES/vaga/vagas-destinadas-a-aprendizagem-de-cursos/101/estagio-em-engenharia-eletrica",
      locationText: "Vitória, ES",
      countryCodes: ["BR"],
      workMode: "ONSITE",
      contractType: "INTERNSHIP",
      seniority: "INTERN",
      category: "INTERNSHIP",
      area: "ENGINEERING",
      schooling: ["GRADUACAO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"],
      salaryMin: 1200,
      salaryMax: 1701,
      salaryPeriod: "MONTH",
      salaryText: "R$ 1.200 – R$ 1.700,50/mês",
      // O mesmo curso, escrito de três jeitos, é um assunto só.
      tags: ["Engenharia elétrica", "Engenharia de energia", "Técnico em eletrotécnica"],
    });
    // A página escreve a hora de Brasília.
    expect(job.postedAt?.toISOString()).toBe("2026-12-10T21:33:00.000Z");
    expect(job.description).toBe(
      [
        "Atividades\n• Acompanhar as medições de energia da planta;\n• Apoiar a manutenção elétrica;\nAtualizar desenhos e relatórios.",
        "Horário: Seg a sex, das 8h às 14h\nBenefícios: Auxílio Transporte; Seguro de vida\nEscolaridade: Ensino Superior/Graduação Incompleto, do 3º ao 8º período\nCursos aceitos: Engenharia elétrica, Bacharelado em engenharia elétrica - EAD, Engenharia de energia, Técnico em eletrotécnica\n3 vagas.",
      ].join("\n\n"),
    );
  });

  it("aprendiz: valor por hora com centavos, empresa em sigilo e cidade de outro estado", () => {
    const job = read().get("ES/102")!;
    expect(job).toMatchObject({ company: null, locationText: "Nova Lima, MG", countryCodes: ["BR"], contractType: "APPRENTICESHIP", seniority: "APPRENTICE", schooling: ["FUNDAMENTAL:COMPLETED", "MEDIO:IN_PROGRESS"], salaryPeriod: "HOUR" });
    expect(formatSalary(job)).toBe("R$ 9,32/hora");
    expect(job.description).toContain("O IEL não informa o nome da empresa no anúncio.");
    expect(job.description).toContain("Exclusiva para pessoas com deficiência.");
    // Estudar à noite não é trabalhar à noite, o que impediria a vaga para menores.
    expect(job.restrictions).toEqual([]);
  });

  it("bolsa de pesquisa, emprego e tribunal: cada um no seu tipo", () => {
    const jobs = read();
    expect(jobs.get("ES/103")).toMatchObject({ contractType: null, employmentText: "Bolsa", category: "SCHOLARSHIP", seniority: null, schooling: ["DOUTORADO:COMPLETED"], workMode: "REMOTE", remoteScope: ["BR"], locationText: "Brasil (IEL Espírito Santo)", salaryMin: null, salaryText: null });
    // Um valor destes por hora é o salário do mês, com o período marcado errado.
    expect(jobs.get("ES/104")).toMatchObject({ contractType: "CLT", category: "EMPLOYMENT", company: "OFICINA FICTÍCIA", countryCodes: ["BR"], salaryMin: 1330, salaryMax: 1610, salaryPeriod: "MONTH", schooling: ["TECNICO:COMPLETED"], restrictions: ["DRIVING"] });
    // "Júnior", no nome de uma pessoa, não é o nível da vaga; e a data ilegível fica vazia.
    expect(jobs.get("ES/105")).toMatchObject({ seniority: "INTERN", area: "LEGAL", schooling: ["MEDIO:IN_PROGRESS", "TECNICO:IN_PROGRESS"], url: "https://talento.ielpr.com.br/vaga/105", postedAt: null });
  });

  it("muitos cursos: a lista vem inteira, e as etiquetas ficam sem o grau, a modalidade e as repetições", () => {
    const courses = ["Bacharelado em Ciências Contábeis (Semi-Presencial)", "Tecnico em Logística na modalidade a distância", "TÉCNICO EM LOGÍSTICA", "Téc. Contabilidade", "Curso Superior de Tecnologia em Gestão Comercial - EAD", ...Array.from({ length: 20 }, (_, i) => `Engenharia Fictícia ${i}`), "Zootecnia"];
    const vacancy = { vagaIdentificador: "9", vagaTitulo: "Estágio", vagaUrl: "https://carreiras.iel.org.br/GO/vaga/estagio/9/vaga", vagaTipo: "Estágio", vagaCursos: `${courses.join("; ")}; ` };
    const [raw] = parseIelState(page(`1:${JSON.stringify(vacancy)}\n`), "GO");
    expect(raw!.tags!.slice(0, 4)).toEqual(["Ciências Contábeis", "Técnico em Logística", "Técnico em Contabilidade", "Gestão Comercial"]);
    expect(raw!.description).toMatch(/^Cursos aceitos: Bacharelado .{400,}, Zootecnia$/);
  });

  it("no cartão, o tipo aparece uma vez: estágio é contrato e nível ao mesmo tempo", () => {
    const jobs = read();
    const shown = (id: string) => ((c) => [c.contract, c.level])(contractAndLevel(jobs.get(id)!));
    expect(["ES/101", "ES/102", "ES/103", "ES/104"].map(shown)).toEqual([["Estágio", null], ["Jovem Aprendiz", null], ["Bolsa", null], ["CLT", null]]);
    expect(contractAndLevel({ contractType: "CLT", employmentText: null, category: "EMPLOYMENT", seniority: "SENIOR" })).toEqual({ contract: "CLT", level: "Sênior", repeated: false });
    expect(contractAndLevel({ contractType: "PERMANENT", employmentText: null, category: "EMPLOYMENT", seniority: null }).contract).toBe("Efetivo / permanente");
  });

  it("sem título ou com endereço de outro site, a vaga fica de fora; página que mudou de formato é erro", () => {
    expect([...read().keys()]).toEqual(["ES/101", "ES/102", "ES/103", "ES/104", "ES/105"]);
    expect(parseIelState(EMPTY, "GO")).toEqual([]);
    expect(() => parseIelState("<html><body>Novo portal</body></html>", "GO")).toThrow("IEL Carreiras: a página de Goiás mudou de formato.");
  });
});

describe("leitura do portal", () => {
  const vacancy = (state: string, id: number) => `<url><loc>https://carreiras.iel.org.br/${state}/vaga/estagio/${id}/vaga</loc></url>`;
  const sitemap = `<urlset><url><loc>https://carreiras.iel.org.br/sobre-o-iel</loc></url>${vacancy("GO", 1)}${vacancy("ES", 101)}${vacancy("ES", 102)}${vacancy("XX", 9)}</urlset>`;
  const ROBOTS = "User-Agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://carreiras.iel.org.br/sitemap.xml";

  /** O site respondendo por caminho; um número é um código de erro. */
  function serve(pages: Record<string, string | number>) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>)["user-agent"]).toBe(USER_AGENT);
      const { pathname } = new URL(url);
      asked.push(pathname);
      const page = { "/robots.txt": ROBOTS, "/sitemap.xml": sitemap, "/ES": PAGE, "/GO": EMPTY, ...pages }[pathname] ?? 404;
      return typeof page === "number" ? new Response("", { status: page }) : new Response(page);
    });
    return asked;
  }

  it("os estados vêm do mapa do site, e os que saíram dele também estão cobertos, sem vagas", async () => {
    expect(ielStates(sitemap)).toEqual(["ES", "GO"]);
    const asked = serve({});
    const reading = await fetchIel();
    expect(asked).toEqual(["/robots.txt", "/sitemap.xml", "/ES", "/GO"]);
    expect(reading.postings).toHaveLength(5);
    expect(reading.failed).toBeUndefined();
    expect(reading.note).toBe("Estados com vagas no portal agora: ES, GO.");
    expect(reading.covered).toHaveLength(27);
  });

  it("um estado sem resposta não derruba os outros, e as vagas dele não são dadas como encerradas", async () => {
    serve({ "/GO": 403 });
    const reading = await fetchIel();
    expect(reading.postings).toHaveLength(5);
    expect(reading.failed).toBe("Sem resposta de GO: IEL Carreiras: acesso recusado (HTTP 403).");
    expect(reading.covered).toHaveLength(26);
    expect(reading.covered).not.toContainEqual({ prefix: "GO/" });
  });

  it("nada lido, mapa vazio ou formato novo: a leitura falha e as vagas guardadas ficam como estão", async () => {
    serve({ "/ES": 403, "/GO": 403 });
    await expect(fetchIel()).rejects.toMatchObject({ kind: "auth" });
    serve({ "/ES": "<html></html>", "/GO": "<html></html>" });
    await expect(fetchIel()).rejects.toMatchObject({ kind: "invalid_response" });
    serve({ "/sitemap.xml": "<urlset></urlset>" });
    await expect(fetchIel()).rejects.toMatchObject({ kind: "invalid_response" });
    serve({});
    await expect(fetchIel({ budgetMs: 0 })).rejects.toMatchObject({ kind: "timeout" });
  });

  it("com o limite atingido, para de pedir", async () => {
    const states = ["AC", "AL", "AM", "DF", "MG", "PE"];
    const asked = serve({ "/sitemap.xml": states.map((state, i) => vacancy(state, i)).join(""), "/AC": 429, "/AL": EMPTY });
    const reading = await fetchIel();
    expect(asked.slice(2).sort()).toEqual(["/AC", "/AL"]);
    expect(reading.failed).toContain("Sem resposta de AC, AM, DF, MG, PE");
  });

  it("respeita o robots.txt: se o site pedir, não lê", async () => {
    const asked = serve({ "/robots.txt": "User-agent: *\nDisallow: /" });
    await expect(fetchIel()).rejects.toMatchObject({ kind: "blocked" });
    expect(asked).toEqual(["/robots.txt"]);
    // Sem robots.txt, não há restrição declarada.
    serve({ "/robots.txt": 404 });
    await expect(fetchIel()).resolves.toMatchObject({ failed: undefined });
  });
});
