import "server-only";
import { prisma } from "@/lib/db";
import { addDays, zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import type { Prisma } from "@/generated/prisma/client";
import { applicationSettings } from "./settings";
import { STAGES, type Stage } from "./stages";

/**
 * Números das candidaturas de um perfil, com recorte por operação de busca (seção 13 do pedido). Tudo sai
 * das datas guardadas em cada candidatura; nada é estimado.
 */

export interface WeekPoint {
  /** Segunda-feira da semana, no fuso do perfil. */
  start: Date;
  sent: number;
  interviews: number;
}

export interface SourceRow {
  source: string;
  found: number;
  sent: number;
  responded: number;
  interviews: number;
}

export interface ScoreBand {
  key: "0" | "40" | "60" | "75";
  label: string;
  found: number;
  applied: number;
}

export interface ApplicationStats {
  found: number;
  analyzed: number;
  total: number;
  stages: Record<Stage, number>;
  prepared: number;
  /** Prontas, esperando a pessoa aprovar. */
  awaiting: number;
  sent: number;
  responded: number;
  interviews: number;
  approved: number;
  /** Nota média das vagas em que a pessoa se candidatou, quando analisadas. */
  averageScore: number | null;
  weeks: WeekPoint[];
  sources: SourceRow[];
  scores: ScoreBand[];
}

export const WEEKS = 12;

/** Esperam a pessoa: as já aprovadas continuam em "Aguardando aprovação" até sair, e não contam aqui. */
const AWAITING_PERSON = { stage: "AWAITING_APPROVAL", submissions: { none: { status: { in: ["QUEUED", "SENDING", "UNCERTAIN"] } } } } satisfies Prisma.ApplicationWhereInput;

const BANDS: { key: ScoreBand["key"]; label: string; min: number; max: number }[] = [
  { key: "75", label: "75 a 100", min: 75, max: 100 },
  { key: "60", label: "60 a 74", min: 60, max: 74 },
  { key: "40", label: "40 a 59", min: 40, max: 59 },
  { key: "0", label: "Abaixo de 40", min: 0, max: 39 },
];

export async function applicationStats(userId: string, profileId: string, opts: { operationId?: string | null; now?: Date } = {}): Promise<ApplicationStats> {
  const now = opts.now ?? new Date();
  const operation = opts.operationId ? { operationIds: { has: opts.operationId } } : {};
  const matchWhere: Prisma.OpportunityMatchWhereInput = { profileId, profile: { userId }, ...operation };
  const { timeZone } = await applicationSettings(profileId);

  const [found, analyzed, scoreGroups, matchesBySource, apps, awaiting] = await Promise.all([
    prisma.opportunityMatch.count({ where: matchWhere }),
    prisma.opportunityMatch.count({ where: { ...matchWhere, aiScore: { not: null } } }),
    prisma.opportunityMatch.groupBy({ by: ["aiScore"], where: { ...matchWhere, aiScore: { not: null } }, _count: { _all: true } }),
    prisma.opportunity.groupBy({ by: ["source"], where: { matches: { some: matchWhere } }, _count: { _all: true } }),
    prisma.application.findMany({
      where: { profileId, profile: { userId }, ...operation },
      select: { stage: true, source: true, sentAt: true, respondedAt: true, interviewedAt: true, match: { select: { aiScore: true } } },
    }),
    prisma.application.count({ where: { profileId, profile: { userId }, ...operation, ...AWAITING_PERSON } }),
  ]);

  const stages = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const a of apps) stages[a.stage]++;

  // Semanas de segunda a domingo, no fuso do perfil.
  const local = zonedParts(now, timeZone);
  const monday = addDays(local, 1 - local.weekday);
  const weeks: WeekPoint[] = Array.from({ length: WEEKS }, (_, i) => ({ start: zonedTimeToUtc(addDays(monday, (i - WEEKS + 1) * 7), 0, timeZone), sent: 0, interviews: 0 }));
  const weekOf = (d: Date | null) => (d && d >= weeks[0]!.start && d <= now ? weeks.findLast((w) => w.start <= d) : undefined);

  const sources = new Map<string, SourceRow>();
  const row = (source: string) => {
    let r = sources.get(source);
    if (!r) sources.set(source, (r = { source, found: 0, sent: 0, responded: 0, interviews: 0 }));
    return r;
  };
  for (const g of matchesBySource) row(g.source).found = g._count._all;

  let [sent, responded, interviews] = [0, 0, 0];
  const scored: number[] = [];
  for (const a of apps) {
    if (a.match?.aiScore != null) scored.push(a.match.aiScore);
    if (!a.sentAt) continue;
    const r = row(a.source);
    sent++;
    r.sent++;
    const week = weekOf(a.sentAt);
    if (week) week.sent++;
    if (a.respondedAt) {
      responded++;
      r.responded++;
    }
    if (a.interviewedAt) {
      interviews++;
      r.interviews++;
      const w = weekOf(a.interviewedAt);
      if (w) w.interviews++;
    }
  }

  const scores = BANDS.map((b) => ({
    key: b.key,
    label: b.label,
    found: scoreGroups.filter((g) => g.aiScore! >= b.min && g.aiScore! <= b.max).reduce((sum, g) => sum + g._count._all, 0),
    applied: scored.filter((s) => s >= b.min && s <= b.max).length,
  }));

  return {
    found,
    analyzed,
    total: apps.length,
    stages,
    prepared: stages.SELECTED + stages.RESUME_READY + stages.AWAITING_APPROVAL,
    awaiting,
    sent,
    responded,
    interviews,
    approved: stages.APPROVED,
    averageScore: scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null,
    weeks,
    sources: [...sources.values()].sort((a, b) => b.interviews - a.interviews || b.responded - a.responded || b.sent - a.sent || b.found - a.found),
    scores,
  };
}

/** Contagem rápida para o painel inicial. */
export async function applicationOverview(userId: string, profileId: string) {
  const groups = await prisma.application.groupBy({ by: ["stage"], where: { profileId, profile: { userId } }, _count: { _all: true } });
  const count = (stages: readonly Stage[]) => groups.filter((g) => stages.includes(g.stage)).reduce((sum, g) => sum + g._count._all, 0);
  const [awaiting, sentTotal, interviewTotal] = await Promise.all([
    prisma.application.count({ where: { profileId, profile: { userId }, ...AWAITING_PERSON } }),
    prisma.application.count({ where: { profileId, profile: { userId }, sentAt: { not: null } } }),
    prisma.application.count({ where: { profileId, profile: { userId }, interviewedAt: { not: null } } }),
  ]);
  return {
    total: count(STAGES),
    preparing: count(["SELECTED", "RESUME_READY", "AWAITING_APPROVAL"]),
    awaiting,
    inProgress: count(["SENT", "CONFIRMED", "UNDER_REVIEW", "INTERVIEW"]),
    interviewsNow: count(["INTERVIEW"]),
    sentTotal,
    interviewTotal,
  };
}
