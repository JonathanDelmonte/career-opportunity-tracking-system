import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { RESUME_LOCALES, RESUME_LOCALE_VALUES, type ResumeLocale } from "@/lib/languages";
import type { AiTask, Prisma } from "@/generated/prisma/client";
import { attachGenerated } from "@/modules/applications/attach";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { loadMatchForAi } from "../analysis/service";
import { buildDigest } from "../digest";
import { AiTaskError } from "../errors";
import { runStructured } from "../gateway";
import { restoreMarkers } from "../privacy";
import { postingBlock, systemPrompt } from "../prompts";
import { verifySentence, verifyText, type Removal } from "../verifier";

/**
 * Carta de apresentação para uma vaga. A IA escreve saudação, parágrafos e despedida; o Farol
 * confere cada frase contra o perfil e põe a assinatura (o nome nunca vai para a IA).
 */

export const LetterOutput = z.object({
  greeting: z.string().describe("Saudação, no idioma da carta."),
  paragraphs: z.array(z.string()).describe("3 ou 4 parágrafos curtos."),
  closing: z.string().describe("Despedida, sem nome nem assinatura."),
});

const DESCRIPTION_MAX = 3_500;
const OUTPUT_MAX = 6_000;
export const LETTERS_PER_PROFILE_MAX = 100;
export const LETTER_BODY_MAX = 8_000;

export interface LetterReport {
  taskId: string;
  provider: string;
  model: string;
  costMicroUsd: number;
  free: boolean;
  removed: Removal[];
  createdAt: string;
}

export function letterParams(raw: unknown): { language: ResumeLocale } {
  const p = (raw ?? {}) as Record<string, unknown>;
  return { language: (RESUME_LOCALE_VALUES as string[]).includes(String(p.language)) ? (p.language as ResumeLocale) : "pt-BR" };
}

export async function runCoverLetter(task: AiTask, ctx: { deadline: number }) {
  if (!task.matchId) throw new AiTaskError("Tarefa sem vaga associada.");
  const { language } = letterParams(task.params);
  const count = await prisma.coverLetter.count({ where: { profileId: task.profileId } });
  if (count >= LETTERS_PER_PROFILE_MAX) throw new AiTaskError(`O limite é de ${LETTERS_PER_PROFILE_MAX} cartas por perfil. Exclua cartas antigas para gerar outra.`);
  const match = await loadMatchForAi(task.userId, task.profileId, task.matchId);
  const profile = await loadProfileAggregate(task.userId, task.profileId);
  const digest = buildDigest(profile, { details: "full", preferences: true, instructionScopes: ["ALL", "COVER_LETTER"], maxText: 400 });
  const o = match.opportunity;
  const languageLabel = RESUME_LOCALES.find((l) => l.value === language)?.label ?? language;
  const request = [
    `Escreva uma carta de apresentação em ${languageLabel} para esta vaga.`,
    "- greeting: saudação adequada ao idioma (sem nome de recrutador que o anúncio não traga).",
    "- paragraphs: 3 ou 4 parágrafos curtos: o interesse na vaga e na empresa, a partir do anúncio; as experiências e projetos do perfil que respondem aos requisitos; o que a pessoa está estudando, apresentado como estudo; disponibilidade e fecho.",
    "- closing: despedida curta. Não escreva nome, assinatura nem contato: o Farol acrescenta.",
    "- Tom profissional e direto, sem exageros, sem clichês e sem prometer o que o perfil não mostra.",
  ].join("\n");
  const prompt = [digest.text, "", "VAGA", postingBlock(o, DESCRIPTION_MAX), "", "PEDIDO", request].join("\n");
  const res = await runStructured({
    userId: task.userId,
    profileId: task.profileId,
    taskId: task.id,
    kind: "documents",
    system: systemPrompt("escrever uma carta de apresentação fiel ao perfil.", digest.isMinor),
    prompt,
    schemaName: "carta_de_apresentacao",
    schema: LetterOutput,
    maxOutputTokens: OUTPUT_MAX,
    deadline: ctx.deadline,
  });

  const jobText = [o.title, o.company, o.description].filter(Boolean).join("\n");
  const verifyCtx = { scope: "profile" as const, jobText, company: o.company };
  const removed: Removal[] = [];
  const line = (text: string) => {
    const clean = digest.redact(text.trim()).slice(0, 300);
    if (!clean) return "";
    const reasons = verifySentence(clean, digest.fidelity, verifyCtx);
    if (reasons.length) {
      removed.push({ text: clean, reasons });
      return "";
    }
    return clean;
  };
  const paragraphs = res.data.paragraphs.slice(0, 6).map((p) => {
    const v = verifyText(digest.redact(p).slice(0, 2000), digest.fidelity, verifyCtx);
    removed.push(...v.removed);
    return v.text;
  });
  const kept = paragraphs.filter(Boolean);
  if (!kept.length) throw new AiTaskError("Nenhum parágrafo da carta passou pela verificação de fidelidade ao perfil. Revise o perfil ou tente de novo.");
  const signature = digest.displayName ?? "";
  // A assinatura é posta pelo código: um [nome] na despedida sairia repetido.
  const closing = line(res.data.closing.replace(/\[nome\]/gi, " "));
  const body = restoreMarkers([line(res.data.greeting), ...kept, closing, signature].filter(Boolean).join("\n\n"), digest.displayName)
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, LETTER_BODY_MAX);

  const report: LetterReport = {
    taskId: task.id,
    provider: res.provider,
    model: res.model,
    costMicroUsd: res.costMicroUsd,
    free: res.free,
    removed: removed.slice(0, 40),
    createdAt: new Date().toISOString(),
  };
  const letter = await prisma.coverLetter.create({
    data: {
      profileId: task.profileId,
      matchId: match.id,
      title: `Carta — ${o.title}${o.company ? ` — ${o.company}` : ""}`.slice(0, 160),
      language,
      body,
      generatedBody: body,
      report: report as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  await attachGenerated(match.id, { coverLetterId: letter.id });
  return { letterId: letter.id, removed: removed.length };
}
