// Build na Vercel: confere a configuração, aplica as migrações do banco (só em produção) e
// executa o build do Next.js. Usado pelo vercel.json ("buildCommand": "npm run vercel-build").
import "dotenv/config"; // .env local, se existir (na Vercel não existe); nunca sobrescreve variáveis já definidas
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { migrateDeploy, withConnectTimeout } from "./lib/migrate-deploy.mjs";

const require = createRequire(import.meta.url);
const target = process.env.VERCEL_ENV ?? "local";

function fail(message) {
  console.error(`\n[farol] Build interrompido: ${message}\n`);
  process.exit(1);
}

function run(script, args) {
  execFileSync(process.execPath, [require.resolve(script), ...args], { stdio: "inherit", env: process.env });
}

// Variáveis obrigatórias: sem elas o site até publicaria, mas toda página daria erro.
if (!process.env.DATABASE_URL) {
  fail(
    "DATABASE_URL não está definido. Conecte um banco Neon ao projeto (aba Storage da Vercel) " +
      "ou cadastre DATABASE_URL em Settings > Environment Variables.",
  );
}
const masterKey = process.env.MASTER_KEY ?? "";
if (Buffer.from(masterKey, "base64").length !== 32) {
  fail(
    "MASTER_KEY ausente ou inválida (precisa ter 32 bytes em base64). Gere uma chave e cadastre em " +
      "Settings > Environment Variables. Guarde uma cópia: sem ela, os dados criptografados não podem ser lidos.",
  );
}
const invite = (process.env.INVITE_CODE ?? "").trim();
if (invite && invite.length < 12) fail("INVITE_CODE precisa ter pelo menos 12 caracteres.");

if (target === "production") {
  // Migrações só em produção: as prévias (outros ramos) usam o mesmo banco por padrão e não
  // devem alterá-lo. A CLI usa DATABASE_URL_UNPOOLED (conexão direta) quando existir.
  console.log("[farol] Aplicando migrações do banco (prisma migrate deploy)...");
  const env = { ...process.env, DATABASE_URL_UNPOOLED: withConnectTimeout(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL) };
  const applied = await migrateDeploy({
    run: () => {
      const r = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], { encoding: "utf8", env });
      process.stdout.write(r.stdout ?? "");
      process.stderr.write(r.stderr ?? "");
      return { status: r.status, output: `${r.stdout ?? ""}\n${r.stderr ?? ""}` };
    },
    wait,
    log: (message) => console.log(`[farol] ${message}`),
  });
  if (!applied) fail("as migrações do banco não foram aplicadas. O motivo está logo acima.");
} else {
  console.log(`[farol] Ambiente "${target}": migrações não são aplicadas neste build (só em produção).`);
}

run("next/dist/bin/next", ["build"]);
