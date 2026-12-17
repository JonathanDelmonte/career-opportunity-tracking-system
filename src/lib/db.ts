import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { env } from "./env";

const globalForPrisma = globalThis as unknown as { __farolPrisma?: PrismaClient };

function createClient() {
  const adapter = new PrismaPg({ connectionString: env().DATABASE_URL });
  return new PrismaClient({ adapter });
}

/** Cliente Prisma compartilhado (instância única por processo). */
export const prisma: PrismaClient = globalForPrisma.__farolPrisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.__farolPrisma = prisma;

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
