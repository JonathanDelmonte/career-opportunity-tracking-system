import { z } from "zod";

const boolish = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatório"),
  MASTER_KEY: z
    .string()
    .min(1, "MASTER_KEY é obrigatório (gere com npm run keys:generate)")
    .refine((v) => Buffer.from(v, "base64").length === 32, "MASTER_KEY deve ter 32 bytes em base64"),
  MASTER_KEY_PREVIOUS: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine((v) => !v || Buffer.from(v, "base64").length === 32, "MASTER_KEY_PREVIOUS deve ter 32 bytes em base64"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  ALLOW_REGISTRATION: boolish,
  STORAGE_DIR: z.string().default("./storage"),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

/** Lê e valida as variáveis de ambiente sob demanda (não no import, para não quebrar o build). */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  • ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Configuração de ambiente inválida:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Apenas para testes. */
export function resetEnvCache() {
  cached = null;
}
