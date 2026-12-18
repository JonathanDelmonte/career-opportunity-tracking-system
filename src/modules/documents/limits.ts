import { env } from "@/lib/env";

const MB = 1024 * 1024;

/**
 * Tamanho máximo por arquivo enviado. Na Vercel, o corpo de cada requisição e de cada resposta de
 * função é limitado a 4,5 MB, então o limite cai para 4 MB (o download também precisa caber).
 */
export function maxUploadBytes(): number {
  return (env().ON_VERCEL ? 4 : 10) * MB;
}

/**
 * Espaço de arquivos por conta. É menor quando os arquivos ficam no próprio banco, porque o plano
 * gratuito do Neon tem 1 GB por projeto, somando dados e arquivos.
 */
export function storageQuotaBytes(): number {
  return (env().STORAGE_DRIVER === "database" ? 100 : 500) * MB;
}

/** Rótulo em megabytes inteiros, como "4 MB". */
export function megabytesLabel(bytes: number): string {
  return `${Math.round(bytes / MB)} MB`;
}
