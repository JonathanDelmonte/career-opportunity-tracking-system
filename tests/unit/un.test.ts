import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluatePostingEligibility, contextKey, type ProfileEligibilityContext } from "@/modules/eligibility/posting";
import type { Studies } from "@/modules/eligibility/studies";
import { deriveWorkRights } from "@/modules/eligibility/work-rights";
import { fetchUn, parseUn } from "@/modules/sources/connectors/un";
import { UN_STATIONS } from "@/modules/sources/connectors/un-stations";
import { USER_AGENT } from "@/modules/sources/http";
import { normalizePosting } from "@/modules/sources/normalize";

/** Vagas fictícias, com os mesmos campos e a mesma escrita do RSS do UN Careers. */
const FEED = readFileSync(path.join(import.meta.dirname, "../fixtures/sources/un.xml"), "utf8");
const jobs = () => new Map(parseUn(FEED).postings.map((raw) => [raw.externalId, normalizePosting("un", raw)!]));
/** O mesmo RSS com uma vaga só, para experimentar um campo. */
const one = (changes: Record<string, string>) => {
  let item = FEED.slice(FEED.indexOf("<item>"), FEED.indexOf("</item>") + 7);
  for (const [name, value] of Object.entries(changes)) item = name === "title" ? item.replace(/CDATA\[.*?\]\]/, `CDATA[${value}]]`) : item.replace(new RegExp(`${name} : .*? <br>`), `${name} : ${value} <br>`);
  return normalizePosting("un", parseUn(item).postings[0]!)!;
};

beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00Z"), toFake: ["Date"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("vagas da ONU", () => {
  it("cargo internacional: lugar, nível, escolaridade, visto e prazo no horário de Nova York", () => {
    const job = jobs().get("900001")!;
    expect(job).toMatchObject({
      title: "INFORMATION SYSTEMS OFFICER",
      company: "United Nations – Office of Example Affairs",
      url: "https://careers.un.org/jobSearchDescription/900001?language=en",
      locationText: "Port-au-Prince, Haiti",
      countryCodes: ["HT"],
      workMode: null,
      contractType: null,
      seniority: "MID",
      category: "EMPLOYMENT",
      area: "SOFTWARE",
      schooling: ["GRADUACAO:COMPLETED"],
      visaSponsorship: true,
      language: "en",
      tags: ["Information Management Systems and Technology"],
    });
    expect([job.postedAt, job.expiresAt].map((d) => d?.toISOString())).toEqual(["2026-12-22T05:00:00.000Z", "2027-01-21T04:59:00.000Z"]);
    expect(job.description).toBe(
      [
        "Nível P-3: a ONU contrata de qualquer país, com curso superior completo e pelo menos 5 anos de experiência.",
        "Órgão: Office of Example Affairs\nÁrea: Information Management Systems and Technology (Information and Telecommunication Technology)\nNúmero da vaga: 900001",
        "Resumo montado pelo Farol com a lista da ONU. As atividades, os requisitos e a candidatura estão na página da vaga.",
      ].join("\n\n"),
    );
  });

  it("estágio: diz que não é pago e quem pode; o órgão que já traz o nome da ONU não o repete", () => {
    const job = jobs().get("900002")!;
    expect(job).toMatchObject({
      title: "Intern - Public Information & Outreach", company: "United Nations Example Programme", locationText: "Geneva, Suíça", countryCodes: ["CH"],
      contractType: "INTERNSHIP", category: "INTERNSHIP", seniority: "INTERN", area: "MARKETING", schooling: ["GRADUACAO:IN_PROGRESS"], visaSponsorship: null,
    });
    expect(job.description).toMatch(/^Estágio sem pagamento: viagem, visto e moradia ficam por conta de quem vai\./);
  });

  it("consultoria, contrato local, cargo nacional e cadastro de candidatos: cada um no seu tipo", () => {
    const list = jobs();
    // O título em espanhol não diz em que idioma está o anúncio.
    expect(list.get("900003")).toMatchObject({ contractType: "FREELANCE", countryCodes: ["CL"], language: null, visaSponsorship: null, schooling: [] });
    expect(list.get("900004")).toMatchObject({ contractType: "TEMPORARY", locationText: "Beirut, Líbano", area: "FINANCE", schooling: ["MEDIO:COMPLETED"], visaSponsorship: false });
    // San José é a da Costa Rica, e "HST" é uma sigla interna.
    expect(list.get("900005")).toMatchObject({ contractType: "FIXED_TERM", company: "Example Institute (UN-EX)", locationText: "San Jose, Costa Rica", countryCodes: ["CR"], visaSponsorship: false, tags: [] });
    expect(list.get("900005")!.description).toContain("só para quem tem a nacionalidade do país");
    expect(list.get("900005")!.description).not.toContain("HST");
    expect(list.get("900006")).toMatchObject({ company: "United Nations", locationText: null, countryCodes: [], contractType: "INTERNSHIP", schooling: [] });
    expect(list.get("900006")!.description).toContain("É um cadastro de candidatos (Candidate Pool), e não uma vaga certa.");
    // Escritório de campo sem cidade; a rede "Economic, Social and Development" não é desenvolvimento de software.
    expect(list.get("900007")).toMatchObject({ locationText: "Jordânia", countryCodes: ["JO"], seniority: "LEAD", area: "FINANCE" });
  });

  it("fica de fora o que só aceita quem já está na ONU ou nos cadastros de aprovados dela", () => {
    const { postings, closed } = parseUn(FEED);
    expect(postings.map((p) => p.externalId)).toEqual(["900001", "900002", "900003", "900004", "900005", "900006", "900007"]);
    expect(closed).toBe(2);
    expect(one({ title: "Officer (For Internal and External Candidates)" }).title).toContain("External");
    expect(() => one({ title: "Officer - Internally for Example Staff Only" })).toThrow();
  });

  it("lugares: escreve em maiúsculas e minúsculas, reconhece os nomes da ONU e não inventa país", () => {
    const place = (station: string) => ((p) => [p.locationText, p.countryCodes.join()])(one({ "Duty Station": station }));
    expect(place("RIO DE JANEIRO")).toEqual(["Rio de Janeiro, Brasil", "BR"]);
    expect(place("BRASILIA")).toEqual(["Brasilia, Brasil", "BR"]);
    expect(place("HQ Amman")).toEqual(["Amman, Jordânia", "JO"]);
    expect(place("PORT-AU-PRINCE - LOCAL")).toEqual(["Port-au-Prince, Haiti", "HT"]);
    expect(place("N'DJAMENA")).toEqual(["N'Djamena, Chade", "TD"]);
    expect(place("ALMATY (ALMA ATA)")).toEqual(["Almaty, Cazaquistão", "KZ"]);
    expect(place("MEX - Other cities")).toEqual(["México", "MX"]);
    expect(place("PRISTINA")).toEqual(["Pristina", ""]);
    expect(place("CIDADE FICTICIA")).toEqual(["Cidade Ficticia", ""]);
    expect([...UN_STATIONS.values()].every((code) => /^[A-Z]{2}$/.test(code))).toBe(true);
  });

  it("nome do lugar repetido em países diferentes: a tabela não decide por engano", () => {
    // Cada nome aparece uma vez só: a última entrada não troca o país de outra.
    const source = readFileSync(path.join(import.meta.dirname, "../../src/modules/sources/connectors/un-stations.ts"), "utf8");
    const names = [...source.matchAll(/^ {2}[A-Z]{2}: "(.*)",$/gm)].flatMap((m) => m[1]!.split(", "));
    expect(names.length).toBeGreaterThan(150);
    expect(UN_STATIONS.size).toBe(names.length);
  });

  it("lista vazia ou página de erro: é falha, e não uma lista sem vagas", () => {
    expect(() => parseUn("<html><body>Manutenção</body></html>")).toThrow("UN Careers: a lista veio sem vagas ou em formato inesperado.");
    expect(() => parseUn('<rss version="2.0"><channel></channel></rss>')).toThrow("em formato inesperado");
  });

  it("lê a lista inteira de uma vez e conta o que deixou de fora", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>)["user-agent"]).toBe(USER_AGENT);
      asked.push(url);
      return new Response(FEED);
    });
    const reading = await fetchUn();
    expect(asked).toEqual(["https://careers.un.org/jobfeed"]);
    expect(reading.postings).toHaveLength(7);
    expect(reading.covered).toEqual([{}]);
    expect(reading.note).toBe("Ficaram de fora 2 vagas que só aceitam quem já trabalha na ONU ou está nos cadastros de aprovados dela.");
  });
});

describe("quem pode concorrer às vagas da ONU", () => {
  const profile = (over: Partial<Omit<ProfileEligibilityContext, "key">>): ProfileEligibilityContext => {
    const base = { age: 22, studies: { current: ["GRADUACAO"], done: "MEDIO" } as Studies, residence: "BR", rights: deriveWorkRights([{ countryCode: "BR" }]), languages: { pt: "NATIVE" as const, en: "C1" as const }, ...over };
    return { ...base, key: contextKey(base) };
  };
  const checks = (id: string, over: Partial<Omit<ProfileEligibilityContext, "key">> = {}) => {
    const r = evaluatePostingEligibility(jobs().get(id)!, profile(over));
    return { status: r.status, education: r.checks.find((c) => c.kind === "education"), rights: r.checks.find((c) => c.kind === "work_rights") };
  };

  it("estágio fora do Brasil: vale para quem estuda; quem já terminou confirma, sem a lei brasileira", () => {
    expect(checks("900002")).toMatchObject({ status: "CONDITIONAL", education: { status: "ELIGIBLE" }, rights: { status: "CONDITIONAL" } });
    expect(checks("900002", { studies: { current: [], done: "GRADUACAO" } }).education).toMatchObject({ status: "CONDITIONAL", detail: "O perfil tem ensino superior completo. Confirme se a vaga aceita quem já terminou o curso.", legalBasis: [] });
    expect(checks("900002", { age: 16, studies: { current: ["MEDIO"], done: "FUNDAMENTAL" } })).toMatchObject({ status: "INELIGIBLE", education: { status: "INELIGIBLE", title: "Pede ensino superior em andamento", legalBasis: [] } });
  });

  it("cargo internacional: o visto é da ONU; contrato local: a pessoa já precisa poder trabalhar no país", () => {
    const graduate = { age: 30, studies: { current: [], done: "GRADUACAO" } as Studies };
    expect(checks("900001", graduate).rights).toMatchObject({ status: "CONDITIONAL", title: "Exige visto para o Haiti", detail: expect.stringContaining("oferece patrocínio ou ajuda com o visto") });
    expect(checks("900004", graduate)).toMatchObject({ status: "INELIGIBLE", rights: { status: "INELIGIBLE", title: "Exige autorização de trabalho no Líbano" } });
  });
});
