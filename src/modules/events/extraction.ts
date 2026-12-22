import "server-only";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { zonedParts } from "@/lib/timezone";
import type { AiTask } from "@/generated/prisma/client";
import { AiTaskError } from "@/modules/ai/errors";
import { runStructured } from "@/modules/ai/gateway";
import { EVENT_RULES, untrusted } from "@/modules/ai/prompts";
import { checkExtracted, eventExcerpt, EventsOutput } from "./extract-check";
import { matchLateEvents } from "./matches";
import { dayIso, normalizeEvent } from "./normalize";
import { profileTimeZone } from "./settings";
import { upsertEvents } from "./store";
import type { NormalizedEvent } from "./types";

/**
 * Leitura de uma página por IA. Nada do perfil vai no pedido: só o texto público da página, o texto da
 * busca que a encontrou e a data de hoje.
 */

/** Cabe no limite por minuto do plano gratuito do Groq, com folga para a resposta. */
const PAGE_CHARS = 9_000;
const OUTPUT_MAX = 2_600;

export async function runEventExtraction(task: AiTask, ctx: { deadline: number }): Promise<{ pageId: string; events: number; refused: number }> {
  const pageId = (task.params as { pageId?: unknown } | null)?.pageId;
  const page = typeof pageId === "string" ? await prisma.eventWebPage.findFirst({ where: { id: pageId, profileId: task.profileId } }) : null;
  if (!page) throw new AiTaskError("A página não está mais guardada.");
  if (!page.content) throw new AiTaskError("A busca não trouxe o texto desta página.");
  const now = new Date();
  const timeZone = await profileTimeZone(task.profileId);
  const p = zonedParts(now, timeZone);
  const today = { year: p.year, month: p.month, day: p.day };

  const prompt = [
    `Hoje é ${dayIso(today)}.`,
    "",
    "ASSUNTO PROCURADO",
    untrusted("busca", page.query),
    "",
    "PÁGINA",
    untrusted("pagina", `Título: ${page.title}\n\n${eventExcerpt(page.content, PAGE_CHARS)}`),
    "",
    "PEDIDO",
    "Liste os eventos que esta página anuncia e que ainda não terminaram. Dê preferência aos ligados ao assunto procurado.",
  ].join("\n");
  const res = await runStructured({
    userId: task.userId,
    profileId: task.profileId,
    taskId: task.id,
    kind: "events",
    system: EVENT_RULES,
    prompt,
    schemaName: "eventos_da_pagina",
    schema: EventsOutput,
    maxOutputTokens: OUTPUT_MAX,
    deadline: ctx.deadline,
  });

  const idPrefix = `${task.profileId}:${sha256Hex(page.url).slice(0, 24)}`;
  const checked = checkExtracted(res.data.events, { page: { url: page.url, title: page.title, text: page.content }, today, idPrefix, timeZone });
  const events = checked.events
    .map((raw) => normalizeEvent("web", { ...raw, externalId: `${idPrefix}:${sha256Hex(raw.externalId).slice(0, 16)}` }, { defaultTimeZone: timeZone, needsCheck: true, now }))
    .filter((e): e is NormalizedEvent => e !== null && e.lastsUntil > now);
  const refs = events.length ? await upsertEvents(events, { ownerProfileId: task.profileId, now }) : [];
  const ids = refs.map((r) => r.id);
  await prisma.eventWebPage.update({ where: { id: page.id }, data: ids.length ? { status: "EXTRACTED", eventIds: ids } : { status: "NO_EVENT" } });
  if (page.operationId && ids.length) await matchLateEvents(page.operationId, ids, now);
  return { pageId: page.id, events: ids.length, refused: checked.refused };
}
