import pg from "pg";
import { TEST_DATABASE_URL } from "../../test-env.ts";

/**
 * Bancos da suíte. Um modelo é montado do zero, e cada roteiro recebe uma cópia só dele. Todos se chamam
 * farol_test_e2e…: são os únicos que a suíte cria e apaga.
 */

const NAME = "farol_test_e2e";
/** Impede duas execuções ao mesmo tempo no mesmo servidor de banco. */
const LOCK = 7_301_944;

const urlOf = (name) => Object.assign(new URL(TEST_DATABASE_URL), { pathname: `/${name}` }).href;
const connect = async (url) => {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await client.connect();
  return client;
};

export async function openDatabases() {
  let admin;
  try {
    // Só para mandar os comandos: o banco de TEST_DATABASE_URL não é alterado e pode nem existir.
    admin = await connect(TEST_DATABASE_URL).catch((err) => (err.code === "3D000" ? connect(urlOf("postgres")) : Promise.reject(err)));
  } catch (err) {
    throw new Error(`Sem conexão com o PostgreSQL dos testes (TEST_DATABASE_URL): ${err.message || err.code}`);
  }
  // Avisos que chegam depois de fechar um banco não derrubam a suíte.
  admin.on("error", () => undefined);
  const { rows } = await admin.query("SELECT pg_try_advisory_lock($1) AS mine, (SELECT rolcreatedb OR rolsuper FROM pg_roles WHERE rolname = current_user) AS can, current_user AS role", [LOCK]);
  const refusal = !rows[0].mine
    ? "Os testes de tela já estão rodando neste servidor de banco. Espere terminarem."
    : !rows[0].can && `O usuário do banco não pode criar bancos. Uma vez só, como administrador do PostgreSQL:\n  ALTER ROLE "${rows[0].role}" CREATEDB;`;
  if (refusal) {
    await admin.end();
    throw new Error(refusal);
  }

  // Um trabalho por vez: a conexão é uma só, e o fim espera a cópia que estiver no meio.
  let queue = Promise.resolve();
  const inTurn = (work) => (queue = queue.catch(() => undefined).then(work));
  const names = new Set();
  const drop = (name) => admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  const create = async (name, template) => {
    await inTurn(async () => {
      names.add(name);
      await drop(name);
      await admin.query(`CREATE DATABASE "${name}"${template ? ` TEMPLATE "${template}"` : ""}`);
    });
    return urlOf(name);
  };
  return {
    template: () => create(NAME),
    copy: (lane) => create(`${NAME}_${lane}`, NAME),
    close: () =>
      inTurn(async () => {
        for (const name of names) await drop(name).catch(() => undefined);
        await admin.end();
      }),
  };
}

/** Consultas de um roteiro ao banco dele: db("select …", valor, valor) devolve as linhas. */
export function openQueries(url) {
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  pool.on("error", () => undefined);
  const db = async (sql, ...values) => (await pool.query(sql, values)).rows;
  return { db, close: () => pool.end() };
}
