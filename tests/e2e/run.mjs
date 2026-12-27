/**
 * Testes de tela: um navegador de verdade usando o Farol compilado, com banco, serviços e internet de mentira.
 *
 *   npm run test:e2e                     tudo, no tamanho de computador e no de celular
 *   npm run test:e2e -- agenda gmail     só os roteiros com estes nomes
 *   npm run test:e2e -- --celular        só no tamanho de celular (ou --computador)
 *   npm run test:e2e -- --fotos          guarda uma imagem de cada tela em test-results/e2e
 *   npm run test:e2e -- --raias=2        quantos roteiros ao mesmo tempo
 *
 * Precisa do PostgreSQL dos testes de integração e do Playwright. O que cada parte faz: docs/09-operacao.md.
 */
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { loadPlaywright } from "../playwright.mjs";
import { day } from "./dates.ts";
import { LAUNCH, runScenario, SIZES } from "./support/browser.mjs";
import { openDatabases } from "./support/database.mjs";
import { ensureBuild, migrate, OUT, seedWorld, startFarol, stopAll } from "./support/environment.mjs";

/** Um roteiro que trava não segura os outros. */
const LIMIT_MS = 4 * 60_000;
const FOLDER = new URL("./scenarios/", import.meta.url);

function readOptions(args) {
  const options = { names: [], sizes: Object.keys(SIZES), photos: false, lanes: Math.max(1, Math.min(4, availableParallelism() - 1)) };
  for (const arg of args) {
    const lanes = /^--raias=([1-9]\d?)$/.exec(arg);
    if (arg === "--celular") options.sizes = ["mobile"];
    else if (arg === "--computador") options.sizes = ["desktop"];
    else if (arg === "--fotos") options.photos = true;
    else if (lanes) options.lanes = Number(lanes[1]);
    else if (arg.startsWith("-")) throw new Error(`Opção desconhecida: ${arg}. Valem --celular, --computador, --fotos e --raias=2.`);
    else options.names.push(arg.toLowerCase());
  }
  return options;
}

/**
 * Além de `run`, um roteiro pode exportar:
 *
 *   as           quem está usando: "ana" (o padrão), "caio" (menor de idade) ou null (sem entrar)
 *   linked       true se cada passo continua o anterior: depois de uma falha, os outros nem rodam
 *   sizes        ["desktop"] ou ["mobile"], se só um dos tamanhos faz sentido
 *   env          o que muda na instalação, como { INVITE_CODE: "…" }
 *   fullBrowser  true se precisa do Chromium completo (avisos do sistema)
 *   weight       maior para os demorados, que começam antes
 */
async function readJobs({ names, sizes }) {
  const all = readdirSync(FOLDER).filter((f) => f.endsWith(".mjs")).map((f) => f.slice(0, -4));
  const lost = names.filter((n) => !all.some((name) => name.includes(n)));
  if (lost.length) throw new Error(`Nenhum roteiro com “${lost.join("”, “")}”. Existem: ${all.join(", ")}.`);
  const jobs = [];
  for (const name of all.filter((n) => !names.length || names.some((part) => n.includes(part)))) {
    const scenario = await import(new URL(`${name}.mjs`, FOLDER));
    for (const size of sizes) if (!scenario.sizes || scenario.sizes.includes(size)) jobs.push({ name, size, scenario });
  }
  // Os mais demorados primeiro: assim, nenhuma raia fica sozinha no fim.
  return jobs.sort((a, b) => (b.scenario.weight ?? 1) - (a.scenario.weight ?? 1));
}

const seconds = (since) => `${Math.round((Date.now() - since) / 1000)} s`;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

async function main() {
  const options = readOptions(process.argv.slice(2));
  const jobs = await readJobs(options);
  const { chromium } = loadPlaywright();

  const [started, today] = [Date.now(), day()];
  // Antes de mexer na pasta dos resultados: se já houver uma execução, ela para aqui, e a pasta é da outra.
  const databases = await openDatabases();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const browsers = {};
  /** O Chromium completo só abre para quem precisa dele (avisos do sistema). */
  const browserFor = (scenario) => (browsers[scenario.fullBrowser ? "full" : "light"] ??= chromium.launch(scenario.fullBrowser ? { ...LAUNCH, channel: "chromium" } : LAUNCH));
  let closing;
  const close = () =>
    (closing ??= (async () => {
      await Promise.all(Object.values(browsers).map((b) => b.then((open) => open.close()).catch(() => undefined)));
      await stopAll();
      await databases.close();
    })());
  let interrupted = false;
  const interrupt = () => {
    // O npm repassa o Ctrl+C, que chega duas vezes.
    if (interrupted) return;
    interrupted = true;
    console.log("\nInterrompido. Fechando os servidores e apagando os bancos de teste…");
    setTimeout(() => process.exit(130), 20_000);
    void close().finally(() => process.exit(130));
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, interrupt);

  try {
    const template = await databases.template();
    await migrate(template);
    const [, world] = await Promise.all([ensureBuild(template), seedWorld(template)]);
    console.log(`Farol compilado e mundo fictício prontos em ${seconds(started)}. ${count(jobs.length, "roteiro", "roteiros")}, ${options.lanes} por vez.\n`);

    const queue = [...jobs];
    const results = [];
    const lane = async (number) => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const since = Date.now();
        const result = await runJob(job, number).catch((err) => ({ passed: 0, failures: [{ step: "antes de começar", message: err.message, pictures: [] }] }));
        if (interrupted) return;
        results.push(result);
        const bad = result.failures.length;
        console.log(`${bad ? "✗" : "✓"} ${job.name} · ${SIZES[job.size].label}: ${result.passed} ok${bad ? `, ${count(bad, "falha", "falhas")}` : ""} (${seconds(since)})`);
        for (const f of result.failures) console.log([`    ${f.step}: ${f.message}`, ...f.pictures].join("\n      "));
      }
    };
    const runJob = async ({ name, size, scenario }, number) => {
      const folder = path.join(OUT, `${name}-${SIZES[size].label}`);
      const databaseUrl = await databases.copy(number);
      const farol = await startFarol(databaseUrl, folder, scenario.env);
      let timer;
      const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`passou de ${LIMIT_MS / 60_000} minutos`)), LIMIT_MS)));
      try {
        return await Promise.race([runScenario(scenario, { browser: await browserFor(scenario), size, farol, databaseUrl, world, folder, photos: options.photos }), late]);
      } finally {
        clearTimeout(timer);
        await farol.stop();
      }
    };
    await Promise.all(Array.from({ length: Math.min(options.lanes, jobs.length) }, (_, i) => lane(i + 1)));
    if (interrupted) return 130;

    const passed = results.reduce((n, r) => n + r.passed, 0);
    const failed = results.reduce((n, r) => n + r.failures.length, 0);
    console.log(`\n${count(passed, "verificação passou", "verificações passaram")}, ${count(failed, "falhou", "falharam")} (${seconds(started)}).`);
    if (failed && day() !== today) console.log("Passou da meia-noite de Brasília no meio da execução: o Farol já está no dia seguinte ao dos dados fictícios. Rode de novo antes de procurar o erro.");
    return failed ? 1 : 0;
  } catch (err) {
    if (interrupted) return 130;
    throw err;
  } finally {
    await close();
  }
}

process.exitCode = await main().catch((err) => (console.error(err.message), 1));
