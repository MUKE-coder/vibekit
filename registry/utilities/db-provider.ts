/**
 * Resolves the database connection strings for whichever Postgres host the
 * project uses, and tells you when they are wrong.
 *
 * Every host here speaks the same Postgres and uses the same Prisma client, so
 * switching between them is a connection string, not a code change. What
 * actually differs is the variable names and, more importantly, the pooling,
 * and that is where projects break:
 *
 *   A POOLED url at runtime, a DIRECT url for migrations.
 *
 * Get that backwards and the failure is confusing in both directions. Run
 * migrations through a transaction pooler and they fail or half-apply, because
 * a pooler cannot hold the advisory lock and session state a migration needs.
 * Serve traffic on a direct connection and the database runs out of
 * connections once there is more than a trickle of load, with errors that look
 * like the application leaking.
 *
 * Usage:
 *   import { resolveDatabaseUrls } from "@/lib/db-provider";
 *   const { runtimeUrl, migrationUrl, provider } = resolveDatabaseUrls();
 *
 * Prisma reads `env("DATABASE_URL")` from schema.prisma at generate time, so
 * this does not replace that. It is the check that the right variables are set
 * and the single place the per-host rules are written down.
 *
 * Env:
 *   DATABASE_PROVIDER   neon | vercel-postgres | supabase | postgres
 *                       (default: neon)
 */

export type DatabaseProvider = "neon" | "vercel-postgres" | "supabase" | "postgres";

export type ResolvedDatabase = {
  provider: DatabaseProvider;
  /** Pooled. Use for the application. */
  runtimeUrl: string;
  /** Direct, unpooled. Use for `prisma migrate` and `prisma db push`. */
  migrationUrl: string;
  /** True when the two are the same, which is fine locally and wrong in production. */
  sameConnection: boolean;
};

type Rule = {
  /** Env vars to try for the pooled runtime connection, in order. */
  runtime: string[];
  /** Env vars to try for the direct migration connection, in order. */
  migration: string[];
  /** What to tell someone whose variables are missing. */
  hint: string;
};

const RULES: Record<DatabaseProvider, Rule> = {
  neon: {
    runtime: ["DATABASE_URL", "POSTGRES_PRISMA_URL"],
    migration: ["DIRECT_DATABASE_URL", "DATABASE_URL_UNPOOLED", "DATABASE_URL"],
    hint:
      "In the Neon console open Connect. The default string contains '-pooler' and is " +
      "the one for DATABASE_URL. Switch the dialog to a direct connection to get the " +
      "one for DIRECT_DATABASE_URL.",
  },
  "vercel-postgres": {
    runtime: ["POSTGRES_PRISMA_URL", "DATABASE_URL"],
    migration: ["POSTGRES_URL_NON_POOLING", "DIRECT_DATABASE_URL", "DATABASE_URL"],
    hint:
      "Run `vercel env pull .env.local` after adding the Postgres integration. It writes " +
      "POSTGRES_PRISMA_URL and POSTGRES_URL_NON_POOLING, which are the pooled and direct " +
      "strings respectively.",
  },
  supabase: {
    runtime: ["DATABASE_URL", "POSTGRES_PRISMA_URL"],
    migration: ["DIRECT_DATABASE_URL", "DATABASE_URL"],
    hint:
      "In Supabase open Project Settings then Database. The pooled string uses port 6543 " +
      "and belongs in DATABASE_URL. The direct string uses port 5432 and belongs in " +
      "DIRECT_DATABASE_URL.",
  },
  postgres: {
    runtime: ["DATABASE_URL"],
    migration: ["DIRECT_DATABASE_URL", "DATABASE_URL"],
    hint: "Set DATABASE_URL to your Postgres connection string.",
  },
};

function activeProvider(): DatabaseProvider {
  const raw = (process.env.DATABASE_PROVIDER ?? "neon").trim().toLowerCase();
  if (raw in RULES) return raw as DatabaseProvider;
  throw new Error(
    `DATABASE_PROVIDER is "${raw}", which is not one of: ${Object.keys(RULES).join(", ")}. ` +
      "MongoDB is not in this list on purpose: it needs a different Prisma provider and " +
      "a different schema, so it is not a drop-in swap.",
  );
}

function firstSet(names: string[]): { name: string; value: string } | null {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return { name, value };
  }
  return null;
}

/** Looks like a pooled connection string, per each host's own convention. */
export function looksPooled(url: string): boolean {
  return /-pooler|pgbouncer=true|:6543\//.test(url);
}

/**
 * Resolves both connection strings, or throws naming the variable to set and
 * where to get it. Fails closed: a half-configured database is worse found at
 * startup than on the first query a user makes.
 */
export function resolveDatabaseUrls(): ResolvedDatabase {
  const provider = activeProvider();
  const rule = RULES[provider];

  const runtime = firstSet(rule.runtime);
  if (!runtime) {
    throw new Error(
      `No database connection string found. Set ${rule.runtime[0]}.\n${rule.hint}`,
    );
  }

  const migration = firstSet(rule.migration) ?? runtime;

  return {
    provider,
    runtimeUrl: runtime.value,
    migrationUrl: migration.value,
    sameConnection: migration.value === runtime.value,
  };
}

/**
 * The two mistakes worth refusing to deploy with. Call from a startup check or
 * from the pre-deploy review, not on every request.
 *
 * Returns the problems rather than throwing, so a caller can report all of
 * them at once instead of one per run.
 */
export function auditDatabaseConfig(): string[] {
  const problems: string[] = [];

  let resolved: ResolvedDatabase;
  try {
    resolved = resolveDatabaseUrls();
  } catch (err) {
    return [err instanceof Error ? err.message : String(err)];
  }

  const { runtimeUrl, migrationUrl, sameConnection, provider } = resolved;

  // In production, serving traffic on a direct connection is how a serverless
  // app exhausts the database's connection limit under load.
  if (process.env.NODE_ENV === "production" && !looksPooled(runtimeUrl)) {
    problems.push(
      `The runtime connection for ${provider} does not look pooled. A serverless ` +
        "deployment opens a connection per instance, so this will exhaust the " +
        "database's connection limit under load. Use the pooled string.",
    );
  }

  // Migrating through a pooler fails or half-applies.
  if (!sameConnection && looksPooled(migrationUrl)) {
    problems.push(
      "The migration connection looks pooled. A transaction pooler cannot hold the " +
        "advisory lock a migration needs, so migrations fail or apply partially. Use " +
        "the direct string for DIRECT_DATABASE_URL.",
    );
  }

  if (sameConnection && process.env.NODE_ENV === "production") {
    problems.push(
      "The same connection string is used for the application and for migrations. " +
        "One of the two is wrong in production: set DIRECT_DATABASE_URL to the direct " +
        "string.",
    );
  }

  return problems;
}
