import { z } from "zod";
import { AiProviderError } from "./types";

/**
 * Esquema JSON "portátil" para respostas estruturadas: o mesmo esquema serve para a Anthropic, a
 * OpenAI, o Groq e o OpenRouter no modo estrito. Por isso todos os campos são obrigatórios, não há
 * campos extras nem limites de tamanho ou de valor (nem todos os provedores aceitam esses limites);
 * os limites são aplicados no código depois da validação.
 */

const DROP_KEYS = new Set([
  "$schema",
  "$id",
  "title",
  "default",
  "examples",
  "maxLength",
  "minLength",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "maxItems",
  "minItems",
  "uniqueItems",
  "pattern",
  "format",
  "multipleOf",
]);

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (DROP_KEYS.has(key)) continue;
    if (key === "properties" && value && typeof value === "object") {
      // As chaves aqui são nomes de campos (podem se chamar "title", "format"...): só os valores são limpos.
      out.properties = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, clean(v)]));
      continue;
    }
    out[key] = clean(value);
  }
  if (out.type === "object" && out.properties && typeof out.properties === "object") {
    out.required = Object.keys(out.properties as object);
    out.additionalProperties = false;
  }
  return out;
}

export function portableSchema(schema: z.ZodType): Record<string, unknown> {
  return clean(z.toJSONSchema(schema)) as Record<string, unknown>;
}

/**
 * O JSON de dentro da resposta. Sem o modo estruturado, alguns modelos escrevem o raciocínio antes, embrulham
 * o JSON num bloco de código ou põem uma frase em volta. undefined = não há JSON.
 */
function findJson(text: string): unknown {
  const answer = text.split("</think>").at(-1)!.trim();
  for (const candidate of [answer, answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)]) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Tenta só o trecho entre a primeira e a última chave.
    }
  }
  return undefined;
}

/** Lê o JSON devolvido pelo modelo e valida no esquema. Fora do formato, a resposta é recusada. */
export function parseStructured<T>(text: string, schema: z.ZodType<T>): T {
  const data = findJson(text);
  if (data === undefined) throw new AiProviderError("invalid_output", "A resposta não é um JSON válido.");
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join(".") || "raiz";
    throw new AiProviderError("invalid_output", `A resposta não segue o formato esperado (campo ${where}).`);
  }
  return parsed.data;
}
