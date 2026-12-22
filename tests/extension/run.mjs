/**
 * Testa o leitor de formulários da extensão (extension/page.js) num Chromium de verdade, sobre páginas
 * fictícias que imitam os formulários que ele encontra (tests/extension/forms). Nada sai para a internet.
 *
 *   npm run test:extension [trecho do nome]
 *
 * O Playwright não é dependência do projeto: usa o que estiver instalado aqui ou globalmente.
 */
import { execSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const from of [() => "playwright", () => path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright")]) {
    try {
      return require(from());
    } catch {
      // Tenta o próximo lugar.
    }
  }
  console.log("Estes testes precisam do Playwright. Instale uma vez, fora do projeto:\n  npm install -g playwright && npx playwright install chromium");
  process.exit(process.env.CI ? 1 : 0);
}

const FORMS = new URL("./forms/", import.meta.url);
const PAGE_SCRIPT = await readFile(new URL("../../extension/page.js", import.meta.url), "utf8");
const TYPES = { html: "text/html; charset=utf-8", css: "text/css", js: "text/javascript" };
const PDF = { name: "Curriculo-Teste.pdf", mimeType: "application/pdf", sha256: "a".repeat(64), data: Buffer.from("%PDF-1.4 teste").toString("base64") };

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
let failures = 0;
let checks = 0;

function check(what, ok, got) {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`  ${ok ? "ok   " : "FALHA"} ${what}${ok ? "" : ` → ${JSON.stringify(got)}`}`);
}
const same = (what, got, want) => check(what, JSON.stringify(got) === JSON.stringify(want), got);

/** Abre um formulário com o leitor já dentro dele, como a extensão faz. */
async function open(form, { cities } = {}) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 1200 } });
  await context.route("**/*", async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || "index";
    const file = /\.\w+$/.test(name) ? name : `${name}.html`;
    try {
      await route.fulfill({ body: await readFile(new URL(file, FORMS)), contentType: TYPES[file.split(".").pop()] });
    } catch {
      await route.fulfill({ status: 404, body: "" });
    }
  });
  if (cities) await context.addInitScript((list) => (globalThis.CIDADES = list), cities);
  const page = await context.newPage();
  await page.goto(`https://empresa.exemplo.test/${form}`);
  await inject(page);
  const farol = (method, ...args) => page.evaluate(([m, a]) => globalThis.__farol[m](...a), [method, args]);
  const sent = (type) => page.evaluate((t) => globalThis.__sent.filter((m) => m.type === t), type);
  return { page, farol, sent, close: () => context.close() };
}

async function inject(frame) {
  await frame.evaluate(() => {
    globalThis.__sent = [];
    globalThis.chrome = { runtime: { sendMessage: (m) => (globalThis.__sent.push(m), Promise.resolve()) } };
  });
  await frame.evaluate(PAGE_SCRIPT);
}

/** Respostas pelo começo do rótulo, no formato que o Farol devolve. */
function plan(form, answers) {
  return Object.entries(answers).map(([label, answer]) => {
    const field = form.fields.find((f) => f.label.startsWith(label));
    if (!field) throw new Error(`Campo não lido: ${label}. Lidos: ${form.fields.map((f) => f.label).join(" | ")}`);
    const base = { id: field.id, type: field.type, kind: null, status: "READY", mark: "ok", values: [], file: null, hints: null };
    if (answer === PDF) return { ...base, kind: "resume", file: PDF };
    return Array.isArray(answer) || typeof answer === "string" ? { ...base, values: [answer].flat() } : { ...base, ...answer };
  });
}
const states = (filled) => [...new Set(filled.results.map((r) => r.state))];
const SAO_PAULO = { city: "São Paulo", region: ["SP", "São Paulo"], country: ["Brasil", "Brazil", "BRA", "BR"] };

const tests = {
  async "site próprio: lê, preenche e percebe o envio"() {
    const { page, farol, sent, close } = await open("proprio");
    const form = await farol("scan");
    same("campos na ordem da página, sem a busca nem o campo-isca", form.fields.map((f) => f.label), [
      "Nome completo", "E-mail", "Celular", "Cidade", "LinkedIn", "Currículo", "Qual é o seu nível de inglês?",
      "Você tem disponibilidade para começar em janeiro?", "Conte sobre um projeto de que você se orgulha",
    ]);
    same("obrigatórios", form.fields.filter((f) => f.required).length, 5);
    same("opções da lista", form.fields[6].options, ["Básico", "Intermediário", "Avançado", "Fluente"]);
    await page.fill("#projeto", "Texto que a pessoa já escreveu.");
    const filled = await farol("fill", plan(form, {
      "Nome completo": "Ana Teste", "E-mail": "ana@example.com", Celular: { kind: "phone", values: ["+5511988880000"], hints: { national: "11988880000" } },
      Currículo: PDF, "Qual é": "Intermediário", "Você tem": "Sim", "Conte sobre": "Texto do Farol.",
    }));
    same("nada falhou", states(filled), ["filled", "kept"]);
    same("o que a pessoa escreveu fica", await page.inputValue("#projeto"), "Texto que a pessoa já escreveu.");
    same("campo-isca vazio", await page.inputValue("#website2"), "");
    same("lista e opção marcadas", [await page.inputValue("#ingles"), await page.isChecked('[name="inicio"][value="s"]')], ["2", true]);
    same("arquivo anexado", await page.evaluate(() => document.getElementById("cv").files[0]?.name), PDF.name);
    await page.evaluate(() => document.getElementById("inscricao").addEventListener("submit", (e) => e.preventDefault()));
    await page.click('button[type="submit"]');
    const [submit] = await sent("page:submit");
    same("respostas guardadas no clique", submit?.snapshot.answers.find((a) => a.field.label === "Qual é o seu nível de inglês?")?.values, ["Intermediário"]);
    same("o currículo entra pela impressão digital", submit?.snapshot.resume?.sha256, PDF.sha256);
    await page.goto("https://empresa.exemplo.test/obrigado");
    await inject(page);
    same("confirmação na página seguinte", await farol("watchConfirmation", true), true);
    await close();
  },

  async "página seguinte: confirmação, etapa que falta ou formulário devolvido"() {
    const { page, sent, close } = await open("proprio");
    // Como a extensão faz em cada página que abre depois do clique: observa o formulário e procura a confirmação.
    const land = async (form) => {
      await page.goto(`https://empresa.exemplo.test/${form}`);
      await inject(page);
      await page.evaluate(() => {
        void globalThis.__farol.follow();
        void globalThis.__farol.watchConfirmation(true).then((seen) => (globalThis.__fresh = seen));
      });
    };
    const confirmedIn = (ms) => page.waitForFunction(() => globalThis.__sent.some((m) => m.type === "page:confirmed"), null, { timeout: ms }).then(() => true, () => false);

    await land("obrigado-novidades");
    same("reconhece a confirmação com outros formulários na página", await confirmedIn(4000), true);

    await land("quase");
    same("agradecer pelo currículo não encerra uma candidatura com pergunta", await confirmedIn(2500), false);
    await page.fill("#motivo", "Gosto do produto.");
    await page.click('button[type="submit"]');
    same("a última etapa, sim", [(await sent("page:submit")).length, await confirmedIn(4000)], [1, true]);

    await land("proprio");
    same("formulário devolvido para corrigir não é confirmação", await confirmedIn(1500), false);
    await page.evaluate(() => document.getElementById("inscricao").addEventListener("submit", (e) => e.preventDefault()));
    await page.evaluate(() => document.getElementById("inscricao").setAttribute("novalidate", ""));
    await page.click('button[type="submit"]');
    same("o novo clique em Enviar é percebido", (await sent("page:submit")).length, 1);
    await page.evaluate(() => document.querySelector("h1").insertAdjacentHTML("afterend", "<p>Sua candidatura foi enviada com sucesso.</p>"));
    same("e a confirmação dele também, uma vez só", [await confirmedIn(4000), await page.evaluate(() => globalThis.__fresh), (await sent("page:confirmed")).length], [true, false, 1]);
    await close();
  },

  async "Greenhouse: listas que só mostram as opções abertas"() {
    const { page, farol, close } = await open("greenhouse");
    const form = await farol("scan");
    const by = Object.fromEntries(form.fields.map((f) => [f.label, f]));
    same("opções lidas com a lista fechada de novo", [by["Are you authorized to work in Brazil?"].options, await page.locator(".select__menu").count()], [["Yes", "No"], 0]);
    check("seção do bloco de diversidade", /demographic/i.test(by["I identify my gender as:"].section), by["I identify my gender as:"]);
    const filled = await farol("fill", plan(form, {
      "First Name": "Ana", "Last Name": "Teste", Email: "ana@example.com", Country: "Brazil +55", Phone: { kind: "phone", values: ["+5511988880000"], hints: { national: "11988880000" } },
      Location: { values: ["São Paulo, SP, Brazil"], hints: SAO_PAULO }, "Resume/CV": PDF, "Are you authorized": "Yes", "How did you hear": "Other",
      "I identify my gender": { status: "SENSITIVE", mark: null },
    }));
    same("preencheu tudo, menos a pergunta sensível", filled.results.filter((r) => r.state !== "filled").map((r) => r.state), ["empty"]);
    const shown = await page.locator(".select__single-value").allTextContents();
    same("valores escolhidos nas listas", shown, ["Brazil +55", "São Paulo, São Paulo, Brazil", "Yes", "Other"]);
    same("percebe o CAPTCHA e não clica em Enviar", [filled.captcha, await farol("submit")], [true, { clicked: false, reason: "captcha" }]);
    await close();
  },

  async "Lever: o site lê o currículo e troca respostas"() {
    const { page, farol, close } = await open("lever");
    const form = await farol("scan");
    await farol("fill", plan(form, { "Resume/CV": PDF, "Full name": "Ana Beatriz Teste", Email: "ana@example.com", "Current company": "Empresa Exemplo" }));
    same("valem as respostas do Farol", [await page.inputValue('[name="name"]'), await page.inputValue('[name="org"]')], ["Ana Beatriz Teste", "Empresa Exemplo"]);
    await close();
  },

  async "Ashby: sem formulário, com botões Yes/No e confirmação na mesma página"() {
    const { page, farol, sent, close } = await open("ashby");
    const form = await farol("scan");
    same("ignora o anexo que só preenche o resto", form.fields.filter((f) => f.type === "FILE").map((f) => f.label), ["Resume"]);
    const filled = await farol("fill", plan(form, { Name: "Ana Teste", Email: "ana@example.com", Resume: PDF, "Will you now": "No" }));
    same("preenchido, inclusive o anexo que o site trocou pelo nome", states(filled), ["filled"]);
    await page.click(".ashby-application-form-submit-button");
    await page.waitForFunction(() => globalThis.__sent.some((m) => m.type === "page:confirmed"), null, { timeout: 8000 });
    same("um envio, uma confirmação", [(await sent("page:submit")).length, (await sent("page:confirmed")).length], [1, 1]);
    await close();
  },

  async "CAPTCHA, aceite e diversidade ficam com a pessoa"() {
    const { page, farol, sent, close } = await open("captcha");
    const form = await farol("scan");
    const filled = await farol("fill", plan(form, {
      Nome: "Ana", Sobrenome: "Teste", "E-mail": "ana@example.com", Currículo: PDF,
      "Raça/cor": { status: "SENSITIVE", mark: null }, "Você é uma pessoa": { status: "SENSITIVE", mark: "person" }, "Li e aceito": { status: "PAGE", mark: "person" },
    }));
    same("CAPTCHA percebido", [form.captcha, filled.captcha], [true, true]);
    same("não envia", (await farol("submit")).clicked, false);
    await page.selectOption("#pcd", "Sim");
    await page.check('[name="termos"]');
    await page.evaluate(() => document.getElementById("vaga").addEventListener("submit", (e) => e.preventDefault()));
    await page.click('button[type="submit"]');
    const [{ snapshot }] = await sent("page:submit");
    same("a resposta sensível e o aceite não saem da página", snapshot.answers.map((a) => a.field.label), ["Nome", "Sobrenome", "E-mail"]);
    await close();
  },

  async "etapas: continua na tela seguinte, mesmo sem dados de contato"() {
    const { page, farol, sent, close } = await open("etapas");
    const form = await farol("scan");
    await farol("follow");
    await page.click("#avancar");
    await page.waitForFunction(() => globalThis.__sent.some((m) => m.type === "page:step"));
    same("sem preencher, o site não avança", await page.locator("#nome").count(), 1);
    await farol("fill", plan(form, { "Nome completo": "Ana Teste", "E-mail": "ana@example.com", "Telefone com DDD": { kind: "phone", values: ["11988880000"] }, Currículo: PDF }));
    await page.click("#avancar");
    await page.waitForSelector("#git");
    const next = await farol("scan");
    same("segunda etapa lida", next?.fields.map((f) => [f.label, f.type]), [["Link do GitHub", "TEXT"], ["Em que turno você estuda?", "SELECT"]]);
    same("as respostas da primeira foram guardadas", (await sent("page:step")).at(-1).snapshot.answers.length, 3);
    await close();
  },

  async "componente (shadow DOM): preenche sem fechar a janela"() {
    const { page, farol, close } = await open("componente");
    const form = await farol("scan");
    const filled = await farol("fill", plan(form, { "Seu nome completo": "Ana Teste", "Seu e-mail": "ana@example.com", Currículo: PDF }));
    same("campos lidos e preenchidos", [form.fields.length, states(filled)], [3, ["filled"]]);
    same("a janela continua aberta", await page.locator("#janela").count(), 1);
    same("sem nada para a pessoa, clica em Enviar", await farol("submit"), { clicked: true, reason: null });
    await page.waitForFunction(() => globalThis.__sent.some((m) => m.type === "page:confirmed"), null, { timeout: 8000 });
    check("confirmação reconhecida dentro do componente", true);
    await close();
  },

  async "envio em lote: só com tudo preenchido"() {
    const { farol, close } = await open("direto");
    const form = await farol("scan");
    await farol("fill", plan(form, { "Nome completo": "Ana Teste", "E-mail": "ana@example.com", Telefone: { kind: "phone", values: ["11988880000"] } }));
    same("falta o currículo", await farol("submit"), { clicked: false, reason: "missing" });
    await farol("fill", plan(form, { Currículo: PDF }));
    same("completo", (await farol("submit")).clicked, true);
    await close();
  },

  async "formulário embutido de outro sistema"() {
    const { page, farol, close } = await open("iframe");
    const frame = page.frames().find((f) => f.url().includes("quadro.exemplo.test"));
    await inject(frame);
    same("a página de fora não é o formulário", (await farol("look")).found, false);
    same("o de dentro é", (await frame.evaluate(() => globalThis.__farol.look())).found, true);
    await close();
  },

  async "cidade: só a da pessoa, nunca uma homônima"() {
    const BELO = { city: "Belo Horizonte", region: ["MG", "Minas Gerais"], country: ["Brasil", "Brazil", "BRA", "BR"] };
    const cases = [
      ["cidade com o nome do estado", SAO_PAULO, "São Paulo, SP, Brazil", ["São Paulo, Pariquera-Açu, São Paulo, BRA", "São Paulo, Navegantes, Santa Catarina, BRA", "São Paulo, BRA"], "São Paulo, BRA", false],
      ["estado por extenso", BELO, "Belo Horizonte, MG, Brazil", ["Belo Horizonte, Lavras, Minas Gerais, BRA", "Belo Horizonte, Cunhinga, Bié, AGO", "Belo Horizonte, State of Minas Gerais, Brazil"], "Belo Horizonte, State of Minas Gerais, Brazil", false],
      ["só homônimas: fica o texto, para conferir", SAO_PAULO, "São Paulo, SP, Brazil", ["São Paulo, Pariquera-Açu, São Paulo, BRA", "São Paulo de Olivença, Amazonas, BRA"], "São Paulo, SP, Brazil", true],
      ["sem o estado, única: escolhe e avisa", BELO, "Belo Horizonte, MG, Brazil", ["Belo Horizonte, Brazil"], "Belo Horizonte, Brazil", true],
    ];
    for (const [what, hints, value, cities, want, warns] of cases) {
      const { page, farol, close } = await open("lever", { cities });
      const form = await farol("scan");
      const { results } = await farol("fill", plan(form, { "Current location": { kind: "location", values: [value], hints } }));
      same(what, [await page.inputValue("#location-input"), Boolean(results[0].note)], [want, warns]);
      await close();
    }
  },
};

const wanted = process.argv[2]?.toLowerCase();
for (const [name, test] of Object.entries(tests)) {
  if (wanted && !name.toLowerCase().includes(wanted)) continue;
  console.log(`\n${name}`);
  try {
    await test();
  } catch (error) {
    check("terminou sem erro", false, String(error).slice(0, 600));
  }
}
await browser.close();
console.log(`\n${checks - failures} verificações certas, ${failures} falhas`);
process.exitCode = failures ? 1 : 0;
