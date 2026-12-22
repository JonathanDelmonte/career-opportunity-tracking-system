/**
 * Recriptografa os dados com a MASTER_KEY atual, depois de uma troca de chave.
 *
 * Passo a passo (detalhes em docs/04-seguranca-e-lgpd.md):
 *   1. npm run keys:generate                     → nova chave
 *   2. .env: MASTER_KEY_PREVIOUS = chave antiga; MASTER_KEY = chave nova; reinicie a aplicação
 *   3. npm run keys:rotate -- --dry-run          → mostra o que falta
 *   4. npm run keys:rotate                       → recriptografa
 *   5. Com o relatório sem pendências, remova MASTER_KEY_PREVIOUS e reinicie
 */
import { parseArgs } from "node:util";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { reencryptWithCurrentKey } from "@/modules/platform/key-rotation";

const HELP = `Uso: npm run keys:rotate -- [--dry-run]

Recriptografa com a MASTER_KEY atual tudo o que ainda estiver com a chave anterior
(MASTER_KEY_PREVIOUS): dados pessoais, segredos do autenticador, chaves de API, endereços de
agendas .ics, respostas e mensagens das candidaturas e arquivos.

  --dry-run   só verifica e mostra o relatório, sem gravar nada
  --help      mostra esta ajuda`;

async function main() {
  const { values } = parseArgs({
    options: { "dry-run": { type: "boolean", default: false }, help: { type: "boolean", default: false } },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }
  if (!env().MASTER_KEY_PREVIOUS) {
    console.log("MASTER_KEY_PREVIOUS não está definida: a verificação abaixo apenas confirma que tudo usa a chave atual.");
  }
  const dryRun = values["dry-run"] ?? false;
  const r = await reencryptWithCurrentKey({ dryRun });

  console.log(dryRun ? "\nSimulação (nada foi gravado)" : "\nRecriptografia concluída");
  console.log(`  Campos no banco: ${r.fields.total} · com a chave anterior: ${r.fields.pending} · recriptografados: ${r.fields.reencrypted}`);
  console.log(`  Arquivos:        ${r.files.total} · com a chave anterior: ${r.files.pending} · recriptografados: ${r.files.reencrypted}`);
  if (r.files.failed.length) console.log(`  Arquivos com erro (${r.files.failed.length}): ${r.files.failed.join(", ")}`);
  if (r.legacyRecoveryCodeAccounts) {
    console.log(
      `  Atenção: ${r.legacyRecoveryCodeAccounts} conta(s) com códigos de recuperação do formato antigo. ` +
        "Peça que desativem e ativem de novo a verificação em duas etapas antes de remover MASTER_KEY_PREVIOUS.",
    );
  }

  const remaining = r.fields.pending - r.fields.reencrypted + (r.files.pending - r.files.reencrypted);
  const clean = remaining === 0 && r.files.failed.length === 0 && r.legacyRecoveryCodeAccounts === 0;
  if (clean && !dryRun) console.log("\nTudo usa a chave atual. Já é seguro remover MASTER_KEY_PREVIOUS e reiniciar a aplicação.");
  if (!clean) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error("Falha na rotação:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
