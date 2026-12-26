import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { classifyPending, notRemote } from "@/modules/search/filter";
import { areaLabel, UNKNOWN_AREA } from "@/modules/sources/areas";
import { ABROAD, JOB_KINDS, kindCategories, kindOf, NO_PLACE, OTHER_CATEGORIES, placeFilterLabel, REMOTE, type JobKind, type OpportunityFilters } from "./filters";

/** As vagas de um perfil por tipo, área e lugar: os filtros da lista e a contagem de cada um. */

type Where = Prisma.OpportunityWhereInput;

function kindWhere(kind: JobKind): Where {
  const categories = [...kindCategories(kind)];
  return categories.length ? { category: { in: categories } } : { OR: [{ category: null }, { category: { notIn: [...OTHER_CATEGORIES] } }] };
}

function placeWhere(place: string, home: string): Where {
  if (place === REMOTE) return { workMode: "REMOTE" };
  if (place === NO_PLACE) return { AND: [notRemote, { countryCodes: { isEmpty: true } }] };
  if (place === ABROAD) return { AND: [notRemote, { countryCodes: { isEmpty: false } }, { NOT: { countryCodes: { has: home } } }] };
  return { AND: [notRemote, { countryCodes: { has: place } }] };
}

/** O que os filtros pedem da vaga. `home` é o país da pessoa, para "fora do país". */
export function postingFilter(f: Partial<Pick<OpportunityFilters, "kinds" | "areas" | "place" | "q">>, home: string): Where {
  const and: Where[] = [];
  if (f.kinds?.length) and.push({ OR: f.kinds.map(kindWhere) });
  if (f.areas?.length) and.push({ OR: [{ area: { in: f.areas } }, ...(f.areas.includes(UNKNOWN_AREA) ? [{ area: null }] : [])] });
  if (f.place) and.push(placeWhere(f.place, home));
  if (f.q) and.push({ OR: [{ title: { contains: f.q, mode: "insensitive" } }, { company: { contains: f.q, mode: "insensitive" } }] });
  return { AND: and };
}

export interface Slice<K extends string = string> {
  key: K;
  count: number;
}

export interface JobBreakdown {
  total: number;
  /** Na ordem dos filtros, só os que têm vagas. */
  kinds: Slice<JobKind>[];
  /** Da maior para a menor, com a área não identificada no fim. */
  areas: Slice[];
  /** Remotas e cada país, do maior para o menor, com as que não dizem o lugar no fim. Uma vaga em dois países conta nos dois. */
  places: Slice[];
  /** Presenciais ou híbridas só em outros países. */
  abroad: number;
}

/** Do maior para o menor e, nos empates, pelo nome, com `last` no fim. */
const ranked = (counts: Map<string, number>, last: string, label: (key: string) => string): Slice[] =>
  [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => Number(a.key === last) - Number(b.key === last) || b.count - a.count || label(a.key).localeCompare(label(b.key), "pt-BR"));

/** Conta as vagas encontradas que passam em `match`. */
export async function jobBreakdown(match: Prisma.OpportunityMatchWhereInput, home: string): Promise<JobBreakdown> {
  await classifyPending();
  const where = { matches: { some: match } } satisfies Where;
  const count = { _count: { _all: true } } as const;
  const [subjects, placeRows] = await Promise.all([
    prisma.opportunity.groupBy({ by: ["category", "area"], where, ...count }),
    prisma.opportunity.groupBy({ by: ["workMode", "countryCodes"], where, ...count }),
  ]);
  const add = (counts: Map<string, number>, key: string, n: number) => counts.set(key, (counts.get(key) ?? 0) + n);
  const [kinds, areas, places] = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];
  for (const r of subjects) {
    add(kinds, kindOf(r.category), r._count._all);
    add(areas, r.area ?? UNKNOWN_AREA, r._count._all);
  }
  let abroad = 0;
  for (const r of placeRows) {
    const n = r._count._all;
    if (r.workMode === "REMOTE") add(places, REMOTE, n);
    else if (!r.countryCodes.length) add(places, NO_PLACE, n);
    else {
      for (const country of new Set(r.countryCodes)) add(places, country, n);
      if (!r.countryCodes.includes(home)) abroad += n;
    }
  }
  return {
    total: subjects.reduce((sum, r) => sum + r._count._all, 0),
    kinds: JOB_KINDS.flatMap((key) => (kinds.get(key) ? [{ key, count: kinds.get(key)! }] : [])),
    areas: ranked(areas, UNKNOWN_AREA, areaLabel),
    places: ranked(places, NO_PLACE, (key) => placeFilterLabel(key, home)),
    abroad,
  };
}
