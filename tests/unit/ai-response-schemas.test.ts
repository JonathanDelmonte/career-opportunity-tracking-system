import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { AnalysisExtraction } from "@/modules/ai/analysis/extraction";
import { portableSchema } from "@/modules/ai/schema";
import { AnswerOutput } from "@/modules/ai/tasks/answers";
import { FormAnswersOutput } from "@/modules/ai/tasks/form-check";
import { LetterOutput } from "@/modules/ai/tasks/letter";
import { TailoredOutput } from "@/modules/ai/tasks/tailored";
import { TermsOutput } from "@/modules/ai/tasks/terms";
import { EventsOutput } from "@/modules/events/extract-check";
import { ReadingOutput } from "@/modules/market/reports/reading";
import { ResumeReading } from "@/modules/resumes/import/ai/request";

/**
 * O mesmo esquema vai para todos os provedores. Alguns recusam o pedido inteiro (HTTP 400) quando ele usa uma
 * palavra-chave fora do conjunto que aceitam, e isso só apareceria com a chave de alguém: por isso cada
 * esquema de resposta do Farol é conferido aqui.
 */
const ACCEPTED = new Set(["type", "properties", "required", "additionalProperties", "items", "enum", "const", "anyOf", "description"]);

const SCHEMAS: Record<string, z.ZodType> = {
  AnalysisExtraction,
  AnswerOutput,
  EventsOutput,
  FormAnswersOutput,
  LetterOutput,
  ReadingOutput,
  ResumeReading,
  TailoredOutput,
  TermsOutput,
};

function walk(node: unknown, path: string, visit: (node: Record<string, unknown>, path: string) => void): void {
  if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`, visit));
  if (!node || typeof node !== "object") return;
  visit(node as Record<string, unknown>, path);
  for (const [key, value] of Object.entries(node)) {
    if (key === "enum" || key === "required" || key === "const") continue;
    if (key === "properties") for (const [name, sub] of Object.entries(value as object)) walk(sub, `${path}.${name}`, visit);
    else walk(value, `${path}.${key}`, visit);
  }
}

describe("esquemas de resposta aceitos por todos os provedores", () => {
  it.each(Object.entries(SCHEMAS))("%s", (_name, schema) => {
    const portable = portableSchema(schema);
    expect(portable.type).toBe("object");
    walk(portable, "raiz", (node, path) => {
      for (const key of Object.keys(node)) expect(ACCEPTED.has(key), `${path}: ${key}`).toBe(true);
      if (node.type === "object") {
        expect(node.additionalProperties, path).toBe(false);
        expect(node.required, path).toEqual(Object.keys(node.properties as object));
      }
    });
  });
});
