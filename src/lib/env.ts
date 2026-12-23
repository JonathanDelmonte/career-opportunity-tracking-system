import { z } from "zod";

const boolish = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const optionalText = z
  .string()
  .optional()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatório"),
  MASTER_KEY: z
    .string()
    .min(1, "MASTER_KEY é obrigatório (gere com npm run keys:generate)")
    .refine((v) => Buffer.from(v, "base64").length === 32, "MASTER_KEY deve ter 32 bytes em base64"),
  MASTER_KEY_PREVIOUS: optionalText.refine(
    (v) => !v || Buffer.from(v, "base64").length === 32,
    "MASTER_KEY_PREVIOUS deve ter 32 bytes em base64",
  ),
  APP_URL: optionalText.pipe(z.string().url().optional()),
  ALLOW_REGISTRATION: boolish,
  INVITE_CODE: optionalText.refine((v) => !v || v.length >= 12, "INVITE_CODE precisa ter pelo menos 12 caracteres"),
  STORAGE_DRIVER: optionalText.pipe(z.enum(["local", "database"]).optional()),
  // Segredo do agendador de buscas (Vercel Schedules envia "Authorization: Bearer <CRON_SECRET>").
  CRON_SECRET: optionalText.refine((v) => !v || v.length >= 16, "CRON_SECRET precisa ter pelo menos 16 caracteres"),
  // Token pessoal do GitHub, sem nenhuma permissão: só aumenta o limite de leitura das comunidades de vagas.
  GITHUB_TOKEN: optionalText,
  // Endereços alternativos das APIs de IA (proxy da empresa ou servidor de testes). Vazio = endereço oficial.
  AI_ANTHROPIC_BASE_URL: optionalText.pipe(z.string().url().optional()),
  AI_OPENAI_BASE_URL: optionalText.pipe(z.string().url().optional()),
  AI_GROQ_BASE_URL: optionalText.pipe(z.string().url().optional()),
  AI_OPENROUTER_BASE_URL: optionalText.pipe(z.string().url().optional()),
  AI_CLOUDFLARE_BASE_URL: optionalText.pipe(z.string().url().optional()),
  AI_VERCEL_BASE_URL: optionalText.pipe(z.string().url().optional()),
  // Endereços internos (host:porta, separados por vírgula) em que o Farol pode chamar um modelo de IA próprio,
  // como o Ollama no mesmo computador: "localhost:11434". Vazio = só endereços públicos com HTTPS.
  AI_LOCAL_HOSTS: optionalText.transform((v) => (v ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean)),
  // Aplicativos de login desta instalação, para gravar no Google Agenda e no Outlook. Sem eles, cada pessoa cadastra o seu na tela.
  GOOGLE_CLIENT_ID: optionalText,
  GOOGLE_CLIENT_SECRET: optionalText,
  MICROSOFT_CLIENT_ID: optionalText,
  MICROSOFT_CLIENT_SECRET: optionalText,
  // Servidor de testes no lugar do Google e da Microsoft (login e calendário). Vazio = endereços oficiais.
  GOOGLE_API_URL: optionalText.pipe(z.string().url().optional()),
  MICROSOFT_API_URL: optionalText.pipe(z.string().url().optional()),
  // Outro serviço de entrega de avisos no navegador (UnifiedPush próprio ou servidor de testes), além dos conhecidos.
  PUSH_EXTRA_ORIGIN: optionalText.pipe(z.string().url().optional()),
  // Servidor próprio da API de bots do Telegram (ou de testes). Vazio = api.telegram.org.
  TELEGRAM_API_URL: optionalText.pipe(z.string().url().optional()),
  STORAGE_DIR: z.string().default("./storage"),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

type ParsedEnv = z.infer<typeof schema>;

export type StorageDriverName = "local" | "database";

export type Env = Omit<ParsedEnv, "APP_URL" | "STORAGE_DRIVER"> & {
  /** URL pública; na Vercel, se não for definida, vem do domínio de produção do projeto. */
  APP_URL: string;
  /** "database" na Vercel (sem disco permanente), "local" nos demais casos, salvo configuração explícita. */
  STORAGE_DRIVER: StorageDriverName;
  /** Executando na Vercel (variável de sistema VERCEL). */
  ON_VERCEL: boolean;
};

/** URL pública padrão: domínio de produção da Vercel, quando houver; senão, o endereço local. */
export function defaultAppUrl(source: Record<string, string | undefined>): string {
  const host = source.VERCEL_PROJECT_PRODUCTION_URL || source.VERCEL_URL;
  return host ? `https://${host}` : "http://localhost:3000";
}

let cached: Env | null = null;

/** Lê e valida as variáveis de ambiente sob demanda (não no import, para não quebrar o build). */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  • ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Configuração de ambiente inválida:\n${issues}`);
  }
  const onVercel = Boolean(process.env.VERCEL);
  cached = {
    ...parsed.data,
    APP_URL: parsed.data.APP_URL ?? defaultAppUrl(process.env),
    STORAGE_DRIVER: parsed.data.STORAGE_DRIVER ?? (onVercel ? "database" : "local"),
    ON_VERCEL: onVercel,
  };
  return cached;
}

/** Apenas para testes. */
export function resetEnvCache() {
  cached = null;
}
