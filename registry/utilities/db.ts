import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "./generated/prisma/client";

/**
 * Prisma client singleton. The instance is cached on `globalThis` so
 * Next.js's dev-server hot-reload doesn't open a new pool on every
 * file save (which exhausts Postgres connections in a few minutes).
 *
 *   import { db } from "@/lib/db";
 *   const users = await db.user.findMany();
 *
 * Wire any Prisma client extensions (soft-delete, audit, tenantScope)
 * here so every import path receives the same enhanced instance.
 *
 * Requires `output = "../lib/generated/prisma"` in your schema, and a flat root
 * layout (there is no `src/`). The import carries the `/client` suffix because
 * that is the entry Prisma v7 generates: there is no index file beside it. If
 * your client generates elsewhere, fix the import path.
 *
 * The adapter is not optional. Prisma v7 takes the connection string from the
 * client rather than from a `url` in the datasource block, so a client built
 * without one does not type check and would not connect if it did.
 *
 * Env:
 *   DATABASE_URL   the pooled connection string
 */

function connectionString(): string {
  const value = process.env.DATABASE_URL?.trim();
  if (!value) {
    throw new Error(
      "DATABASE_URL is not set. Prisma v7 reads the connection string here " +
        "rather than from the schema, so there is no fallback: run " +
        "`pnpm run env:check` to see what is missing.",
    );
  }
  return value;
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: connectionString() }),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const db: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
