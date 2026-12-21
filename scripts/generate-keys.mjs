// Gera segredos aleatórios: a chave mestra (MASTER_KEY, 32 bytes em base64) e o segredo do
// agendador de buscas (CRON_SECRET). Copie as linhas para o .env ou para as variáveis da Vercel.
import { randomBytes } from "node:crypto";
console.log(`MASTER_KEY=${randomBytes(32).toString("base64")}`);
console.log(`CRON_SECRET=${randomBytes(24).toString("base64url")}`);
