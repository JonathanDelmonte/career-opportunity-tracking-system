import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { AiTask } from "@/generated/prisma/client";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { countryName } from "@/lib/countries";
import { languageName } from "@/lib/languages";
import { CONTRACT_TYPE_LABELS } from "@/modules/profiles/labels";
import { areaLabel } from "@/modules/sources/areas";
import { buildDigest } from "../digest";
import { AiTaskError } from "../errors";
import { runStructured } from "../gateway";
import { normalizeText } from "../lexicon";
import { hideHome } from "../privacy";
import { systemPrompt, untrusted } from "../prompts";

/**
 * Termos alternativos de busca para uma operação: outros nomes do mesmo cargo, nas línguas e nos
 * países da operação (ex.: Desenvolvedor Front-end, Frontend Developer, Sviluppatore Frontend,
 * Werkstudent Softwareentwicklung), e termos para excluir. A pessoa escolhe o que entra.
 */

export const TermsOutput = z.object({
  terms: z
    .array(
      z.object({
        term: z.string().describe("Termo de busca curto (cargo ou combinação usada em anúncios)."),
        language: z.string().describe("Código ISO 639-1 do idioma do termo."),
        why: z.string().describe("Por que o termo combina com o objetivo, em português, curto."),
      }),
    )
    .describe("Até 15 termos alternativos, os mais úteis primeiro."),
  exclude: z
    .array(z.object({ term: z.string(), why: z.string() }))
    .describe("Até 8 termos para excluir (níveis ou áreas que não combinam com o perfil)."),
});

const OUTPUT_MAX = 3_000;

export interface TermSuggestion {
  term: string;
  language: string;
  why: string;
}

export interface TermsResult {
  operationId: string;
  terms: TermSuggestion[];
  exclude: { term: string; why: string }[];
}

function cleanTerm(raw: string): string {
  return raw
    .replace(/["“”'`«»\[\]{}()<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export async function runSearchTerms(task: AiTask, ctx: { deadline: number }): Promise<TermsResult> {
  const operationId = typeof (task.params as Record<string, unknown> | null)?.operationId === "string" ? String((task.params as Record<string, unknown>).operationId) : "";
  const op = await prisma.searchOperation.findFirst({ where: { id: operationId, profileId: task.profileId, profile: { userId: task.userId } } });
  if (!op) throw new AiTaskError("A operação de busca não existe mais.");
  const profile = await loadProfileAggregate(task.userId, task.profileId);
  const digest = buildDigest(profile, { details: "short", preferences: true, instructionScopes: ["ALL", "SEARCH"], maxText: 160 });
  const out = op.excludedCountries.map((c) => countryName(c)).join(", ");
  const where = `${op.countries.length ? op.countries.map((c) => `${countryName(c)} (${c})`).join(", ") : "qualquer país"}${out ? `, menos ${out}` : ""}`;
  const languages = op.languages.length ? op.languages.map((l) => `${languageName(l)} (${l})`).join(", ") : "português e inglês";
  // O que a própria pessoa escreveu passa pela mesma limpeza dos textos do perfil, e sem a cidade e o estado dela.
  const own = (text: string) => hideHome(digest.redact(text), profile.personal);
  const operation = [
    `Nome: ${own(op.name)}`,
    op.objective ? `Objetivo, nas palavras da pessoa: ${own(op.objective)}` : "",
    `Áreas: ${op.areas.map(areaLabel).join(", ") || "qualquer"}`,
    `Termos atuais: ${own(op.keywords.join(", ")) || "(nenhum)"}`,
    `Termos excluídos: ${own(op.excludedKeywords.join(", ")) || "(nenhum)"}`,
    `Países: ${where}`,
    `Idiomas dos anúncios: ${languages}`,
    `Níveis: ${op.seniorities.join(", ") || "qualquer"}`,
    `Contratos: ${op.contractTypes.map((c) => CONTRACT_TYPE_LABELS[c]).join(", ") || "qualquer"}`,
  ]
    .filter(Boolean)
    .join("\n");
  const prompt = [
    digest.text,
    "",
    "OPERAÇÃO DE BUSCA",
    untrusted("operacao", operation),
    "",
    "PEDIDO",
    "Interprete o objetivo da operação e sugira termos alternativos de busca: outros nomes do mesmo cargo (ex.: Software Developer, Software Engineer, Full Stack, Frontend, Backend), os nomes usados nos países e idiomas da operação e as variações de nível adequadas ao perfil (estágio, aprendiz, trainee, júnior, graduate), sem repetir os termos atuais.",
    "Sugira também termos para excluir que tragam vagas fora do perfil (ex.: sênior, lead), sem excluir o que o perfil busca.",
  ].join("\n");
  const res = await runStructured({
    userId: task.userId,
    profileId: task.profileId,
    taskId: task.id,
    kind: "terms",
    system: systemPrompt("sugerir termos de busca de vagas para o objetivo da operação.", digest.isMinor),
    prompt,
    schemaName: "termos_de_busca",
    schema: TermsOutput,
    maxOutputTokens: OUTPUT_MAX,
    deadline: ctx.deadline,
  });

  const existing = new Set([...op.keywords, ...op.excludedKeywords].map((k) => normalizeText(k)));
  const seen = new Set<string>();
  const terms: TermSuggestion[] = [];
  for (const t of res.data.terms) {
    const term = cleanTerm(t.term);
    const key = normalizeText(term);
    if (term.length < 2 || existing.has(key) || seen.has(key)) continue;
    seen.add(key);
    terms.push({ term, language: t.language.trim().toLowerCase().slice(0, 5), why: t.why.trim().slice(0, 160) });
    if (terms.length >= 15) break;
  }
  const exclude: TermsResult["exclude"] = [];
  for (const t of res.data.exclude) {
    const term = cleanTerm(t.term);
    const key = normalizeText(term);
    if (term.length < 2 || existing.has(key) || seen.has(key)) continue;
    // Não sugere excluir algo que o próprio pedido de busca usa.
    if (op.keywords.some((k) => normalizeText(k).includes(key))) continue;
    seen.add(key);
    exclude.push({ term, why: t.why.trim().slice(0, 160) });
    if (exclude.length >= 8) break;
  }
  return { operationId: op.id, terms, exclude };
}
