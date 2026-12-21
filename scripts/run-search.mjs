// Roda uma rodada do agendador de buscas no servidor local (ou em outro endereço), como a Vercel
// faz a cada 30 minutos. Uso: npm run search:tick  [-- --url https://seu-endereco]
// Requer o servidor ligado (npm run dev ou npm start) e CRON_SECRET definido no .env.
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { url: { type: "string" } } });
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("Defina CRON_SECRET no .env (gere com: npm run keys:generate).");
  process.exit(1);
}
const base = (values.url ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const res = await fetch(`${base}/api/v1/tarefas/busca`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
const body = await res.json().catch(() => ({}));
console.log(JSON.stringify(body, null, 2));
process.exit(res.ok ? 0 : 1);
