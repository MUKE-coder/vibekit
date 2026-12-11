# Task: integrate Zenith analytics into this Next.js — App Router app

You are working inside an existing Next.js — App Router codebase written in TypeScript. Add Zenith
analytics to it, following the contract in this document exactly.

**Read this whole document before you write any code.** Every API, endpoint, environment
variable and file path you need is specified below. Zenith is a small, self-hosted product
and its surface is not in your training data — so if something you want to use is not
listed here, it does not exist. Do not guess at package names, entry points, or options.

## What Zenith is

Zenith is a self-hosted, privacy-first web analytics service. One deployment tracks many
sites. Relevant properties:

- **Cookieless.** The visitor identifier is a daily-rotating hash derived server-side from
  the request. No cookie is set and no identifier is stored, so the site needs **no consent
  banner**. Do not add one, and do not wire the tracker into an existing consent manager.
- **Two keys per site.** A public `siteKey` that ships in the page and may only _write_
  events, and a secret `apiKey` that may _read_ analytics and must stay server-side.
- **The tracker is ~1 KB** and tracks client-side route changes on its own. There is no
  pageview call for you to write.

## Ground rules (these are not negotiable)

1. **Never let `apiKey` or `jwtSecret` reach the browser.** They are read server-side
   only. If you find yourself importing the Zenith config into client code, stop — you have
   taken a wrong turn.
2. **Do not invent module paths.** The package exports exactly four entry points, listed
   below. There is no `zenith-analytics/vue`, no `zenith-analytics/sveltekit`, no
   `zenith-analytics/express`.
3. **Do not add a cookie banner or consent gate.** See above — there is nothing to consent
   to, and gating the tracker behind consent would silently break it.
4. **Do not commit secrets.** The config file below is written to hold _no_ secret values —
   it reads every one of them from `process.env`. Keep it that way: never inline an api
   key, a password hash or a signing secret into it, and never add a fallback value for
   one. The secrets belong in the environment, and only there.
5. **If a step below is impossible in this codebase, say so and stop.** Do not substitute a
   different analytics library, and do not write a stub that pretends to work.

## The real API surface

The npm package is `zenith-analytics`. Its entry points, in full:

| Import                    | Runs    | Contains                                                                                                                                      |
| ------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `zenith-analytics`        | Server  | `createHandler`, `resolveConfig`, `trackerScriptProps`, `trackerScriptTag`, `generateSecret`. Holds secrets — never import into browser code. |
| `zenith-analytics/client` | Browser | `track()`. No config, no secrets, never throws.                                                                                               |
| `zenith-analytics/next`   | Server  | `<Analytics />`, `createZenithRoute` (App Router), `createZenithApiRoute` (Pages Router).                                                     |
| `zenith-analytics/react`  | Server  | `<Analytics />` alone, for server-rendered React that is not Next.js.                                                                         |

It also ships a CLI, `npx zenith`, with two commands: `init` (scaffolds `config/zenith.ts`
and the dashboard route) and `hash` (generates a bcrypt password hash).

The service also speaks plain HTTP, which is what the tracker script uses:

| Endpoint                                                                                                      | Method | Auth                      | Purpose                                                     |
| ------------------------------------------------------------------------------------------------------------- | ------ | ------------------------- | ----------------------------------------------------------- |
| `https://analytics.gritframework.dev/track.js`                                                                | GET    | none                      | The tracker script itself.                                  |
| `https://analytics.gritframework.dev/api/collect`                                                             | POST   | `site_key` in the body    | Record one event. Answers `204` with no body. CORS is open. |
| `https://analytics.gritframework.dev/api/stats/{summary,timeseries,pages,referrers,geo,tech,events,realtime}` | GET    | `X-Zenith-API-Key` header | Read analytics. **Server-side only.**                       |

The `/api/collect` body is:

```json
{
  "site_key": "zk_...",
  "url": "https://example.com/pricing?utm_source=x",
  "referrer": "https://news.ycombinator.com/",
  "name": "pageview",
  "props": {}
}
```

`name` is `"pageview"` or a custom event name. The server derives the path, UTM
parameters and visitor hash itself, so send the full URL and let it parse.

## Environment variables

Add these to the app's environment file. **Do not invent values** — the user copies the
first three from their Zenith console's Setup tab, where they were generated. Leave
placeholders and tell the user to fill them in.

```ini
ZENITH_URL=https://analytics.gritframework.dev
ZENITH_SITE_KEY=zk_the_public_site_key
ZENITH_API_KEY=zk_the_secret_api_key
ZENITH_PW_HASH=$2b$10$...        # from: npx zenith hash
ZENITH_JWT_SECRET=...            # 32+ chars, e.g. openssl rand -base64 32
```

Only `ZENITH_SITE_KEY` and `ZENITH_URL` may be exposed to the browser. If this
framework requires a prefix for public variables (`NEXT_PUBLIC_`, `PUBLIC_`, `VITE_`),
apply it to **those two only** — never to the api key or the signing secret.

## Steps

### 1. Install and scaffold

```bash
npm install zenith-analytics
npx zenith init      # writes config/zenith.ts + the dashboard route
npx zenith hash      # bcrypt hash for ZENITH_PW_HASH, if you need the dashboard
```

`init` detects the router. Let it write the files rather than hand-rolling them, then
verify what it wrote against the steps below.

### 2. Create the config

Write this file. It holds **no secrets** — it names them and reads them from the
environment — so it is safe to commit:

```ts
// config/zenith.ts
import type { ZenithConfig } from "zenith-analytics";

// PUBLIC by design: both values ship inside the tracking snippet on every page,
// and the site key only authorizes writing events.
export const ZENITH_PUBLIC = {
  backendUrl: process.env.ZENITH_URL || "https://zenith.example.com",
  siteKey: process.env.ZENITH_SITE_KEY || "zk_the_public_site_key",
};

// The public half plus the three secrets. Server-side only. Note the secrets
// have no fallback values — absent from the environment means undefined.
export const ZENITH_CONFIG: Partial<ZenithConfig> = {
  ...ZENITH_PUBLIC,
  apiKey: process.env.ZENITH_API_KEY, // reads analytics
  dashboardPath: "/analytics-dashboard",
  protected: true,
  passwordHash: process.env.ZENITH_PW_HASH, // gates the dashboard
  jwtSecret: process.env.ZENITH_JWT_SECRET, // signs the session cookie
  siteDomain: "example.com",
};

// createZenithRoute validates its config at module load and throws on missing
// secrets — correct for a production deploy, fatal for a local build without
// env vars. The dashboard route mounts the real handler only when this is true.
export function zenithDashboardReady(): boolean {
  return Boolean(
    ZENITH_CONFIG.apiKey &&
    ZENITH_CONFIG.passwordHash &&
    ZENITH_CONFIG.jwtSecret,
  );
}
```

**The two exports are not interchangeable.** `ZENITH_PUBLIC` goes to the tracker;
`ZENITH_CONFIG` goes to the dashboard route and nowhere else. Do not collapse them into
one object, and do not pass `ZENITH_CONFIG` to `<Analytics />` — that is precisely the
mistake the split exists to prevent.

Set `siteDomain` to the domain actually being measured, and `dashboardPath` to wherever
the dashboard should live. If you change `dashboardPath`, the route file path in the
dashboard step must change to match.

### 3. Add the tracker to the root layout

```tsx
// app/layout.tsx
import { Analytics } from "zenith-analytics/next";

import { ZENITH_PUBLIC } from "@/config/zenith";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics config={ZENITH_PUBLIC} />
      </body>
    </html>
  );
}
```

Pass `ZENITH_PUBLIC`, never `ZENITH_CONFIG`. The component reads only `backendUrl`
and `siteKey`, so the public half is all it can use.

Pageviews depend on `ZENITH_SITE_KEY` being present at **build time**: a prerendered page
runs `<Analytics />` during `next build`, so a key supplied only at run time is baked out
of the HTML and records nothing. Make sure the variable is set before the build. If the user
wants a missing key to fail the build rather than ship a page with no tracker, add the
`required` prop — `<Analytics config={ZENITH_PUBLIC} required />` throws at render instead
of warning.

**This component must render on the server.** A root layout already does, so the code above
is correct — but do not move it into a `"use client"` component, and do not lazy-load it.
Two separate reasons converge on that rule:

- The tracker snippet is **inlined** into the HTML and finds its configuration through
  `document.currentScript`, which the browser only sets while executing a script it
  parsed from the document. A script injected later by client-side React never runs.
- Inside a client component, React serializes **every field of the object you passed** into
  the browser payload. Passing `ZENITH_PUBLIC` means there is nothing there to leak; that
  is the whole reason it is a separate export.

### 4. Custom events

Import `track` from the **browser-safe** entry point in client components only:

```ts
"use client";
import { track } from "zenith-analytics/client";

track("signup", { plan: "pro", seats: 3 });
track("checkout", { total: 4900, currency: "usd" });
track("newsletter"); // properties are optional
```

Property values may be strings, numbers, or booleans. `zenith-analytics/client` holds no
secrets and **never throws** — a failed analytics call cannot break the page it measures —
and calls made before the script loads are queued.

Identify the two or three actions in this codebase that actually matter (signup, purchase,
key form submissions) and instrument those. Do not blanket-instrument every button.

### 5. The domain-native dashboard

This is the part that makes Zenith worth self-hosting: a page **on this app's own domain**
that shows the site's analytics, same-origin and password-gated. The proxy re-authenticates
each request server-side and forwards it to Zenith with the api key attached, so the key
never reaches the browser.

**This is a route you create.** Nothing exists at the dashboard path until the file below
does — there is no middleware, no plugin and no auto-mounting.

The file path is not free-form. It must be:

```text
app/analytics-dashboard/[[...zenith]]/route.ts
     └────────┬────────┘ └─────┬─────┘ └───┬───┘
              │                │           └─ a Route Handler, not page.tsx
              │                └───────────── optional catch-all: double
              │                               brackets and three dots
              └────────────────────────────── must equal dashboardPath from
                                              config/zenith.ts, minus the slash
```

**If you changed `dashboardPath`, change this folder name to match.** `dashboardPath:
"/zenith"` means `app/zenith/[[...zenith]]/route.ts`. A mismatch 404s the URL while the
handler underneath works perfectly, which is a genuinely confusing failure — so check it.
The `[[...zenith]]` segment must be an _optional_ catch-all (double brackets): a
single-bracket `[...zenith]` does not match the bare path, and the dashboard would 404 at
its own front door.

`npx zenith init` already wrote this file. Verify it matches:

```ts
// app/analytics-dashboard/[[...zenith]]/route.ts
import { createZenithRoute } from "zenith-analytics/next";

import { ZENITH_CONFIG, zenithDashboardReady } from "@/config/zenith";

// Without this, Next could statically render the route at build time and
// serve every visitor the same cached page — fatal for a password gate.
export const dynamic = "force-dynamic";

const notConfigured = () =>
  new Response("Zenith dashboard is not configured on this deployment.", {
    status: 503,
  });

// Secrets present → the real dashboard proxy. Absent (local dev, CI) → a
// plain 503 instead of createZenithRoute's intentional startup throw.
const handlers = zenithDashboardReady()
  ? createZenithRoute(ZENITH_CONFIG)
  : { GET: async () => notConfigured(), POST: async () => notConfigured() };

export const { GET, POST } = handlers;
```

Two things here are **not optional**:

- `export const dynamic = "force-dynamic"`. Do not remove it.
- The `zenithDashboardReady()` guard. `createZenithRoute` validates its config when the
  module loads and throws if a secret is missing — right in production, but it also runs
  during `next build`, so a machine without the env vars would fail the build over a
  dashboard nobody is looking at. Do **not** "fix" that by adding fallback values for the
  secrets in `config/zenith.ts`; the guard is the fix.

Tracking is unaffected by the guard — `<Analytics />` only ever receives
`ZENITH_PUBLIC`, so pageviews keep working with or without the dashboard secrets.

## Verification — do this, do not assume

1. Run the app and load a page. In the browser devtools Network tab, confirm a `POST` to `/api/collect` that answers **204**.
2. View source and confirm the tracker snippet is in the served HTML — not injected later by client JS. If it is missing from view-source, it is rendering in the wrong place.
3. Search the built client bundle (`dist/`, or `.next/`) for the **secret** values — the api key, the password hash, the signing secret. The public site key may legitimately appear there; **any hit on the other three is a bug you must fix**, not a warning.
4. Trigger one custom event and confirm a second `POST` to `/api/collect` with your event `name` in the body.
5. Open the `dashboardPath` on the app's own origin. You should get the password gate, and the correct password should let you through to the analytics. A **503** means the readiness guard fired: one of `ZENITH_API_KEY`, `ZENITH_PW_HASH` or `ZENITH_JWT_SECRET` is missing from that environment — fill it in, do not weaken the guard.

If pageviews do not arrive: check the snippet is in the **deployed** build rather than only
locally, confirm `ZENITH_SITE_KEY` matches the key in the Zenith console, and remember an
ad blocker will block your own requests.

## Known failure modes

- **Do not** move `<Analytics />` into a `"use client"` component — it stops working, and if it is ever handed `ZENITH_CONFIG` instead of `ZENITH_PUBLIC` it leaks the secrets into the browser payload.
- **Do not** pass `ZENITH_CONFIG` to `<Analytics />`. The tracker gets `ZENITH_PUBLIC`, always.
- **Do not** delete `export const dynamic = "force-dynamic"` from the dashboard route.
- **Do not** name the dashboard route folder something other than `dashboardPath`. `app/<dashboardPath>/[[...zenith]]/route.ts` — and it is `route.ts`, not `page.tsx`.
- **Do not** add a cookie consent banner, or gate the tracker behind an existing one.
- **Do not** put the api key or signing secret anywhere the browser can reach — that includes `NEXT_PUBLIC_*`, `PUBLIC_*` and `VITE_*` variables.
- **Do not** call a pageview tracker on route change. The snippet already hooks history; a manual call double-counts every navigation.
- **Do not** swap in a different analytics package because something was awkward. Report the problem instead.
- **Do not** commit the `.env` file. `config/zenith.ts` _is_ committable — but only because it holds no secret values. Keep it that way.
- **Do not** add a fallback value for `ZENITH_API_KEY`, `ZENITH_PW_HASH` or `ZENITH_JWT_SECRET` to make a build pass. A missing secret must stay `undefined` so the readiness guard can see it.

## Reference

**This document is self-contained — treat it as the specification.** Do not go looking for
the Zenith package on the public internet to fill in gaps, and do not fall back on how
other analytics libraries usually work. If something genuinely is not covered here, ask the
user rather than guessing.

The corresponding pages on the Zenith docs site, if the user wants to read further, are
`/docs/nextjs`, `/docs/script` (any framework), `/docs/tracking`, `/docs/keys` and
`/docs/dashboard`.

When you are done, summarise: which files you changed, which environment variables the user
must still fill in, and anything you could not complete.
