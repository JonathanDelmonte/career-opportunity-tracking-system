/**
 * Cria uma conta pela linha de comando — útil quando o cadastro público está fechado
 * (ALLOW_REGISTRATION=false) e o administrador quer convidar alguém da família/equipe.
 *
 *   npm run user:create -- --email pessoa@exemplo.com --name "Nome Sobrenome" [--admin]
 *
 * A senha é pedida no terminal, sem eco, e confirmada. Em automação ela pode vir da variável
 * FAROL_NEW_PASSWORD — nunca como argumento, para não ficar no histórico do shell nem na lista
 * de processos.
 *
 * O aceite da política de privacidade não é registrado aqui: a pessoa aceita no primeiro acesso.
 * Se a conta for de um menor de idade, o perfil dele deve ser criado com a autorização do
 * responsável legal (ver docs e a tela de perfis).
 */
import { parseArgs } from "node:util";
import { prisma } from "@/lib/db";
import { createAccount } from "@/modules/auth/service";
import { readNewPassword } from "./lib/terminal";

const HELP = `Uso: npm run user:create -- --email <e-mail> --name "<nome>" [--admin]

  --email   e-mail de login da nova conta
  --name    nome da pessoa
  --admin   cria a conta como administradora da instalação

A senha é pedida no terminal (ou lida de FAROL_NEW_PASSWORD).`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      name: { type: "string" },
      admin: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });
  if (values.help || !values.email || !values.name) {
    console.log(HELP);
    return values.help ? 0 : 1;
  }

  const password = await readNewPassword("Senha da nova conta: ");
  const result = await createAccount(
    { name: values.name, email: values.email, password, admin: values.admin },
    { ipAddress: null, userAgent: "farol-cli/user:create" },
  );
  if (!result.ok) {
    console.error(`Não foi possível criar a conta: ${result.error}`);
    return 1;
  }
  console.log(`Conta criada (${result.role === "ADMIN" ? "administradora" : "usuária"}). No primeiro acesso a pessoa aceita a política de privacidade.`);
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
