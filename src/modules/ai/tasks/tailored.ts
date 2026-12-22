import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { RESUME_LOCALES, RESUME_LOCALE_VALUES, type ResumeLocale } from "@/lib/languages";
import type { AiTask, Prisma } from "@/generated/prisma/client";
import { attachGenerated } from "@/modules/applications/attach";
import { audit } from "@/modules/audit/audit";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { normalizeResumeConfig, type ItemTexts, type ResumeConfig } from "@/modules/resumes/config";
import { freeTitle, RESUME_TITLE_MAX } from "@/modules/resumes/naming";
import { MAX_RESUMES_PER_PROFILE, snapshotResume } from "@/modules/resumes/service";
import { loadMatchForAi } from "../analysis/service";
import { normalizeAlias } from "../analysis/scoring";
import { buildDigest } from "../digest";
import { AiTaskError } from "../errors";
import { runStructured } from "../gateway";
import { findTerms, mentions } from "../lexicon";
import { restoreMarkers } from "../privacy";
import { postingBlock, systemPrompt } from "../prompts";
import { verifyBullets, verifySentence, verifyText, verifyTitle, type Removal } from "../verifier";
import { TASK_META } from "./meta";

/**
 * Currículo personalizado para uma vaga: um currículo novo (tipo "personalizado"), criado a partir
 * do principal, com ordem, ênfase e textos adaptados. O principal e o perfil não mudam. Cada texto
 * da IA passa pelo verificador de fidelidade; o que não se sustenta no perfil sai e fica no relatório.
 */

export const TailoredOutput = z.object({
  headline: z.string().describe("Título profissional para esta vaga, curto, no idioma do currículo, sem subir o nível. Vazio para manter o atual."),
  summary: z.string().describe("Resumo de 3 a 5 frases para esta vaga, no idioma do currículo, só com fatos do perfil."),
  skillOrder: z.array(z.string()).describe("Códigos S das competências, das mais relevantes para a vaga às menos."),
  projectOrder: z.array(z.string()).describe("Códigos P dos projetos, dos mais relevantes aos menos."),
  certificationOrder: z.array(z.string()).describe("Códigos C, dos mais relevantes aos menos."),
  hide: z.array(z.string()).describe("Códigos P ou C sem relação com a vaga, para esconder nesta versão. Nunca E nem F."),
  items: z
    .array(
      z.object({
        ref: z.string().describe("Código do item: E, P, F ou C."),
        title: z.string().describe("Título traduzido, só quando o currículo é em outro idioma; vazio para manter."),
        description: z.string().describe("Descrição reescrita ou traduzida; vazio para manter."),
        highlights: z.array(z.string()).describe("Destaques reescritos ou traduzidos, os mais relevantes primeiro; vazio para manter."),
      }),
    )
    .describe("Itens com textos adaptados."),
  skillGroups: z.array(z.object({ original: z.string(), label: z.string() })).describe("Tradução dos grupos de competências; vazio se o currículo estiver no idioma do perfil."),
  changes: z.array(z.string()).describe("O que foi adaptado, em português, em frases curtas."),
});
export type TailoredOutput = z.infer<typeof TailoredOutput>;

const DESCRIPTION_MAX = 3_500;
const OUTPUT_MAX = 12_000;

export interface TailoredReport {
  taskId: string;
  matchId: string;
  baseResumeId: string;
  language: string;
  provider: string;
  model: string;
  costMicroUsd: number;
  free: boolean;
  changes: string[];
  removed: (Removal & { where: string })[];
  createdAt: string;
}

export function tailoredParams(raw: unknown): { language: ResumeLocale; baseResumeId: string | null } {
  const p = (raw ?? {}) as Record<string, unknown>;
  const language = (RESUME_LOCALE_VALUES as string[]).includes(String(p.language)) ? (p.language as ResumeLocale) : "pt-BR";
  return { language, baseResumeId: typeof p.baseResumeId === "string" ? p.baseResumeId : null };
}

/** Ordem final: os itens citados pela IA, na ordem dela, e depois os demais na ordem atual. */
function mergeOrder(chosen: string[], current: string[]): string[] {
  const valid = chosen.filter((id) => current.includes(id));
  return [...new Set([...valid, ...current])];
}

export async function runTailoredResume(task: AiTask, ctx: { deadline: number }) {
  if (!task.matchId) throw new AiTaskError("Tarefa sem vaga associada.");
  const params = tailoredParams(task.params);
  const match = await loadMatchForAi(task.userId, task.profileId, task.matchId);
  const profile = await loadProfileAggregate(task.userId, task.profileId);
  const base = params.baseResumeId
    ? await prisma.resume.findFirst({ where: { id: params.baseResumeId, profileId: task.profileId } })
    : await prisma.resume.findFirst({ where: { profileId: task.profileId, kind: "MASTER" }, orderBy: { createdAt: "asc" } });
  if (!base) throw new AiTaskError("O perfil não tem currículo principal para servir de base.");
  const count = await prisma.resume.count({ where: { profileId: task.profileId } });
  if (count >= MAX_RESUMES_PER_PROFILE) throw new AiTaskError(`O limite é de ${MAX_RESUMES_PER_PROFILE} currículos por perfil. Exclua algum para criar outro.`);

  const translating = params.language !== profile.primaryLanguage;
  const languageLabel = RESUME_LOCALES.find((l) => l.value === params.language)?.label ?? params.language;
  const digest = buildDigest(profile, { details: "full", preferences: false, instructionScopes: ["ALL", "RESUME"], maxText: 400 });
  const o = match.opportunity;
  const request = [
    `Monte a versão do currículo para esta vaga, em ${languageLabel}.`,
    "- O currículo principal não muda: você só indica ordem, ênfase e textos desta versão.",
    "- skillOrder, projectOrder e certificationOrder: códigos na ordem de relevância para a vaga.",
    "- hide: só códigos P ou C sem relação com a vaga. Nunca esconda experiências (E) nem formação (F).",
    "- items: reescreva a descrição e os destaques dos itens mais relevantes, dando ênfase ao que a vaga pede. Use a terminologia da vaga só quando ela corresponder ao que o item já diz. Não junte fatos de itens diferentes.",
    translating
      ? "- O currículo é em outro idioma: traduza títulos, descrições e destaques de todos os itens, e os nomes dos grupos de competências em skillGroups. Mantenha nomes de empresas, instituições e tecnologias como estão."
      : "- O currículo está no idioma do perfil: deixe title vazio (cargos e cursos não mudam) e skillGroups vazio. Reescreva no máximo 5 itens, com até 5 destaques cada.",
    "- summary: 3 a 5 frases, só com fatos do perfil. headline: curto, sem subir o nível.",
    "- changes: liste em português o que você adaptou.",
  ].join("\n");
  const prompt = [digest.text, "", "VAGA", postingBlock(o, DESCRIPTION_MAX), "", "PEDIDO", request].join("\n");

  const res = await runStructured({
    userId: task.userId,
    profileId: task.profileId,
    taskId: task.id,
    kind: "documents",
    system: systemPrompt("adaptar o currículo da pessoa para uma vaga, sem inventar nada.", digest.isMinor),
    prompt,
    schemaName: "curriculo_personalizado",
    schema: TailoredOutput,
    maxOutputTokens: OUTPUT_MAX,
    deadline: ctx.deadline,
  });
  const out = res.data;
  const fidelity = digest.fidelity;
  const company = o.company;
  const removed: TailoredReport["removed"] = [];
  const note = (where: string, list: Removal[]) => removed.push(...list.map((r) => ({ ...r, where })));
  // O texto conferido volta com o nome no lugar de [nome] (a IA nunca recebe o nome).
  const restore = (text: string) => restoreMarkers(text, digest.displayName).trim();

  const config: ResumeConfig = normalizeResumeConfig(base.config);
  const idOf = (alias: string, kinds: string[]) => {
    const ref = digest.refs.get(normalizeAlias(alias));
    return ref && kinds.includes(ref.kind) ? ref : null;
  };

  // Título e resumo
  const headline = digest.redact(out.headline.trim()).slice(0, 160);
  if (headline) {
    const reasons = verifySentence(headline, fidelity, { scope: "profile", company });
    if (reasons.length) note("Título profissional", [{ text: headline, reasons }]);
    else config.headline = restore(headline) || config.headline;
  }
  const summary = verifyText(digest.redact(out.summary).slice(0, 2500), fidelity, { scope: "profile", company });
  note("Resumo", summary.removed);
  if (summary.text) config.summary = restore(summary.text);

  // Ordem e itens escondidos
  const skillIds = profile.skills.map((s) => s.id);
  const currentSkills = config.itemOrder.skills?.length ? mergeOrder(config.itemOrder.skills, skillIds) : skillIds;
  config.itemOrder.skills = mergeOrder(out.skillOrder.map((a) => idOf(a, ["skill"])?.id ?? ""), currentSkills);
  const projectIds = profile.projects.map((p) => p.id);
  const currentProjects = config.itemOrder.projects?.length ? mergeOrder(config.itemOrder.projects, projectIds) : projectIds;
  config.itemOrder.projects = mergeOrder(out.projectOrder.map((a) => idOf(a, ["project"])?.id ?? ""), currentProjects);
  const certIds = profile.certifications.filter((c) => c.kind === "CERTIFICATION" || c.kind === "COURSE").map((c) => c.id);
  const currentCerts = config.itemOrder.certifications?.length ? mergeOrder(config.itemOrder.certifications, certIds) : certIds;
  config.itemOrder.certifications = mergeOrder(out.certificationOrder.map((a) => idOf(a, ["certification"])?.id ?? ""), currentCerts);

  const hide = new Set(out.hide.map((a) => idOf(a, ["project", "certification"])?.id).filter((x): x is string => Boolean(x)));
  const hidden = new Set(config.hiddenItems);
  const stillShown = (ids: string[]) => ids.some((id) => !hidden.has(id) && !hide.has(id));
  // Nunca esconde todos os projetos nem todas as certificações.
  if (stillShown(projectIds) && (certIds.length === 0 || stillShown(certIds))) for (const id of hide) hidden.add(id);
  config.hiddenItems = [...hidden];

  // Textos por item
  const itemTexts: Record<string, ItemTexts> = { ...config.itemTexts };
  for (const item of out.items.slice(0, 60)) {
    const ref = idOf(item.ref, ["experience", "project", "education", "certification"]);
    if (!ref) continue;
    const texts: ItemTexts = { ...itemTexts[ref.id] };
    const title = digest.redact(item.title.trim()).slice(0, 200);
    if (title && translating && ref.kind !== "project") {
      const reasons = verifyTitle(title, fidelity, ref.id);
      if (reasons.length) note(ref.label, [{ text: title, reasons }]);
      else texts.title = restore(title);
    }
    const itemCtx = { scope: "item" as const, itemId: ref.id, company };
    if (item.description.trim()) {
      const d = verifyText(digest.redact(item.description).slice(0, 2000), fidelity, itemCtx);
      note(ref.label, d.removed);
      if (d.text) texts.description = restore(d.text);
    }
    const bullets = item.highlights.map((h) => digest.redact(h).trim().slice(0, 400)).filter(Boolean).slice(0, 12);
    if (bullets.length) {
      const b = verifyBullets(bullets, fidelity, itemCtx);
      note(ref.label, b.removed);
      if (b.bullets.length) texts.highlights = b.bullets.map(restore).filter(Boolean);
    }
    if (Object.keys(texts).length) itemTexts[ref.id] = texts;
  }
  config.itemTexts = itemTexts;

  // Grupos de competências traduzidos
  if (translating) {
    const groups = new Set(profile.skills.map((s) => s.group?.trim()).filter((g): g is string => Boolean(g)));
    for (const g of out.skillGroups.slice(0, 40)) {
      const original = g.original.trim();
      const label = g.label.trim().slice(0, 80);
      if (!groups.has(original) || !label) continue;
      const unknown = findTerms(label, undefined, true).filter((t) => !mentions(fidelity.text, t));
      if (unknown.length) note(`Grupo “${original}”`, [{ text: label, reasons: unknown.map((t) => `“${t.canonical}” não consta no perfil`) }]);
      else config.groupLabels[original] = label;
    }
  }

  const taken = (await prisma.resume.findMany({ where: { profileId: task.profileId }, select: { title: true } })).map((r) => r.title);
  const title = freeTitle(`${o.title}${o.company ? ` — ${o.company}` : ""}`.slice(0, RESUME_TITLE_MAX), taken);
  const report: TailoredReport = {
    taskId: task.id,
    matchId: match.id,
    baseResumeId: base.id,
    language: params.language,
    provider: res.provider,
    model: res.model,
    costMicroUsd: res.costMicroUsd,
    free: res.free,
    changes: out.changes.map((c) => c.trim().slice(0, 200)).filter(Boolean).slice(0, 10),
    removed: removed.slice(0, 60),
    createdAt: new Date().toISOString(),
  };
  const resume = await prisma.resume.create({
    data: {
      profileId: task.profileId,
      title,
      kind: "TAILORED",
      language: params.language,
      template: base.template,
      targetArea: o.title.slice(0, 100),
      config: config as unknown as Prisma.InputJsonValue,
      baseResumeId: base.id,
      matchId: match.id,
      aiReport: report as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  await audit({
    action: "resume.create",
    userId: task.userId,
    profileId: task.profileId,
    entityType: "resume",
    entityId: resume.id,
    metadata: { origin: "ai", taskId: task.id, matchId: match.id },
    ...TASK_META,
  });
  const snap = await snapshotResume(task.userId, resume.id, { label: "Gerado pela IA para a vaga", origin: "AI_TAILORED" }, TASK_META);
  await attachGenerated(match.id, { resumeId: resume.id });
  return { resumeId: resume.id, versionId: snap.version.id, removed: removed.length };
}
