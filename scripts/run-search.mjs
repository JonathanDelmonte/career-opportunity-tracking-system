// Roda uma rodada do agendador de buscas no servidor local (ou em outro endereço), como a Vercel
// faz a cada 30 minutos. Uso: npm run search:tick  [-- --url https://seu-endereco]
// Requer o servidor ligado (npm run dev ou npm start) e CRON_SECRET definido no .env.
import http from "node:http";
import https from "node:https";
import { json } from "node:stream/consumers";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { url: { type: "string" } } });
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("Defina CRON_SECRET no .env (gere com: npm run keys:generate).");
  process.exit(1);
}
const url = new URL("/api/v1/tarefas/busca", values.url ?? process.env.APP_URL ?? "http://localhost:3000");
// Com um modelo de IA local, a rodada pode passar dos 5 minutos em que o fetch do Node desiste de esperar.
const request = (url.protocol === "https:" ? https : http).request(url, { method: "POST", headers: { authorization: `Bearer ${secret}` } }, async (res) => {
  console.log(JSON.stringify(await json(res).catch(() => ({})), null, 2));
  process.exit(res.statusCode === 200 ? 0 : 1);
});
request.on("error", (err) => {
  console.error(`Não foi possível chamar ${url.origin}: ${err.message}`);
  process.exit(1);
});
request.end();
