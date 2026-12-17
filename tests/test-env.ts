/**
 * Banco usado pelos testes. Nunca aponte para o banco de uso real: os testes de integração
 * apagam todas as tabelas antes de cada caso.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://farol:farol_dev_password@localhost:5432/farol_test?schema=public";

/** Recusa qualquer banco cujo nome não contenha "test" (proteção contra apagar dados reais). */
export function assertTestDatabaseUrl(url: string | undefined): void {
  let name = "";
  try {
    name = decodeURIComponent(new URL(url ?? "").pathname.replace(/^\//, ""));
  } catch {
    // URL inválida: cai na recusa abaixo
  }
  if (!/test/i.test(name)) {
    throw new Error(
      `Recusado: os testes de integração só rodam em um banco cujo nome contenha "test" (recebido: "${name || "?"}"). ` +
        "Defina TEST_DATABASE_URL apontando para um banco exclusivo de testes.",
    );
  }
}
