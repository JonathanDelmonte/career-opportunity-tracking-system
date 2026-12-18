import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * A CLI do Prisma (migrações) usa a conexão direta ao banco quando houver uma: na Neon, o
 * DATABASE_URL passa pelo pooler, e o DATABASE_URL_UNPOOLED vai direto ao servidor, como as
 * migrações exigem. A aplicação em si sempre usa o DATABASE_URL (src/lib/db.ts).
 */
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url },
});
