import { z } from "zod";

// Mensagens de validação em português.
z.config(z.locales.ptBR());

export type FieldErrors = Record<string, string[]>;

export type FormState<T = unknown> =
  | {
      ok: boolean;
      message?: string;
      fieldErrors?: FieldErrors;
      data?: T;
      /** valores enviados, devolvidos em caso de erro para repopular o formulário */
      values?: Record<string, unknown>;
      /** muda a cada envio para permitir reset de formulários no cliente */
      nonce?: number;
    }
  | undefined;

export function fieldErrorsFrom(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

export function invalid(
  error: z.ZodError,
  message = "Revise os campos destacados.",
  values?: Record<string, unknown>,
): FormState<never> {
  return { ok: false, message, fieldErrors: fieldErrorsFrom(error), values, nonce: Date.now() };
}

export function fail(message: string, fieldErrors?: FieldErrors, values?: Record<string, unknown>): FormState<never> {
  return { ok: false, message, fieldErrors, values, nonce: Date.now() };
}

/**
 * Converte valores lidos de um FormData em algo seguro para devolver ao cliente (sem senhas). Com `typed`, um
 * número que não deu para ler volta como foi digitado, e não como "NaN".
 */
export function echoValues(raw: Record<string, unknown>, omit: string[] = [], typed?: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (omit.includes(k) || /password|senha|secret|token/i.test(k)) continue;
    out[k] = v instanceof Date ? v.toISOString() : Number.isNaN(v) ? (typed ? str(typed, k) : "") : v;
  }
  return out;
}

export function success<T>(message?: string, data?: T): FormState<T> {
  return { ok: true, message, data, nonce: Date.now() };
}

// ───── Leitura de FormData ─────

/** O banco recusa o caractere nulo, que às vezes vem junto quando se cola um texto. */
export const withoutNull = (v: string): string => v.replaceAll("\0", "");

export function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? withoutNull(v).trim() : "";
}

export function optStr(fd: FormData, key: string): string | null {
  const v = str(fd, key);
  return v.length ? v : null;
}

export function strList(fd: FormData, key: string): string[] {
  return fd
    .getAll(key)
    .filter((v): v is string => typeof v === "string")
    .map((v) => withoutNull(v).trim())
    .filter(Boolean);
}

/** Textarea com um item por linha. */
export function lines(fd: FormData, key: string): string[] {
  return str(fd, key)
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-•*▪●]\s*/, "").trim())
    .filter(Boolean);
}

export function bool(fd: FormData, key: string): boolean {
  const v = fd.get(key);
  return v === "on" || v === "true" || v === "1";
}

export function optInt(fd: FormData, key: string): number | null {
  const v = str(fd, key);
  if (!v) return null;
  const n = Number(v.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

// ───── Esquemas reutilizáveis ─────

export const zText = (max = 200) => z.string().trim().max(max);
export const zRequired = (max = 200) => z.string().trim().min(1, "Campo obrigatório").max(max);
export const zOptional = (max = 200) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v && v.length ? v : null));
export const zUrl = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .transform((v, ctx) => {
    if (!v) return null;
    const withProto = /^https?:\/\//i.test(v) ? v : `https://${v}`;
    try {
      const u = new URL(withProto);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
      return u.toString();
    } catch {
      ctx.addIssue({ code: "custom", message: "URL inválida" });
      return z.NEVER;
    }
  });
