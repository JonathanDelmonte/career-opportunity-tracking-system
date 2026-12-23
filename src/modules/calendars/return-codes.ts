/** Como terminou a volta do login, para a tela explicar. Vai no endereço como código, nunca como texto. */
export const RETURN_CODES = ["conectada", "negada", "vencida", "permissao", "aplicativo", "recusada", "falhou"] as const;
export type ReturnCode = (typeof RETURN_CODES)[number];
export const isReturnCode = (v: unknown): v is ReturnCode => typeof v === "string" && (RETURN_CODES as readonly string[]).includes(v);
