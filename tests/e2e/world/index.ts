import { writeFileSync } from "node:fs";
import { prisma } from "@/lib/db";
import { PRIVACY_POLICY_VERSION, privacyPolicyChanges } from "@/modules/auth/consent";
import { createReport } from "@/modules/market/reports/service";
import { PASSWORD } from "../../integration/helpers";
import { assertTestDatabaseUrl } from "../../test-env";
import { seedAna, seedJobSearch, seedMinor } from "./accounts";
import { seedApplications } from "./applications";
import { seedEvents } from "./events";
import { seedMarket } from "./market";

/** Monta o mundo fictício num banco vazio e escreve num JSON (E2E_WORLD) o que os roteiros precisam saber dele. */
async function seed() {
  const ana = await seedAna();
  const search = await seedJobSearch(ana);
  const { jobs, applications } = await seedApplications(ana, search);
  const [caio, { events, operations }] = await Promise.all([seedMinor(), seedEvents(ana)]);
  await seedMarket();
  const report = await createReport(ana.userId, ana.profileId, { kind: "COUNTRIES", countries: ["BR", "PT", "DE", "US"], occupation: "desenvolvimento-de-software" });
  /** Versões antigas da política e quantas mudanças vieram depois de cada uma. */
  const changes = Object.fromEntries(["2026-12-22.3", "2026-12-22.2", "2026-12-22", "2026-12-21", "2026-12-20"].map((v) => [v, privacyPolicyChanges([v]).length]));
  return { password: PASSWORD, policy: { version: PRIVACY_POLICY_VERSION, changes }, ana, caio, jobs, applications, events, operations: { jobs: search, ...operations }, report: report.id };
}

export type World = Awaited<ReturnType<typeof seed>>;

assertTestDatabaseUrl(process.env.DATABASE_URL);
writeFileSync(process.env.E2E_WORLD!, JSON.stringify(await seed(), null, 2));
await prisma.$disconnect();
