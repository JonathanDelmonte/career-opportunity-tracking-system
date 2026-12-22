import "server-only";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { logger } from "@/lib/logger";

/**
 * Chamada ao script de envio no Google da pessoa. O endereço só pode ser o de um App da Web do Apps
 * Script, e a resposta vem por um redirecionamento do próprio Google. O pedido leva a assinatura e o
 * horário; o número do envio impede que uma nova tentativa mande o mesmo e-mail duas vezes.
 */

const SCRIPT_URL = /^https:\/\/script\.google\.com\/(?:macros|a\/macros\/[a-z0-9.-]+|a\/[a-z0-9.-]+\/macros)\/s\/[A-Za-z0-9_-]{20,200}\/exec$/;

export function cleanScriptUrl(raw: string): string | null {
  const url = raw.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  return SCRIPT_URL.test(url) ? url : null;
}

export interface EmailAttachment {
  name: string;
  mimeType: string;
  data: Buffer;
}

export type ScriptRequest =
  | { action: "check" }
  | { action: "send"; id: string; to: string; subject: string; body: string; fromName: string | null; replyTo: string | null; attachments: EmailAttachment[] };

export type ScriptResult =
  | { kind: "ok"; remaining: number | null; repeated: boolean }
  /** O script respondeu que não enviou. */
  | { kind: "refused"; message: string }
  /** O limite diário da conta do Google acabou: nada saiu, dá para tentar amanhã. */
  | { kind: "quota"; message: string }
  /** Não houve resposta clara: pode ter saído. */
  | { kind: "unknown"; message: string };

const Reply = z.object({
  ok: z.boolean(),
  erro: z.string().optional(),
  detalhe: z.string().optional(),
  restantes: z.number().optional(),
  repetido: z.boolean().optional(),
});

const REFUSALS: Record<string, string> = {
  formato: "O script recusou o formato do pedido. Atualize o script com o texto que o Farol mostra.",
  assinatura: "O script não reconheceu a assinatura do Farol. Gere um novo script e publique uma nova implantação.",
  horario: "O relógio do servidor e o do Google estão diferentes demais. Tente de novo em alguns minutos.",
  acao: "O script é de uma versão antiga. Gere um novo script no Farol.",
};

export const signPayload = (payload: string, secret: string) => createHmac("sha256", secret).update(payload, "utf8").digest("base64");

function payloadOf(request: ScriptRequest, now: Date): string {
  if (request.action === "check") return JSON.stringify({ acao: "conferir", quando: now.getTime() });
  return JSON.stringify({
    acao: "enviar",
    quando: now.getTime(),
    id: request.id,
    para: request.to,
    assunto: request.subject,
    texto: request.body,
    nome: request.fromName,
    responderPara: request.replyTo,
    anexos: request.attachments.map((a) => ({ nome: a.name, tipo: a.mimeType, base64: a.data.toString("base64") })),
  });
}

const TIMEOUT_MS = 45_000;
const REPLY_MAX = 20_000;

async function readReply(res: Response): Promise<z.output<typeof Reply> | null> {
  const text = (await res.text()).slice(0, REPLY_MAX);
  try {
    const parsed = Reply.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const NOT_THE_SCRIPT =
  "O endereço não respondeu como o script do Farol. Confira se a implantação é um App da Web, com “Executar como: Eu” e “Quem pode acessar: Qualquer pessoa”.";

async function callOnce(url: string, secret: string, request: ScriptRequest): Promise<ScriptResult> {
  const dados = payloadOf(request, new Date());
  let reached = false;
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ dados, assinatura: signPayload(dados, secret) }),
      redirect: "manual",
      cache: "no-store",
      signal,
    });
    let final = res;
    if (res.status >= 300 && res.status < 400) {
      // O script já rodou: o Google entrega a resposta em outro endereço dele.
      reached = true;
      const location = res.headers.get("location");
      const target = location ? new URL(location, url) : null;
      if (!target || target.protocol !== "https:" || !(target.hostname === "script.googleusercontent.com" || target.hostname.endsWith(".script.googleusercontent.com")))
        return { kind: "refused", message: NOT_THE_SCRIPT };
      final = await fetch(target, { redirect: "error", cache: "no-store", signal });
    }
    const reply = final.ok ? await readReply(final) : null;
    if (!reply) return reached && request.action === "send" ? { kind: "unknown", message: "O Google não devolveu a confirmação do envio." } : { kind: "refused", message: NOT_THE_SCRIPT };
    if (reply.ok) return { kind: "ok", remaining: reply.restantes ?? null, repeated: reply.repetido === true };
    if (reply.erro === "cota") return { kind: "quota", message: "O limite diário de e-mails da sua conta do Google acabou. O Farol tenta de novo amanhã." };
    if (reply.erro === "incerto") return { kind: "unknown", message: "O script parou no meio de um envio anterior." };
    return { kind: "refused", message: REFUSALS[reply.erro ?? ""] ?? `O Google recusou o envio${reply.detalhe ? `: ${reply.detalhe}` : "."}` };
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.name : "erro", action: request.action }, "falha ao chamar o script de e-mail");
    if (request.action === "check") return { kind: "refused", message: "Não foi possível falar com o Google agora. Tente de novo." };
    return { kind: "unknown", message: "A conexão com o Google caiu durante o envio." };
  }
}

/**
 * Chama o script. Num envio sem resposta clara, repete uma vez com o mesmo número: se o e-mail já saiu, o
 * script só confirma.
 */
export async function callEmailScript(url: string, secret: string, request: ScriptRequest): Promise<ScriptResult> {
  const safe = cleanScriptUrl(url);
  if (!safe) return { kind: "refused", message: "O endereço do script não é de um App da Web do Google (termina em /exec)." };
  const first = await callOnce(safe, secret, request);
  if (first.kind !== "unknown") return first;
  await new Promise((r) => setTimeout(r, process.env.NODE_ENV === "test" ? 5 : 2_000));
  return callOnce(safe, secret, request);
}
