/**
 * Redefine o acesso de uma conta pela linha de comando: nova senha e/ou desativação da
 * verificação em duas etapas. Para quem esqueceu a senha ou perdeu o celular e os códigos de
 * recuperação — a plataforma ainda não envia e-mails de recuperação.
 *
 *   npm run user:reset -- --email pessoa@exemplo.com --password
 *   npm run user:reset -- --email pessoa@exemplo.com --disable-2fa
 *
 * Todas as sessões da conta são encerradas, a ação fica na auditoria e a pessoa é avisada.
 */
import { parseArgs } from "node:util";
import { prisma } from "@/lib/db";
import { adminResetAccess } from "@/modules/auth/service";
import { readNewPassword } from "./lib/terminal";

const HELP = `Uso: npm run user:reset -- --email <e-mail> [--password] [--disable-2fa]

  --email        e-mail de login da conta
  --password     define uma nova senha (pedida no terminal ou lida de FAROL_NEW_PASSWORD)
  --disable-2fa  desativa a verificação em duas etapas (a pessoa configura de novo depois)

Informe ao menos uma das opções. Todas as sessões da conta são encerradas.`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      password: { type: "boolean", default: false },
      "disable-2fa": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });
  const disableTwoFactor = values["disable-2fa"] ?? false;
  if (values.help || !values.email || (!values.password && !disableTwoFactor)) {
    console.log(HELP);
    return values.help ? 0 : 1;
  }

  const password = values.password ? await readNewPassword("Nova senha: ") : undefined;
  const result = await adminResetAccess(
    { email: values.email, password, disableTwoFactor },
    { ipAddress: null, userAgent: "farol-cli/user:reset" },
  );
  if (!result.ok) {
    console.error(`Não foi possível redefinir o acesso: ${result.error}`);
    return 1;
  }
  const done = [password ? "senha trocada" : null, result.twoFactorDisabled ? "verificação em duas etapas desativada" : null].filter(Boolean);
  console.log(`Acesso redefinido (${done.join(", ") || "nenhuma verificação em duas etapas estava ativa"}). Sessões encerradas: ${result.revokedSessions}.`);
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
