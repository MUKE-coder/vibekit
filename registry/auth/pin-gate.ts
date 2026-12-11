/**
 * A lock on the front door of a single-owner app. NOT user authentication.
 *
 * Plenty of useful apps have exactly one user: a personal tracker, a household
 * ledger, an internal tool for one operator. Better Auth is the right answer
 * the moment there are accounts, roles or anything addressed per person, and
 * this file is the right answer when there are none and the only requirement
 * is that the internet cannot read your data. It is deliberately small, and it
 * is written down here so nobody reaches the same conclusion and then invents
 * it with `if (pin === process.env.PIN)`, which is the version this exists to
 * prevent.
 *
 * WHAT IT IS NOT. It proves the visitor knows one shared secret. It does not
 * identify anybody, so there is no user id to scope a query by, which has a
 * consequence worth stating plainly: EVERY row in the database belongs to the
 * one owner, and this gate is the only thing between the internet and all of
 * it. There is no such thing here as a route that is merely "less sensitive".
 * Any route handler, server component, server action or cron endpoint that
 * touches data calls `requirePin()` first, with no exceptions for read-only
 * routes and none for the ones you think nobody will guess. A PIN gate with
 * one unguarded GET is a public database.
 *
 * The moment the answer to "whose row is this?" stops being "the owner's",
 * this file is the wrong tool. Migrate to Better Auth rather than adding a
 * second PIN.
 *
 * Usage:
 *   // One time, to mint the hash for your .env.local:
 *   //   node -e "import('./lib/pin-gate.js').then(m=>m.hashPin('1234').then(console.log))"
 *   // Or in a scratch route. Put the output in APP_PIN_HASH.
 *
 *   // In every protected server component or route handler:
 *   import { requirePin } from "@/lib/pin-gate";
 *   await requirePin();            // redirects to /unlock when not unlocked
 *
 *   // In the unlock action:
 *   const result = await verifyPin(formData.get("pin"));
 *   if (!result.ok) return { error: result.message };
 *   await createPinSession();
 *   redirect("/");
 *
 * Env:
 *   APP_PIN_HASH     scrypt hash from hashPin(). NEVER the PIN itself.
 *   APP_PIN_SECRET   32+ random bytes, signs the session cookie.
 *                    openssl rand -base64 32
 *   APP_PIN_TTL_HOURS   optional, default 720 (30 days)
 *
 * Prisma model this needs, for the lockout counter:
 *
 *   model PinAttempt {
 *     id          String    @id
 *     failedCount Int       @default(0)
 *     lockedUntil DateTime?
 *     updatedAt   DateTime  @updatedAt
 *   }
 *
 * The counter lives in Postgres rather than in a module-level Map because a
 * serverless deployment runs many instances and discards them: an in-memory
 * counter gives an attacker a fresh allowance per cold start, which is no
 * lockout at all. Upstash would also work, but the database is already there
 * and a personal app should not need a second service to lock its own door.
 */

import {
  createHmac,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";

/**
 * Promise wrapper around scrypt, written out rather than produced by
 * promisify: promisify's types collapse to the three-argument overload, which
 * drops the options object, and the cost parameters are the entire reason to
 * prefer scrypt over a plain hash.
 */
function scrypt(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, keylen, options, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

const COOKIE = "app_pin";
const ROW_ID = "singleton";
const KEY_LENGTH = 32;
const SCRYPT = { N: 16384, r: 8, p: 1 } as const;

/** Failed attempts before the door stops answering, and for how long. */
const MAX_FAILURES = 5;
const LOCKOUT_MINUTES = 15;

/* ------------------------------------------------------------------ hashing */

/**
 * Hashes a PIN for APP_PIN_HASH. Run once, by hand, and store the output.
 *
 * The salt is per-hash and travels in the string, so two owners with the same
 * PIN do not share a hash and a stolen hash cannot be looked up in a table of
 * precomputed scrypt outputs for "1234".
 */
export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pin.normalize("NFKC"), salt, KEY_LENGTH, SCRYPT);
  return [
    "scrypt",
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString("base64"),
    key.toString("base64"),
  ].join("$");
}

/** Constant-time compare that tolerates different lengths instead of throwing. */
function sameBytes(a: Buffer, b: Buffer): boolean {
  // timingSafeEqual throws on a length mismatch, which would turn a wrong
  // length into a 500 and leak the right one. Comparing lengths first leaks
  // only the length, which the format already fixes.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Checks a PIN against APP_PIN_HASH in constant time.
 *
 * Returns false for a malformed hash rather than throwing, so a mangled env
 * var locks the owner out instead of granting entry. Fails closed.
 */
async function pinMatches(pin: string): Promise<boolean> {
  const stored = process.env.APP_PIN_HASH?.trim();
  if (!stored) {
    throw new Error(
      "APP_PIN_HASH is not set. Generate it with hashPin() and put it in " +
        ".env.local. Never store the PIN itself.",
    );
  }

  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4], "base64");
    expected = Buffer.from(parts[5], "base64");
  } catch {
    return false;
  }
  if (expected.length !== KEY_LENGTH) return false;

  const actual = await scrypt(pin.normalize("NFKC"), salt, KEY_LENGTH, { N, r, p });
  return sameBytes(actual, expected);
}

/* ------------------------------------------------------------------ lockout */

type Attempt = { failedCount: number; lockedUntil: Date | null };

async function readAttempt(): Promise<Attempt> {
  const row = await db.pinAttempt.findUnique({ where: { id: ROW_ID } });
  return { failedCount: row?.failedCount ?? 0, lockedUntil: row?.lockedUntil ?? null };
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; message: string; lockedUntil?: Date; attemptsLeft?: number };

/**
 * Verifies a submitted PIN, counting failures and locking the door.
 *
 * The lockout is checked BEFORE the hash comparison, so a locked gate costs an
 * attacker a database read and no scrypt work, and so the lock cannot be
 * worked around by continuing to guess through it.
 *
 * Takes unknown rather than string because this is called straight from a form
 * action, where the value is whatever was posted.
 */
export async function verifyPin(submitted: unknown): Promise<VerifyResult> {
  const now = new Date();
  const attempt = await readAttempt();

  if (attempt.lockedUntil && attempt.lockedUntil > now) {
    return {
      ok: false,
      message: "Too many wrong attempts. Try again later.",
      lockedUntil: attempt.lockedUntil,
    };
  }

  const pin = typeof submitted === "string" ? submitted.trim() : "";

  // An empty submission is still a failed attempt. Treating it as a no-op
  // would hand out unlimited free guesses to anything that posts nothing.
  const matched = pin.length > 0 && (await pinMatches(pin));

  if (matched) {
    // Only a success clears the counter, and it clears it completely.
    await db.pinAttempt.upsert({
      where: { id: ROW_ID },
      create: { id: ROW_ID, failedCount: 0, lockedUntil: null },
      update: { failedCount: 0, lockedUntil: null },
    });
    return { ok: true };
  }

  const failedCount = attempt.failedCount + 1;
  const locked = failedCount >= MAX_FAILURES;
  const lockedUntil = locked
    ? new Date(now.getTime() + LOCKOUT_MINUTES * 60_000)
    : null;

  await db.pinAttempt.upsert({
    where: { id: ROW_ID },
    create: { id: ROW_ID, failedCount, lockedUntil },
    // Reset the count when the lock is applied, so the next lock needs another
    // full run of failures rather than triggering on every single attempt.
    update: { failedCount: locked ? 0 : failedCount, lockedUntil },
  });

  if (locked) {
    return {
      ok: false,
      message: "Too many wrong attempts. Try again later.",
      lockedUntil: lockedUntil ?? undefined,
    };
  }

  return {
    ok: false,
    message: "Wrong PIN.",
    attemptsLeft: MAX_FAILURES - failedCount,
  };
}

/* ------------------------------------------------------------------ session */

function secret(): Buffer {
  const raw = process.env.APP_PIN_SECRET?.trim();
  if (!raw || raw.length < 32) {
    throw new Error(
      "APP_PIN_SECRET must be set to at least 32 characters. Generate one with " +
        "`openssl rand -base64 32`. Without it the session cookie cannot be " +
        "signed, and an unsigned cookie is one a visitor writes themselves.",
    );
  }
  return Buffer.from(raw, "utf8");
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function ttlMs(): number {
  const hours = Number(process.env.APP_PIN_TTL_HOURS ?? 720);
  return (Number.isFinite(hours) && hours > 0 ? hours : 720) * 3_600_000;
}

/**
 * Marks this browser as unlocked, for APP_PIN_TTL_HOURS.
 *
 * The expiry is inside the signed payload, not just in the cookie's Max-Age.
 * Max-Age is a request to the browser and nothing stops a client from keeping
 * and replaying the value forever, so the server has to carry its own copy of
 * when this stops being valid.
 */
export async function createPinSession(): Promise<void> {
  const expiresAt = Date.now() + ttlMs();
  const payload = String(expiresAt);
  const jar = await cookies();

  jar.set(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(ttlMs() / 1000),
  });
}

/** Signs out this browser. */
export async function destroyPinSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE);
}

/**
 * True when this browser holds a valid, unexpired, correctly signed cookie.
 *
 * Every failure path returns false. There is no branch here that lets a
 * malformed or unsigned cookie through, which is the whole job.
 */
export async function isUnlocked(): Promise<boolean> {
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  if (!raw) return false;

  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return false;

  const payload = raw.slice(0, dot);
  const provided = raw.slice(dot + 1);

  let ok: boolean;
  try {
    ok = sameBytes(Buffer.from(provided, "base64url"), Buffer.from(sign(payload), "base64url"));
  } catch {
    return false;
  }
  if (!ok) return false;

  const expiresAt = Number(payload);
  if (!Number.isFinite(expiresAt)) return false;

  return expiresAt > Date.now();
}

/**
 * The guard. Call at the top of every protected server component, route
 * handler, server action and cron endpoint.
 *
 * Redirects by default, which is what a page wants. Pass { mode: "throw" } in
 * a route handler, where a redirect to an HTML page is a confusing response to
 * a fetch, and catch it as a 401.
 */
export async function requirePin(
  options: { mode?: "redirect" | "throw"; to?: string } = {},
): Promise<void> {
  if (await isUnlocked()) return;

  if (options.mode === "throw") {
    throw new Error("Locked");
  }
  redirect(options.to ?? "/unlock");
}

/**
 * Changes the PIN, given the current one.
 *
 * Returns the new hash to write to APP_PIN_HASH: this does not edit the
 * environment, because the environment is not writable at runtime on any host
 * worth deploying to, and a function that pretended otherwise would appear to
 * work locally and silently not work in production.
 *
 * Every existing session stays valid, since they are signed with
 * APP_PIN_SECRET and not with the PIN. Rotate APP_PIN_SECRET as well to sign
 * every browser out, which is what you want if the old PIN leaked.
 */
export async function changePin(
  currentPin: unknown,
  newPin: string,
): Promise<{ ok: true; hash: string } | { ok: false; message: string }> {
  if (newPin.trim().length < 4) {
    return { ok: false, message: "A PIN needs at least 4 characters." };
  }

  const check = await verifyPin(currentPin);
  if (!check.ok) return { ok: false, message: check.message };

  return { ok: true, hash: await hashPin(newPin.trim()) };
}
