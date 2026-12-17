// Gera uma chave mestra aleatória (32 bytes, base64) para MASTER_KEY.
import { randomBytes } from "node:crypto";
console.log(`MASTER_KEY=${randomBytes(32).toString("base64")}`);
