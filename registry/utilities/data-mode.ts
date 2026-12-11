/**
 * One switch that says whether this project talks to real services yet.
 *
 * A VibeKit project normally needs Neon, Upstash, object storage, email and
 * payment credentials before the first useful screen renders. For a personal
 * tool or the first afternoon of any project that is setup friction with
 * nothing to show for it, so DATA_MODE=local lets the optional integrations
 * stand in for themselves: uploads go to disk, the cache lives in memory,
 * email lands in a folder you can open.
 *
 * What it deliberately does NOT do is swap the database. Postgres stays
 * Postgres. `DATABASE_PROVIDER=postgres` already points at any connection
 * string, including a local one, and the schema is then identical to
 * production. SQLite would mean a second schema: Prisma's SQLite provider has
 * no enums and no scalar lists, so the moment a model uses either, the two
 * schemas diverge and local stops predicting production. That is a worse
 * problem than typing a connection string once. See references/local-first.md
 * for the local Postgres recipe.
 *
 * Usage:
 *   import { isLocalMode, requireRealService } from "@/lib/data-mode";
 *
 *   if (isLocalMode()) {
 *     // stand in for the thing
 *   }
 *
 *   // In a payment handler, where pretending is not acceptable:
 *   requireRealService("Stripe checkout");
 *
 * Env:
 *   DATA_MODE   local | production   (default: production)
 *
 * The default is production, which means nothing changes for a project that
 * never sets it. Local mode is opt-in on purpose: defaulting the other way
 * would silently route a developer who DOES have real credentials to a local
 * folder, and they would find out when a file they uploaded was not there.
 */

import path from "node:path";

export type DataMode = "local" | "production";

const MODES: readonly DataMode[] = ["local", "production"];

/**
 * The active mode, or throws when DATA_MODE is set to something else.
 *
 * Refuses local mode in a production build. A deployed app in local mode
 * writes uploads onto a container filesystem that is discarded on the next
 * deploy and keeps its cache in an instance that does not survive a cold
 * start, so the data loss is real and silent. A typo in a dashboard
 * environment variable is a normal mistake, and this is where it stops.
 */
export function dataMode(): DataMode {
  const raw = (process.env.DATA_MODE ?? "production").trim().toLowerCase();

  if (!MODES.includes(raw as DataMode)) {
    throw new Error(
      `DATA_MODE is "${raw}", which is not one of: ${MODES.join(", ")}.`,
    );
  }

  const mode = raw as DataMode;

  if (mode === "local" && process.env.NODE_ENV === "production") {
    throw new Error(
      "DATA_MODE=local in a production build. Local mode keeps uploads and " +
        "cache on the instance filesystem, which a serverless deployment " +
        "discards between requests and deploys, so data written this way is " +
        "lost without an error. Set DATA_MODE=production and configure the " +
        "real services, or remove the variable.",
    );
  }

  return mode;
}

/** True when the optional integrations are standing in for themselves. */
export function isLocalMode(): boolean {
  return dataMode() === "local";
}

/**
 * Refuses to run in local mode, naming what asked.
 *
 * For the operations where a stand-in is not a kindness. Taking a payment,
 * sending a password reset to a real address or issuing a signed upload URL a
 * third party will call cannot be faked without the result being a lie, so the
 * handler stops here rather than reporting success for something that did not
 * happen.
 */
export function requireRealService(what: string): void {
  if (isLocalMode()) {
    throw new Error(
      `${what} needs real credentials and DATA_MODE is local. Local mode ` +
        "stands in for storage, cache and email, but not for this: a success " +
        "here would be reported for something that never happened. Set " +
        "DATA_MODE=production and configure the service.",
    );
  }
}

/**
 * Where local mode keeps what it writes. One directory, so `.gitignore` needs
 * one line and deleting it is a clean reset.
 *
 * Absolute, resolved from the working directory, which in Next.js is the
 * project root for both `next dev` and `next build`.
 */
export function localStateDir(): string {
  const override = process.env.DATA_MODE_DIR?.trim();
  return path.resolve(process.cwd(), override || ".vibekit/local");
}

/**
 * Joins a caller-supplied key under the local state directory, refusing
 * anything that escapes it.
 *
 * Keys reach this from upload code and from the route that serves local files
 * back, which means they can carry `../` and, on Windows, a drive letter or a
 * backslash. Resolving first and then checking the prefix catches all of
 * those, where inspecting the key as text does not.
 */
export function localPath(subdir: string, key: string): string {
  const root = path.join(localStateDir(), subdir);
  const full = path.resolve(root, key);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;

  if (full !== root && !full.startsWith(rootWithSep)) {
    throw new Error(`Refusing a key that escapes the local directory: ${key}`);
  }

  return full;
}
