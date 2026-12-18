import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { env } from "./env";
import { logger } from "./logger";

const globalForPrisma = globalThis as unknown as { __farolPrisma?: PrismaClient };

function createClient() {
  const adapter = new PrismaPg(
    { connectionString: env().DATABASE_URL },
    {
      // Bancos serverless (Neon) encerram conexões ociosas ao suspender; o pool descarta a
      // conexão e abre outra na próxima consulta. Registrar ajuda a diagnosticar.
      onPoolError: (err) => logger.warn({ err: err.message }, "conexão ociosa com o banco foi encerrada"),
    },
  );
  return new PrismaClient({ adapter });
}

/** Cliente Prisma compartilhado (instância única por processo). */
export const prisma: PrismaClient = globalForPrisma.__farolPrisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.__farolPrisma = prisma;

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
