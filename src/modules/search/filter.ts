import "server-only";
import { COUNTRY_CODES } from "@/lib/countries";
import { prisma } from "@/lib/db";
import { REGIONS } from "@/lib/regions";
import type { Prisma } from "@/generated/prisma/client";
import { UNKNOWN_AREA } from "@/modules/sources/areas";
import { detectArea } from "@/modules/sources/detect-area";
import { expandScope } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";
import type { MatchOptions, PreparedCriteria } from "./matching";

/**
 * As regras de `matchPosting` escritas para o banco, que assim devolve só as vagas que servem, em vez da lista
 * inteira (o plano gratuito limita o que sai dele por mês). O salário fica só com `matchPosting`.
 */

type Where = Prisma.OpportunityWhereInput;
type WordField = "titleWords" | "tagWords" | "placeWords" | "descriptionWords";

interface WordSource {
  title: string;
  tags: readonly string[];
  locationText: string | null;
  description: string | null;
}

/** Palavras entre espaços, para "java" não achar "javascript". Cada uma só precisa aparecer uma vez: a ordem não conta. */
const spaced = (text: string | null) => {
  const words = [...new Set(normalizeText(text).split(" "))].join(" ");
  return words && ` ${words} `;
};

/** As palavras da vaga nas colunas em que o banco procura. */
export function postingWords(p: WordSource) {
  return { titleWords: spaced(p.title), tagWords: spaced(p.tags.join(" ")), placeWords: spaced(p.locationText), descriptionWords: spaced(p.description) };
}

const BATCH = 500;
const CLASSIFY_LOCK = 7_201;

/**
 * Classifica as vagas que ainda não têm área: as de antes de ela existir ou todas, se uma migração mandar refazer.
 * O anúncio é o mesmo, então `updatedAt` não muda.
 */
export async function classifyPending(): Promise<number> {
  let done = 0;
  while (await prisma.opportunity.findFirst({ where: { area: null }, select: { id: true } })) {
    const count = await prisma.$transaction(async (tx) => {
      // Uma de cada vez: duas rodadas ao mesmo tempo travariam as mesmas linhas em ordens diferentes.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLASSIFY_LOCK})`;
      const rows = await tx.opportunity.findMany({ where: { area: null }, select: { id: true, title: true, tags: true, locationText: true, description: true }, take: BATCH });
      const words = rows.map(postingWords);
      return tx.$executeRaw`
        UPDATE "Opportunity" o SET "area" = v."area", "titleWords" = v."title", "tagWords" = v."tags", "placeWords" = v."place", "descriptionWords" = v."description"
        FROM unnest(${rows.map((r) => r.id)}::text[], ${rows.map((r) => detectArea(r.title, r.tags))}::text[], ${words.map((w) => w.titleWords)}::text[],
          ${words.map((w) => w.tagWords)}::text[], ${words.map((w) => w.placeWords)}::text[], ${words.map((w) => w.descriptionWords)}::text[]) AS v("id", "area", "title", "tags", "place", "description")
        WHERE o."id" = v."id"`;
    }, { maxWait: 10_000, timeout: 30_000 });
    done += count;
    if (!count) break;
  }
  return done;
}

/** Igual a um dos valores. Sem o `not: null`, um campo vazio daria nulo no banco, e o contrário do filtro (`NOT`) também o deixaria de fora. */
const among = <T extends string>(values: T[]) => ({ in: values, not: null });
const hasWords = (field: WordField, words: readonly string[]): Where => ({ AND: words.map((w) => ({ [field]: { contains: ` ${w} ` } })) });
export const notRemote: Where = { OR: [{ workMode: null }, { workMode: { not: "REMOTE" } }] };
/** Regiões que têm algum dos países. "Qualquer país" tem todos. */
const regionsWith = (countries: readonly string[]) =>
  REGIONS.filter((region) => {
    const inside = expandScope([region]);
    return region === "WORLDWIDE" || countries.some((c) => inside.has(c));
  });

/** Vagas abertas que atendem aos critérios. */
export function postingWhere(c: PreparedCriteria, now: Date, { explicit = false }: MatchOptions = {}): Where {
  const and: Where[] = [{ OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] }];

  const searched: WordField[] = c.searchDescription ? ["titleWords", "tagWords", "descriptionWords"] : ["titleWords", "tagWords"];
  if (c.keywordTokens.length) and.push({ OR: c.keywordTokens.flatMap((words) => searched.map((field) => hasWords(field, words))) });
  if (c.excludedTokens.length) and.push({ NOT: { OR: c.excludedTokens.map((words) => hasWords("titleWords", words)) } });

  if (c.workModes.length) and.push({ OR: [{ workMode: among(c.workModes) }, ...(c.workModes.some((m) => m !== "REMOTE") ? [{ workMode: null }] : [])] });
  if (c.countrySet.size) {
    const wanted = [...c.countrySet];
    and.push({
      OR: [
        { workMode: among(["REMOTE"]), OR: [{ remoteScope: { isEmpty: true } }, { remoteScope: { hasSome: [...wanted, ...regionsWith(wanted)] } }] },
        { ...notRemote, countryCodes: { hasSome: wanted } },
      ],
    });
  }
  if (c.excludedSet.size) {
    const allowed = COUNTRY_CODES.filter((country) => !c.excludedSet.has(country));
    and.push({
      OR: [
        { workMode: among(["REMOTE"]), OR: [{ remoteScope: { isEmpty: true } }, { remoteScope: { hasSome: [...allowed, ...regionsWith(allowed)] } }] },
        { AND: [notRemote, { OR: [{ countryCodes: { isEmpty: true } }, { countryCodes: { hasSome: allowed } }] }] },
      ],
    });
  }
  if (c.places.length)
    and.push({
      OR: [
        { workMode: among(["REMOTE"]) },
        ...c.places.map(({ names, country }): Where => ({
          AND: [{ OR: names.map((name) => hasWords("placeWords", name)) }, ...(country ? [{ OR: [{ countryCodes: { isEmpty: true } }, { countryCodes: { has: country } }] }] : [])],
        })),
      ],
    });

  if (c.areas.length) and.push({ OR: [{ area: among(c.areas) }, ...(explicit ? [] : [{ area: null }, { area: UNKNOWN_AREA }])] });
  if (c.contractTypes.length) and.push({ OR: [{ contractType: among(c.contractTypes) }, ...(explicit ? [] : [{ contractType: null }])] });
  if (c.seniorities.length) and.push({ OR: [{ seniority: among(c.seniorities) }, ...(explicit ? [] : [{ seniority: null }])] });
  if (c.languages.length) and.push({ OR: [{ language: null }, { language: { in: c.languages } }] });
  if (c.maxAgeDays) and.push({ OR: [{ postedAt: null }, { postedAt: { gte: new Date(now.getTime() - c.maxAgeDays * 86_400_000) } }] });
  return { closedAt: null, AND: and };
}
