import { mkdirSync } from "node:fs";
import path from "node:path";
import { openQueries } from "./database.mjs";
import { ROOT, runCommand } from "./environment.mjs";

/** Um roteiro no navegador: abre as telas como a pessoa, passo a passo, e anota o que deu errado. */

export const SIZES = {
  desktop: { label: "computador", viewport: { width: 1440, height: 900 } },
  mobile: { label: "celular", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

/**
 * Como todo navegador da suíte abre. Sem um idioma em UTF-8, o Chromium do Linux troca por "download" o nome de arquivo
 * com acento. E o Ctrl+C é de run.mjs: o Playwright encerraria o comando antes de ele apagar os bancos.
 */
export const LAUNCH = { env: { ...process.env, LC_ALL: "C.UTF-8" }, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false };

/** A área de transferência é uma só para todos os roteiros ao mesmo tempo: cada página guarda o que copiou. */
const keepCopied = () => navigator.clipboard && (navigator.clipboard.writeText = async (text) => void (globalThis.copiedText = text));

/** Compara valores simples, como ficariam num JSON. */
export function equal(actual, wanted, what = "valor") {
  const [got, expected] = [JSON.stringify(actual), JSON.stringify(wanted)];
  if (got !== expected) throw new Error(`${what}: esperado ${expected}, veio ${got}`);
}

/** Espera o que não aparece na tela, como um aviso que sai do servidor: repete a leitura até ela valer. */
async function until(read, what) {
  for (const end = Date.now() + 15_000; ; await new Promise((resolve) => setTimeout(resolve, 200))) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what}: não aconteceu em 15 segundos`);
  }
}

/** A mensagem do Playwright sem as cores e só com o começo. */
const short = (text) => text.replace(/\u001b\[\d+m/g, "").split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 6).join(" / ").slice(0, 600);

export async function runScenario(scenario, { browser, size, farol, databaseUrl, world, folder, photos }) {
  const mobile = size === "mobile";
  const { label: _label, ...device } = SIZES[size];
  const { base } = farol;
  const { db, close: closeQueries } = openQueries(databaseUrl);
  const services = async (command, input = {}) => {
    const res = await fetch(`${farol.services}/control/${command}`, { method: "POST", body: JSON.stringify(input) });
    const answer = await res.json();
    if (!res.ok) throw new Error(`Serviços de mentira, ${command}: ${answer.error}`);
    return answer;
  };

  let passed = 0;
  const failures = [];
  const contexts = [];
  /** O que o navegador reclamou no passo atual, e o que o roteiro avisou que ia acontecer. */
  let problems = [];
  let allowed = [];
  const complain = (text) => problems.push(text.slice(0, 400));

  /** Prazos, reclamações e fechamento de uma janela. */
  function watch(context) {
    contexts.push(context);
    context.setDefaultTimeout(10_000);
    context.setDefaultNavigationTimeout(30_000);
    context.on("weberror", (e) => complain(`erro na página: ${e.error().message}`));
    // "Failed to load resource" não diz qual: o endereço vem à parte.
    context.on("console", (m) => ["error", "warning"].includes(m.type()) && complain(`${m.type()} no console: ${m.text()}${/^Failed to load/.test(m.text()) ? ` ${m.location().url}` : ""}`));
    context.on("response", (r) => r.status() >= 400 && complain(`${r.status()} em ${r.url().replace(base, "")}`));
    return context;
  }

  /** Uma janela com a sessão de uma conta (ana, caio) ou de ninguém. */
  async function openAs(account, options = {}) {
    const context = watch(await browser.newContext({ ...device, locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...options }));
    await context.addInitScript(keepCopied);
    if (account) await context.addCookies([{ name: "__Host-farol_session", value: world[account].session, domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage();
    /** Um texto vale pelo que está à vista: o do menu recolhido não conta. */
    const find = (target) => (typeof target === "string" || target instanceof RegExp ? page.getByText(target).filter({ visible: true }).first() : target);
    return {
      context,
      page,
      button: (name, options) => page.getByRole("button", { name, ...options }),
      go: (to) => page.goto(base + to, { waitUntil: "networkidle" }),
      /** Faz o que manda algo ao servidor (um botão, um arraste) e espera a resposta inteira. */
      async answered(act) {
        const [response] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), act()]);
        await response.finished();
      },
      see: (target) => find(target).waitFor(),
      gone: (target) => find(target).waitFor({ state: "hidden" }),
      /** O último texto que a página copiou. */
      copied: () => page.evaluate(() => globalThis.copiedText),
      /** A tela cabe na largura do aparelho; com --fotos, guarda uma imagem dela. */
      async screen(name, fullPage = true) {
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (extra > 0) throw new Error(`a tela “${name}” passa ${extra}px da largura`);
        if (photos) await page.screenshot({ path: path.join(folder, `${name}.png`), fullPage });
      },
    };
  }

  mkdirSync(folder, { recursive: true });
  const main = await openAs(scenario.as === undefined ? "ana" : scenario.as);
  /** Uma imagem das páginas abertas, da mais nova para a mais antiga. */
  const takePictures = async (name) => {
    const pages = contexts.flatMap((c) => c.pages()).reverse().slice(0, 3);
    const files = pages.map((page, i) => ({ page, file: path.join(folder, `${name}${"abc"[i]}.png`) }));
    const saved = await Promise.all(files.map(({ page, file }) => page.screenshot({ path: file, fullPage: true, timeout: 5000 }).then(() => path.relative(ROOT, file), () => null)));
    return saved.filter(Boolean);
  };
  /** Um passo falha se algo esperado não acontecer ou se o navegador reclamar. Devolve se deu certo. */
  const step = async (title, act) => {
    // Quando um passo continua o anterior, os que vêm depois de uma falha só gastariam tempo.
    if (scenario.linked && failures.length) return false;
    problems = [];
    allowed = [];
    try {
      await act();
      const unforeseen = problems.filter((p) => !allowed.some((pattern) => pattern.test(p)));
      if (unforeseen.length) throw new Error(unforeseen.join(" | "));
      passed++;
      return true;
    } catch (err) {
      failures.push({ step: title, message: short(err.message), pictures: err.pictures ?? (await takePictures(`falha-${failures.length + 1}`)) });
      return false;
    }
  };

  try {
    await scenario.run({ ...main, step, equal, until, openAs, watch, complain, services, prepare: (name, input) => services("prepare", { name, ...input }), expected: (pattern) => allowed.push(pattern), command: (script, args, env) => runCommand(databaseUrl, script, args, env), base, db, farol, folder, mobile, size, world });
    await step("nada além da internet gravada", async () => equal((await services("state")).unknown, [], "endereços sem resposta gravada"));
  } catch (err) {
    failures.push({ step: "fora dos passos", message: short(err.stack ?? err.message), pictures: await takePictures("falha-geral") });
  }
  await Promise.all([...contexts.map((c) => c.close().catch(() => undefined)), closeQueries()]);
  return { passed, failures };
}
