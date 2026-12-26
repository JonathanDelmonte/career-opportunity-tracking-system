import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { claimFeedIfDue, ensureFeedRows, recordFeedFailure, recordFeedSuccess } from "@/modules/search/feed-state";
import { BOARD_SOURCES, SEARCHABLE_SOURCES, SourceError } from "@/modules/sources/types";
import * as eurostat from "./connectors/eurostat";
import { readLanguages } from "./connectors/github";
import { readIbge } from "./connectors/ibge";
import { readIlostat } from "./connectors/ilostat";
import { readAi, readRemote, readSectors } from "./connectors/indeed";
import { readOecdTax } from "./connectors/oecd";
import { readOns } from "./connectors/ons";
import { readSnapshot } from "./connectors/snapshot";
import { readStatcan, readStatcanEmployment } from "./connectors/statcan";
import { readSurvey } from "./connectors/survey";
import { readWorldbank } from "./connectors/worldbank";
import { DATASET_KEYS, MARKET_DATASETS, isDataset, type DatasetKey } from "./datasets";
import { isIndicator } from "./indicators";
import { occupationFromTitle } from "./occupations";
import { isoWeek } from "./periods";
import type { DatasetReading, Fact, Observation } from "./types";
import { vacancyObservations, type VacancyForStats } from "./vacancies";

/** Leitura das fontes de mercado: cada uma no seu intervalo, com troca de todos os números de uma vez. */

/**
 * Fontes de vagas que entram nas contagens. Ficam de fora a Adzuna, que exige licença comercial, o Jooble, que não
 * trata do assunto, a ONU, que não permite obras derivadas, e o IEL: quase só estágios, que puxariam para baixo o nível
 * e a formação pedidos no Brasil.
 */
const NOT_COUNTED: ReadonlySet<string> = new Set(["adzuna", "jooble", "iel", "un"]);
export const COUNTABLE_SOURCES: string[] = [...SEARCHABLE_SOURCES.filter((s) => !NOT_COUNTED.has(s)), ...BOARD_SOURCES];
/** Semanas guardadas das contas do Farol, para mostrar a evolução. */
const KEEP_WEEKS = 104;

interface Reader {
  read: (now: Date) => Promise<DatasetReading>;
  /** Menos números que isso indica que a fonte mudou de formato. */
  min: number;
}

const READERS: Record<DatasetKey, Reader> = {
  worldbank: { read: readWorldbank, min: 700 },
  ilostat: { read: readIlostat, min: 400 },
  eurostat_ict: { read: eurostat.readIct, min: 200 },
  eurostat_ads: { read: eurostat.readAds, min: 150 },
  eurostat_vacancies: { read: eurostat.readVacancies, min: 120 },
  eurostat_earnings: { read: eurostat.readEarnings, min: 40 },
  eurostat_tax: { read: eurostat.readTax, min: 30 },
  oecd_tax: { read: readOecdTax, min: 300 },
  ibge_census: { read: readIbge, min: 24 },
  statcan_employment: { read: readStatcanEmployment, min: 10 },
  statcan_vacancies: { read: readStatcan, min: 100 },
  ons_vacancies: { read: readOns, min: 36 },
  indeed_sectors: { read: readSectors, min: 1000 },
  indeed_remote: { read: readRemote, min: 800 },
  indeed_ai: { read: readAi, min: 300 },
  github_languages: { read: readLanguages, min: 500 },
  bls: { read: () => readSnapshot("bls"), min: 100 },
  onet: { read: () => readSnapshot("onet"), min: 200 },
  ashe: { read: () => readSnapshot("ashe"), min: 60 },
  jobbank: { read: () => readSnapshot("jobbank"), min: 60 },
  so_salaries: { read: () => readSnapshot("so_salaries"), min: 300 },
  so_technologies: { read: readSurvey, min: 200 },
  farol_vacancies: { read: readVacancies, min: 1 },
};

// ───────────────────────────── Vagas lidas pelo Farol ─────────────────────────────

const PAGE = 500;

/** Vagas públicas de tecnologia abertas. O texto, que é a parte pesada, só é lido quando o título é da área. */
async function* openTechVacancies(): AsyncGenerator<VacancyForStats> {
  let cursor: string | undefined;
  for (;;) {
    const page = await prisma.opportunity.findMany({
      // As repetidas em outra fonte contam uma vez.
      where: { source: { in: COUNTABLE_SOURCES }, ownerProfileId: null, closedAt: null, canonicalId: null },
      select: { id: true, title: true, company: true, countryCodes: true, remoteScope: true, workMode: true, seniority: true, language: true, requiredLanguages: true, visaSponsorship: true, tags: true },
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const tech = page.filter((v) => occupationFromTitle(v.title));
    const texts = new Map((await prisma.opportunity.findMany({ where: { id: { in: tech.map((v) => v.id) } }, select: { id: true, description: true } })).map((v) => [v.id, v.description]));
    for (const v of tech) yield { ...v, description: texts.get(v.id) ?? null };
    if (page.length < PAGE) return;
    cursor = page.at(-1)!.id;
  }
}

async function readVacancies(now: Date): Promise<DatasetReading> {
  return { observations: await vacancyObservations(openTechVacancies(), isoWeek(now)), releasedAt: now.toISOString().slice(0, 10) };
}

// ───────────────────────────── Gravação ─────────────────────────────

/** Normaliza para o banco e tira repetições (vale o primeiro número). */
export function toRows(dataset: DatasetKey, observations: readonly Observation[]): Fact[] {
  const rows = new Map<string, Fact>();
  for (const o of observations) {
    if (!isIndicator(o.indicator)) throw new Error(`Indicador fora do catálogo: ${o.indicator}`);
    if (!Number.isFinite(o.value)) continue;
    const row = {
      dataset,
      indicator: o.indicator,
      country: o.country,
      occupation: o.occupation ?? "",
      segment: o.segment ?? "",
      period: o.period,
      value: o.value,
      currency: o.currency ?? null,
      sample: o.sample ?? null,
      flag: o.flag ?? null,
    };
    const key = [row.indicator, row.country, row.occupation, row.segment, row.period].join("|");
    if (!rows.has(key)) rows.set(key, row);
  }
  return [...rows].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, row]) => row);
}

const CHUNK = 1000;
/** Uma fonte que encolhe mais que isso de uma leitura para outra mudou de formato ou falhou pela metade. */
const MAX_SHRINK = 0.5;

/** Troca os números de uma fonte. Nas contas do Farol, só os da semana. */
export async function storeReading(key: DatasetKey, reading: DatasetReading, now: Date): Promise<{ rows: number; changed: boolean }> {
  const own = MARKET_DATASETS[key].mode === "own";
  const rows = toRows(key, reading.observations);
  const label = MARKET_DATASETS[key].provider;
  if (rows.length < READERS[key].min) throw new SourceError(`${label}: a resposta veio com menos números que o esperado. Valem os da leitura anterior.`, "invalid_response");
  const contentHash = createHash("sha256").update(JSON.stringify([reading.releasedAt, rows])).digest("hex");
  const previous = await prisma.marketDataset.findUnique({ where: { key } });
  if (previous?.contentHash === contentHash) {
    await prisma.marketDataset.update({ where: { key }, data: { readAt: now } });
    return { rows: previous.rowCount, changed: false };
  }
  if (!own && previous && rows.length < previous.rowCount * MAX_SHRINK)
    throw new SourceError(`${label}: a resposta veio com menos da metade dos números da leitura anterior, que continua valendo.`, "invalid_response");
  const releasedAt = reading.releasedAt ? new Date(`${reading.releasedAt}T00:00:00Z`) : null;
  const rowCount = await prisma.$transaction(
    async (tx) => {
      await tx.marketObservation.deleteMany({ where: own ? { dataset: key, period: rows[0]!.period } : { dataset: key } });
      for (let i = 0; i < rows.length; i += CHUNK) await tx.marketObservation.createMany({ data: rows.slice(i, i + CHUNK) });
      if (own) {
        const oldest = isoWeek(new Date(now.getTime() - KEEP_WEEKS * 7 * 86_400_000));
        await tx.marketObservation.deleteMany({ where: { dataset: key, period: { lt: oldest } } });
      }
      const total = own ? await tx.marketObservation.count({ where: { dataset: key } }) : rows.length;
      const data = { releasedAt, contentHash, rowCount: total, readAt: now, changedAt: now };
      await tx.marketDataset.upsert({ where: { key }, create: { key, ...data }, update: data });
      return total;
    },
    { timeout: 45_000, maxWait: 10_000 },
  );
  return { rows: rowCount, changed: true };
}

// ───────────────────────────── Agenda ─────────────────────────────

export const feedKey = (key: DatasetKey) => `market:${key}`;
export const datasetOf = (feed: string): DatasetKey | null => {
  const key = feed.replace(/^market:/, "");
  return isDataset(key) ? key : null;
};

/** Depois de uma falha, a primeira nova tentativa é em uma hora; as seguintes, cada vez mais espaçadas, até um dia. */
const RETRY_MINUTES = 30;

export const ensureMarketFeeds = (): Promise<void> => ensureFeedRows(DATASET_KEYS.map((key) => ({ key: feedKey(key), source: "market", ref: key, label: MARKET_DATASETS[key].label })));

export interface DatasetResult {
  key: DatasetKey;
  status: "ok" | "error" | "skipped";
  changed: boolean;
}

/** Lê uma fonte, se já passou o intervalo dela. */
export async function refreshDataset(key: DatasetKey, now = new Date()): Promise<DatasetResult> {
  const feed = feedKey(key);
  if (!(await claimFeedIfDue(feed, now))) return { key, status: "skipped", changed: false };
  try {
    const { rows, changed } = await storeReading(key, await READERS[key].read(now), now);
    await recordFeedSuccess(feed, { now, intervalMinutes: MARKET_DATASETS[key].everyDays * 24 * 60, itemCount: rows });
    return { key, status: "ok", changed };
  } catch (err) {
    const { consecutiveErrors } = await prisma.sourceFeed.findUniqueOrThrow({ where: { key: feed }, select: { consecutiveErrors: true } });
    await recordFeedFailure(feed, err, { now, intervalMinutes: RETRY_MINUTES, consecutiveErrors });
    return { key, status: "error", changed: false };
  }
}
