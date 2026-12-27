import { execFile, spawn } from "node:child_process";
import { createWriteStream, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fakeAiEnv } from "../../fake-ai.ts";

/** Processos da suíte: o Farol compilado e os serviços de mentira, cada um com variáveis que não saem do .env da pessoa. */

export const ROOT = path.resolve(import.meta.dirname, "../../..");
export const OUT = path.join(ROOT, "test-results", "e2e");
const E2E = path.join(ROOT, "tests", "e2e");
const WORLD = path.join(OUT, "mundo.json");
const NEXT = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");

/** Chave e segredo fixos, só para estes testes: nunca use fora daqui. */
export const TEST_MASTER_KEY = "dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktdGVzdDE=";
export const TEST_CRON_SECRET = "segredo-do-agendador-de-teste";

/**
 * Variáveis de todos os processos. As do Farol começam vazias, e só o que está aqui vale: uma chave que
 * esteja no .env ou no terminal da pessoa nunca chega ao teste.
 */
function baseEnv(databaseUrl) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/^(https?_proxy|all_proxy|node_use_env_proxy|node_options|vercel.*)$/i.test(name)) delete env[name];
  for (const [, name] of readFileSync(path.join(ROOT, ".env.example"), "utf8").matchAll(/^([A-Z_]+)=/gm)) env[name] = "";
  return {
    ...env,
    TZ: "UTC",
    DATABASE_URL: databaseUrl,
    DATABASE_URL_UNPOOLED: databaseUrl,
    MASTER_KEY: TEST_MASTER_KEY,
    CRON_SECRET: TEST_CRON_SECRET,
    ALLOW_REGISTRATION: "true",
    STORAGE_DRIVER: "database",
    STORAGE_DIR: path.join(OUT, "arquivos"),
    SESSION_TTL_DAYS: "30",
    LOG_LEVEL: "warn",
  };
}

const used = new Set();
/** Uma porta livre, sem repetir as que outro roteiro acabou de pegar. */
export async function freePort() {
  for (;;) {
    const port = await new Promise((resolve, reject) => {
      const probe = createServer().once("error", reject);
      probe.listen(0, "127.0.0.1", () => {
        const { port: found } = probe.address();
        probe.close(() => resolve(found));
      });
    });
    if (used.has(port)) continue;
    used.add(port);
    return port;
  }
}

const running = new Set();
let ended = false;
function start(args, env, logFile) {
  if (ended) throw new Error("A suíte foi encerrada.");
  mkdirSync(path.dirname(logFile), { recursive: true });
  const log = createWriteStream(logFile);
  const child = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  child.done = new Promise((resolve) => child.once("close", (code) => (running.delete(child), log.end(() => resolve(code)))));
  running.add(child);
  return child;
}

export async function stop(child) {
  const force = setTimeout(() => child.kill("SIGKILL"), 5000);
  child.kill();
  await child.done;
  clearTimeout(force);
}
/** Para tudo e não deixa nada novo começar. */
export function stopAll() {
  ended = true;
  return Promise.all([...running].map(stop));
}

/** Roda um script e espera terminar; se falhar, o erro mostra o fim do que ele escreveu. */
export async function run(name, args, env) {
  const file = path.join(OUT, `${name}.log`);
  const code = await start(args, env, file).done;
  if (code !== 0) throw new Error(`${name} parou com erro (código ${code}):\n${readFileSync(file, "utf8").split("\n").slice(-30).join("\n")}`);
}

async function answering(url, child, what) {
  let over = false;
  void child.done.then(() => (over = true));
  for (const end = Date.now() + 60_000; Date.now() < end && !over; await new Promise((r) => setTimeout(r, 100))) if (await fetch(url).then((r) => r.ok, () => false)) return;
  throw new Error(`${what} não respondeu em ${url}`);
}

/** Um script em TypeScript que usa os módulos do Farol, como os testes de integração. */
const script = (file) => ["--import", "tsx", path.join(E2E, file)];
const scriptEnv = (databaseUrl) => ({ ...baseEnv(databaseUrl), NODE_ENV: "test", LOG_LEVEL: "error", TSX_TSCONFIG_PATH: path.join(E2E, "tsconfig.json"), E2E_WORLD: WORLD });

/** Quem fala com a internet fala com os serviços de mentira. */
const outsideEnv = (services) => ({
  NODE_OPTIONS: `--import ${pathToFileURL(path.join(E2E, "outside.mjs"))}`,
  E2E_SERVICES: services,
  PUSH_EXTRA_ORIGIN: services,
  TELEGRAM_API_URL: services,
  GOOGLE_API_URL: services,
  MICROSOFT_API_URL: services,
  ...fakeAiEnv(services),
});

/** Migrações do Prisma no banco da suíte. */
export const migrate = (databaseUrl) => run("migracoes", [path.join(ROOT, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"], baseEnv(databaseUrl));

/** Liga os serviços de mentira e os outros processos pedidos. Se algum não responder, para todos. */
async function startAll(databaseUrl, logs, others = () => []) {
  const [base, services] = [`http://localhost:${await freePort()}`, `http://127.0.0.1:${await freePort()}`];
  const parts = [
    { what: "Os serviços de mentira", url: `${services}/control/state`, child: start(script("services.ts"), { ...scriptEnv(databaseUrl), PORT: new URL(services).port, APP_URL: base }, path.join(logs, "servicos.log")) },
    ...others(base, services),
  ];
  const stopThem = () => Promise.all(parts.map((p) => stop(p.child)));
  try {
    await Promise.all(parts.map((p) => answering(p.url, p.child, p.what)));
  } catch (err) {
    await stopThem();
    throw new Error(`${err.message}\nVeja ${path.relative(ROOT, logs)}.`);
  }
  return { base, services, stop: stopThem };
}

/** Um comando do Farol no terminal (npm run user:create…), no banco do roteiro. Devolve o que ele escreveu. */
export const runCommand = (databaseUrl, script, args, env) =>
  new Promise((resolve, reject) =>
    execFile(process.execPath, ["--import", "tsx", path.join(ROOT, "scripts", script), ...args], { cwd: ROOT, env: { ...baseEnv(databaseUrl), ...env } }, (err, stdout, stderr) =>
      err ? reject(new Error(`${script}: ${stderr || err.message}`)) : resolve(stdout),
    ),
  );

/** O Farol compilado e os serviços de mentira, prontos para um roteiro. `env`: o que ele muda na instalação. */
export const startFarol = (databaseUrl, logs, env = {}) =>
  startAll(databaseUrl, logs, (base, services) => [
    {
      what: "O Farol",
      url: `${base}/api/health`,
      child: start([NEXT, "start", "-H", "127.0.0.1", "-p", new URL(base).port], { ...baseEnv(databaseUrl), ...outsideEnv(services), APP_URL: base, ...env }, path.join(logs, "servidor.log")),
    },
  ]);

/** Monta o mundo fictício (world/index.ts) e devolve o que os roteiros precisam saber dele. */
export async function seedWorld(databaseUrl) {
  const { services, stop: stopServices } = await startAll(databaseUrl, path.join(OUT, "mundo"));
  try {
    await run("mundo", script("world/index.ts"), { ...scriptEnv(databaseUrl), ...outsideEnv(services) });
    const { unknown } = await fetch(`${services}/control/state`).then((r) => r.json());
    if (unknown.length) throw new Error(`O mundo fictício pediu endereços sem resposta gravada (tests/e2e/web.ts):\n  ${unknown.join("\n  ")}`);
  } finally {
    await stopServices();
  }
  return JSON.parse(readFileSync(WORLD, "utf8"));
}

/** Data do arquivo mais novo de um caminho. */
function newest(target) {
  const info = statSync(target, { throwIfNoEntry: false });
  if (!info) return 0;
  return info.isDirectory() ? Math.max(0, ...readdirSync(target).map((name) => newest(path.join(target, name)))) : info.mtimeMs;
}

/** O build em .next serve enquanto for mais novo que o código. Vale a data do último arquivo que o Next escreve: um build interrompido não o tem. */
export async function ensureBuild(databaseUrl) {
  const built = newest(path.join(ROOT, ".next", "export-marker.json"));
  const sources = ["src", "public", "assets", "next.config.ts", "postcss.config.mjs", "tsconfig.json", "package-lock.json"].map((p) => newest(path.join(ROOT, p)));
  if (built > Math.max(...sources)) return false;
  await run("build", [NEXT, "build"], baseEnv(databaseUrl));
  return true;
}
