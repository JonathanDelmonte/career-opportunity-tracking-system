import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { assertTestDatabaseUrl, TEST_DATABASE_URL } from "../test-env";

/**
 * Executado uma vez antes dos testes de integração: aplica as migrações no banco de testes,
 * para que o esquema esteja sempre igual ao do código.
 */
export default function setup() {
  assertTestDatabaseUrl(TEST_DATABASE_URL);
  const require = createRequire(import.meta.url);
  const prismaCli = require.resolve("prisma/build/index.js");
  try {
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
      // As duas variáveis: a CLI prefere DATABASE_URL_UNPOOLED, e um valor vindo do ambiente ou do
      // .env nunca pode desviar as migrações de teste para outro banco.
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, DATABASE_URL_UNPOOLED: TEST_DATABASE_URL },
      stdio: "pipe",
    });
  } catch (err) {
    const output = err instanceof Error && "stderr" in err ? String((err as { stderr: unknown }).stderr) : String(err);
    throw new Error(
      "Não foi possível preparar o banco de testes. Os testes de integração precisam de um PostgreSQL " +
        "acessível em TEST_DATABASE_URL (padrão: banco farol_test local).\n" +
        output,
    );
  }
}
