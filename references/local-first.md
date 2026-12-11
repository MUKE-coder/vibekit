# Local-first development, and apps with one user

Read this when a project does not need the full stack yet, or does not need it
at all. Two situations, one document, because they usually arrive together:
somebody is building a personal tool and does not want to open five dashboards
before the first screen renders.

What it covers:

1. `DATA_MODE=local`, which lets storage, cache and email stand in for
   themselves so the app runs with no credentials.
2. The single-owner lock, for an app whose only user is the person who built
   it, where Better Auth is more machinery than the problem needs.

The rest of `master_prompt.md` still applies. Local mode changes which
services are reachable, not any rule about how the code is written.

## 1. The switch

```bash
# .env.local
DATA_MODE=local
```

That is the whole setting. It is read by `@/lib/data-mode`, which the storage,
cache and email helpers consult themselves, so there is no second variable to
remember.

```bash
pnpm dlx shadcn@latest add MUKE-coder/vibekit/data-mode
```

Absent, the mode is `production`, which means an existing project that never
sets it behaves exactly as before. Local mode is opt-in on purpose: defaulting
the other way would quietly send a developer who does have real credentials to
a local folder, and they would discover it when a file they uploaded was not
there.

### What stands in, and what does not

| Service | In local mode | Why |
|---|---|---|
| Object storage | Writes to `.vibekit/local/uploads` | `storage-local` implements the same adapter as R2 and S3, so the upload flow is the real one |
| Cache | A `Map` in the process | No Upstash round trip, and `withCache` behaves the same from the caller's side |
| Email | Logged instead of sent | Already how `send-email` worked with `RESEND_DEV_PREVIEW`; local mode turns it on |
| Database | **Unchanged. Still Postgres.** | See below, this is the important one |
| Payments | **Refuses to run** | `requireRealService("Stripe checkout")`. A faked success here is a lie |

The database is the exception and the reason this section exists. Local mode
does not swap it, and that is deliberate rather than unfinished.

### Why the database stays Postgres

The obvious move is SQLite, and `@prisma/adapter-better-sqlite3` is real, so it
looks available. It is not a drop-in:

- Prisma's SQLite provider has **no enums**. A `status Status` field has to
  become a `String`.
- It has **no scalar lists**. A `tags String[]` has to become a join table or
  a delimited string.
- Native column types (`@db.Uuid`, `@db.Decimal`) do not carry over.
- `provider` is a schema-level setting, so supporting both means two schema
  files.

So the moment a model uses an enum or an array, the local schema and the
production schema are different schemas. Local stops predicting production,
which removes the only reason to run locally in the first place. `master_prompt.md`
rule 6 already says this about MongoDB, and it is true here for the same
reason.

Run a local Postgres instead. It is one command and the schema stays identical:

```yaml
# docker-compose.yml
services:
  db:
    image: postgres:17
    environment:
      POSTGRES_PASSWORD: localdev
      POSTGRES_DB: app
    ports: ["5432:5432"]
    volumes: ["pgdata:/var/lib/postgresql/data"]
volumes:
  pgdata:
```

```bash
# .env.local
DATA_MODE=local
DATABASE_PROVIDER=postgres
DATABASE_URL=postgres://postgres:localdev@localhost:5432/app
```

`DATABASE_PROVIDER=postgres` already exists in `db-provider` and points at any
connection string, so nothing new is needed to support this. Then
`pnpm db:push` and the schema is live.

No Docker available? Use a free Neon branch. It is still a connection string,
it still needs no code change, and a throwaway branch costs nothing. That is
one dashboard instead of five, which was the actual complaint.

### Seeding

An empty database makes every screen look broken, so local mode is worth very
little without rows. `seed-factory` is the primitive for this:

```bash
pnpm dlx shadcn@latest add MUKE-coder/vibekit/seed-factory
```

Seed the edge cases, not twenty tidy records. The long name that wraps, the
missing avatar, the zero-item list, the amount with no decimals, the row that
is soft-deleted. Those are the states a layout breaks on, and the point of
seeding is to meet them before a user does.

### Before going to production

`dataMode()` throws when `DATA_MODE=local` is set in a production build,
because local mode keeps uploads and cache on the instance filesystem, which a
serverless deployment discards between requests and deploys. The data loss
would be real and silent, so it fails closed instead.

That check is the floor, not the checklist:

- [ ] `DATA_MODE` removed from production environment variables
- [ ] A real `STORAGE_PROVIDER` set, and an upload tested after deploy
- [ ] `UPSTASH_REDIS_REST_URL` and token set, or caching deliberately dropped
- [ ] `RESEND_API_KEY` set, and one real email received
- [ ] `.vibekit/` in `.gitignore`
- [ ] `app/api/local-uploads/` deleted, or left knowing it answers 404

## 2. Apps with exactly one user

Plenty of useful apps have one user: a personal tracker, a household ledger, a
tool for one operator. They have no accounts, no roles and nobody to invite,
but the data is still on the internet and still needs a lock.

The failure mode this prevents is not the absence of auth. It is the version
people write instead:

```ts
// Every one of these is wrong.
if (pin === process.env.APP_PIN) { /* ... */ }      // timing, and plaintext
cookies().set("unlocked", "true");                   // the visitor writes this
localStorage.setItem("pin_ok", "1");                 // not a server check at all
```

Use the primitive:

```bash
pnpm dlx shadcn@latest add MUKE-coder/vibekit/pin-gate
```

It gives you a scrypt-hashed PIN in `APP_PIN_HASH`, an HMAC-signed `httpOnly`
cookie that carries its own expiry, constant-time comparison, and a failure
counter that survives a cold start because it lives in Postgres rather than in
a module-level variable.

### The thing to understand about it

**It is a lock, not an identity.** It proves the visitor knows one shared
secret. It does not say who they are, so there is no user id and nothing to
scope a query by, which has one consequence worth stating plainly:

> Every row belongs to the one owner, and the gate is the only thing between
> the internet and all of it.

So there is no such thing here as a route that is merely less sensitive. Every
route handler, server component, server action and cron endpoint that touches
data calls `requirePin()` first. No exemption for read-only routes, and none
for the ones nobody will guess. A PIN gate with one unguarded `GET` is a public
database.

```ts
// app/page.tsx
import { requirePin } from "@/lib/pin-gate";

export default async function Page() {
  await requirePin();              // redirects to /unlock
  const entries = await db.entry.findMany();
  return <Entries entries={entries} />;
}
```

```ts
// app/api/entries/route.ts
import { requirePin } from "@/lib/pin-gate";

export async function GET() {
  // A redirect to an HTML page is a confusing answer to a fetch, so throw
  // here and map it to a 401.
  try {
    await requirePin({ mode: "throw" });
  } catch {
    return Response.json({ error: "Locked" }, { status: 401 });
  }
  return Response.json(await db.entry.findMany());
}
```

### When to stop using it

The moment the answer to "whose row is this?" stops being "the owner's". A
second person, a shared link, a client who sees only their own invoices: all of
those need identity, and identity is Better Auth. Do not add a second PIN, and
do not add a `userId` column while keeping the gate. Migrate.

### The unlock screen

It is a form with one field, and the UX laws still apply to it: one filled
button, a 44px target, and a press acknowledged inside 100ms. Two specifics
worth getting right:

- **Say how many attempts are left** once one has failed. `verifyPin` returns
  `attemptsLeft` for this. Silence makes a typo feel like a lockout.
- **When locked, say when it lifts**, not just that it is locked.
  `lockedUntil` is returned for the same reason.

`references/ux-laws.md` covers the rest.
