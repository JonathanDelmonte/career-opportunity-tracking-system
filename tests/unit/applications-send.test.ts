import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createZip } from "@/lib/zip";
import { autoRejection, type CandidateMatch } from "@/modules/applications/automation";
import { cleanScriptUrl, signPayload } from "@/modules/applications/email/client";
import { cleanSubject, composeEmail, gmailComposeUrl, isEmailAddress } from "@/modules/applications/email/compose";
import { emailScript } from "@/modules/applications/email/script";
import { browserLabel } from "@/modules/applications/extension/connections";
import { extensionPackage, manifestFor, type ExtensionManifest } from "@/modules/applications/extension/package";
import { EXTENSION_VERSION, isExtensionAction, requests } from "@/modules/applications/extension/protocol";
import { jobKey, pageAddress, recordAddress, sameJob } from "@/modules/applications/job-key";
import { remindTime } from "@/modules/applications/reminders";
import { defaultCriteria } from "@/modules/applications/settings";
import type { PostingForMatch } from "@/modules/search/matching";
import manifest from "../../extension/manifest.json";
import { fakeGoogle } from "../apps-script";

describe("a mesma vaga em endereços diferentes", () => {
  it("anúncio, formulário e confirmação", () => {
    const same: [string, string][] = [
      ["https://job-boards.greenhouse.io/beta/jobs/4000001?gh_src=x", "https://job-boards.greenhouse.io/beta/jobs/4000001/confirmation"],
      ["https://empresa.com/carreiras?gh_jid=4000001", "https://boards.greenhouse.io/embed/job_app?for=beta&token=4000001"],
      ["https://jobs.lever.co/beta/0f6f1c2a-1111-4222-8333-444455556666", "https://jobs.lever.co/beta/0f6f1c2a-1111-4222-8333-444455556666/thanks"],
      ["https://jobs.ashbyhq.com/beta/0f6f1c2a-1111-4222-8333-444455556666", "https://jobs.ashbyhq.com/beta/0f6f1c2a-1111-4222-8333-444455556666/application?utm_source=x"],
      ["https://beta.gupy.io/jobs/9000001", "https://beta.gupy.io/candidates/jobs/9000001/apply"],
      ["https://empresa.com/vagas/dev-python", "https://www.empresa.com/vagas/dev-python/candidatar/"],
      ["https://empresa.com/vagas?id=10&utm_campaign=z", "https://empresa.com/vagas/?id=10"],
      // Formulário do Recruitee no endereço da própria empresa, e o do Workable com e sem o nome dela.
      ["https://vagas.empresa.com/o/analista", "https://vagas.empresa.com/o/analista/c/new"],
      ["https://apply.workable.com/j/C2BF69F889", "https://apply.workable.com/empresa/j/C2BF69F889/apply/"],
    ];
    for (const [a, b] of same) expect([a, b, sameJob(a, b)]).toEqual([a, b, true]);
    expect(sameJob("https://empresa.com/vagas?id=10", "https://empresa.com/vagas?id=11")).toBe(false);
    expect(sameJob("https://jobs.lever.co/beta/0f6f1c2a-1111-4222-8333-444455556666", "https://jobs.lever.co/beta/1a6f1c2a-1111-4222-8333-444455556666")).toBe(false);
    // Página inicial não identifica vaga nenhuma.
    expect(jobKey("https://empresa.com/")).toBeNull();
    expect(jobKey("javascript:alert(1)")).toBeNull();
  });

  it("não guarda dados de sessão", () => {
    expect(pageAddress("https://a:b@empresa.com/vagas/1?id=7&access_token=abc&utm_source=x&state=" + "z".repeat(200) + "#sec")).toBe("https://empresa.com/vagas/1?id=7");
    expect(pageAddress("https://boards.greenhouse.io/embed/job_app?for=beta&token=4000001")).toContain("token=4000001");
    expect(recordAddress("https://empresa.com/obrigado?id=7&t=segredo&nome=Ana")).toBe("https://empresa.com/obrigado?id=7");
    expect(pageAddress("nada")).toBe("");
  });
});

describe("e-mail", () => {
  it("só aceita o endereço de um App da Web do Google", () => {
    const id = "A".repeat(40);
    expect(cleanScriptUrl(` https://script.google.com/macros/s/${id}/exec?x=1 `)).toBe(`https://script.google.com/macros/s/${id}/exec`);
    expect(cleanScriptUrl(`https://script.google.com/a/macros/empresa.com/s/${id}/exec`)).not.toBeNull();
    for (const bad of [`https://script.google.com/macros/s/${id}/dev`, `https://script.google.com.evil.example/macros/s/${id}/exec`, `http://script.google.com/macros/s/${id}/exec`, `https://script.google.com/macros/s/../../x/exec`]) expect(cleanScriptUrl(bad)).toBeNull();
  });

  it("assunto numa linha só e endereço único", () => {
    expect(cleanSubject("Vaga\r\nBcc: x@y.com\t ok")).toBe("Vaga Bcc: x@y.com ok");
    expect(isEmailAddress("rh@empresa.com.br")).toBe(true);
    for (const bad of ["rh@empresa", "a@b.com, c@d.com", "Nome <a@b.com>", "a b@c.com", ""]) expect(isEmailAddress(bad)).toBe(false);
  });

  it("monta o texto no idioma da vaga, com o assunto pedido e a carta", () => {
    const base = { to: "rh@empresa.com", title: "Analista", company: "Empresa Beta", name: "Ana Teste", requestedSubject: null, letter: null } as const;
    expect(composeEmail({ ...base, lang: "pt" })).toMatchObject({ subject: "Candidatura: Analista — Ana Teste" });
    expect(composeEmail({ ...base, lang: "en" }).body).toContain("I would like to apply for the Analista position at Empresa Beta");
    expect(composeEmail({ ...base, lang: "pt", requestedSubject: "[VAGA 12] seu nome completo" }).subject).toBe("[VAGA 12] Ana Teste");
    expect(composeEmail({ ...base, lang: "pt", letter: " Minha carta. " }).body).toBe("Minha carta.");
    const url = new URL(gmailComposeUrl({ to: "rh@empresa.com", subject: "Olá & até", body: "linha 1\nlinha 2" }));
    expect(url.origin).toBe("https://mail.google.com");
    expect(url.searchParams.get("su")).toBe("Olá & até");
    expect(url.searchParams.get("body")).toBe("linha 1\nlinha 2");
  });

  it("o script recusa pedido sem assinatura, vencido ou desconhecido", () => {
    const google = fakeGoogle(emailScript("segredo-de-teste"));
    const post = (data: object, secret = "segredo-de-teste") => {
      const dados = JSON.stringify(data);
      return google.post(JSON.stringify({ dados, assinatura: signPayload(dados, secret) }));
    };
    expect(post({ acao: "conferir", quando: Date.now() })).toMatchObject({ ok: true, restantes: 100 });
    expect(post({ acao: "conferir", quando: Date.now() }, "outro")).toMatchObject({ ok: false, erro: "assinatura" });
    expect(post({ acao: "conferir", quando: Date.now() - 11 * 60_000 })).toMatchObject({ ok: false, erro: "horario" });
    expect(post({ acao: "apagar", quando: Date.now() })).toMatchObject({ ok: false, erro: "acao" });
    expect(google.post("{}")).toMatchObject({ ok: false, erro: "formato" });
    expect(google.post("não é JSON")).toMatchObject({ ok: false, erro: "falha" });
    // Acentos entram na assinatura do mesmo jeito dos dois lados.
    const mail = { acao: "enviar", quando: Date.now(), id: "e1", para: "rh@empresa.com", assunto: "Olá, ação", texto: "Coração ✓", nome: "Ana", responderPara: null, anexos: [] };
    expect(post(mail)).toMatchObject({ ok: true });
    expect(post(mail)).toMatchObject({ ok: true, repetido: true });
    expect(google.sent).toHaveLength(1);
    expect(google.sent[0]!.options).toEqual({ attachments: [], name: "Ana" });
    // Um envio que parou no meio não é repetido.
    google.properties.set("envio:e2", "enviando");
    expect(post({ ...mail, id: "e2" })).toMatchObject({ ok: false, erro: "incerto" });
  });
});

describe("critérios do modo automático", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  const opportunity = {
    title: "Pessoa Desenvolvedora",
    company: "Empresa Beta Ltda",
    locationText: "Belo Horizonte, MG",
    countryCodes: ["BR"],
    remoteScope: [],
    workMode: "HYBRID",
    contractType: "CLT",
    category: "EMPLOYMENT",
    seniority: "JUNIOR",
    language: "pt",
    salaryMin: 4000,
    salaryMax: 5000,
    salaryCurrency: "BRL",
    salaryPeriod: "MONTH",
    description: "Python",
    tags: [],
    postedAt: now,
    firstSeenAt: now,
  } as unknown as PostingForMatch;
  const match = (over: Partial<CandidateMatch> = {}): CandidateMatch => ({ aiScore: 80, eligibilityStatus: "ELIGIBLE", opportunity, ...over });
  const reject = (over: Partial<CandidateMatch>, criteria: object = {}) => autoRejection(match(over), { ...defaultCriteria(), minScore: 70, ...criteria }, now);

  it("nota, elegibilidade e empresas", () => {
    expect(reject({})).toBeNull();
    expect(reject({ aiScore: null })).toContain("sem análise");
    expect(reject({ aiScore: 69 })).toContain("abaixo do mínimo");
    expect(reject({ eligibilityStatus: "CONDITIONAL" }, { includeConditional: false })).toContain("elegibilidade");
    expect(reject({ eligibilityStatus: "CONDITIONAL" }, { includeConditional: true })).toBeNull();
    expect(reject({ eligibilityStatus: "NOT_ELIGIBLE" }, { includeConditional: true })).toContain("elegibilidade");
    expect(reject({}, { blockedCompanies: ["empresa beta"] })).toBe("empresa bloqueada");
    expect(reject({}, { allowedCompanies: ["Outra"] })).toBe("empresa fora da lista");
    expect(reject({}, { allowedCompanies: ["Empresa Beta"] })).toBeNull();
  });

  it("modalidade, contrato, nível, idioma e salário", () => {
    expect(reject({}, { workModes: ["REMOTE"] })).not.toBeNull();
    expect(reject({}, { contractTypes: ["PJ"] })).not.toBeNull();
    expect(reject({}, { seniorities: ["SENIOR"] })).not.toBeNull();
    expect(reject({}, { languages: ["en"] })).not.toBeNull();
    expect(reject({}, { salaryMin: 9000, salaryCurrency: "BRL", salaryPeriod: "MONTH" })).not.toBeNull();
    expect(reject({}, { salaryMin: 4500, salaryCurrency: "BRL", salaryPeriod: "MONTH", workModes: ["HYBRID"], contractTypes: ["CLT"], seniorities: ["JUNIOR"], languages: ["pt"] })).toBeNull();
  });
});

describe("lembrete", () => {
  it("avisa com a antecedência pedida ou, se já passou, o quanto antes", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    const due = new Date("2026-12-23T12:00:00Z");
    expect(remindTime(due, 120, now).toISOString()).toBe("2026-12-23T10:00:00.000Z");
    expect(remindTime(due, 7 * 1440, now).toISOString()).toBe("2026-12-23T11:00:00.000Z");
    expect(remindTime(new Date("2026-12-22T12:30:00Z"), 1440, now).toISOString()).toBe("2026-12-22T12:30:00.000Z");
  });
});

/** Lê o ZIP pelo diretório central, como um programa de descompactar. */
function unzip(zip: Buffer): Map<string, string> {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const files = new Map<string, string>();
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const [size, nameLength, local] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt32LE(at + 42)];
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    files.set(name, inflateRawSync(zip.subarray(start, start + size)).toString("utf8"));
    at += 46 + nameLength;
  }
  return files;
}

describe("pacote da extensão", () => {
  it("o ZIP guarda nomes com acento e conteúdo", () => {
    const files = unzip(createZip([{ name: "pasta/ação.txt", data: "olá" }, { name: "b.bin", data: Buffer.from("abc") }], new Date("2026-12-22T10:00:00Z")));
    expect([...files]).toEqual([
      ["pasta/ação.txt", "olá"],
      ["b.bin", "abc"],
    ]);
  });

  it("leva o endereço do Farol, e só ele, para as permissões", async () => {
    const m = manifestFor(manifest as unknown as ExtensionManifest, "https://farol.example.com/qualquer");
    expect(m.host_permissions[0]).toBe("https://farol.example.com/*");
    expect(m.host_permissions).toHaveLength(manifest.host_permissions.length + 1);
    expect(m.content_scripts).toEqual([{ matches: ["https://farol.example.com/configuracoes/integracoes/extensao*"], js: ["connect.js"], run_at: "document_idle" }]);
    expect(manifest.host_permissions.some((h) => /linkedin|indeed|glassdoor/.test(h))).toBe(false);

    const files = unzip(await extensionPackage("https://farol.example.com"));
    const names = [...files.keys()];
    expect(names.every((n) => n.startsWith("farol-extensao/"))).toBe(true);
    expect(JSON.parse(files.get("farol-extensao/manifest.json")!)).toMatchObject({ version: EXTENSION_VERSION, host_permissions: m.host_permissions });
    expect(files.get("farol-extensao/config.js")).toContain('"https://farol.example.com"');
    // Tudo o que o manifesto cita está no pacote.
    const cited = [manifest.background.service_worker, manifest.side_panel.default_path, ...Object.values(manifest.icons), "connect.js"];
    for (const file of cited) expect(names).toContain(`farol-extensao/${file}`);
  });

  it("nome do navegador e formato dos pedidos", () => {
    const ua = (extra: string) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36${extra}`;
    expect(browserLabel(ua(""))).toBe("Chrome no Windows");
    expect(browserLabel(ua(" Edg/140.0.0.0"))).toBe("Edge no Windows");
    expect(browserLabel(null)).toBe("Navegador");
    expect(isExtensionAction("contexto")).toBe(true);
    expect(isExtensionAction("constructor")).toBe(false);
    expect(requests.envio.safeParse({ application: "a", url: "https://x.com/a", evidence: "outra" }).success).toBe(false);
    expect(requests.envio.safeParse({ application: "a", url: "https://x.com/a", evidence: "person", screenshot: "não é base64" }).success).toBe(false);
    expect(requests.envio.parse({ application: "a", url: "https://x.com/a", evidence: "person" })).toMatchObject({ answers: [] });
  });
});
