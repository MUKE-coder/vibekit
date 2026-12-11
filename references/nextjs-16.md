# Next.js 16: the stable feature set

Read this when you are making a route fast, choosing a cache, writing a `<Link>`,
or adding a page transition.

Everything in this file is **stable**. The experimental list at the bottom is
there so you can recognise and refuse it: Next.js blog posts present experimental
and stable features side by side without labelling either, so the only reliable
test is whether the feature lives under the `experimental` key.

## Versions

```
next      16.5.1      react  19.3.1      react-dom  19.3.1
node      >= 20.9.0   typescript  5.9    tailwind   v4
```

Pin these. Do not use `next@canary`, even though the Next.js blog's own upgrade
command does: canary is how that team ships, not how you ship a client's app.

React 19.3 is the floor, not a preference. `<ViewTransition>` and
`addTransitionType` became stable in 19.3 and do not exist in 19.1.

## The two config keys

```ts
// next.config.ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
```

Both are top-level, not under `experimental`. `cacheComponents` stabilised in
16.0 (it was `experimental.dynamicIO`, then `experimental.cacheComponents`).
`partialPrefetching` arrived in 16.3 and requires `cacheComponents`.

Turn both on in Phase 1. Everything else in this file depends on them, and
retrofitting them to a finished app means revisiting every route's data access.

What they buy you: a route gets a prerendered shell of static, cached and
fallback UI, dynamic content streams in through Suspense, and Next.js prefetches
that shell for visible links before the click. The shell is what makes a
navigation feel instant.

## Making a navigation instant

The technique is one sentence: **get the dynamic data access below a Suspense
boundary, so everything above it can go in the shell.**

```tsx
// app/settings/workspace/page.tsx

// Before: the whole page waits on the session and the team fetch, so nothing
// can be prefetched and the user sees a blank route after the click.
export default async function WorkspacePage() {
  const session = await getServerSession();
  const team = await fetchTeam(session);

  return (
    <SettingsPageLayout>
      <SettingsHeader title="Workspace" />
      <TeamSettings team={team} />
    </SettingsPageLayout>
  );
}
```

```tsx
// After: the layout and header are in the shell and arrive instantly. Only
// TeamSettings waits, behind its own skeleton.
export default function WorkspacePage() {
  return (
    <SettingsPageLayout>
      <SettingsHeader title="Workspace" />
      <Suspense fallback={<WorkspaceSkeleton />}>
        <WorkspaceContent />
      </Suspense>
    </SettingsPageLayout>
  );
}

async function WorkspaceContent() {
  const session = await getServerSession();
  const team = await fetchTeam(session);
  return <TeamSettings team={team} />;
}
```

Note what changed: `page.tsx` is no longer `async`. That is the tell. A route
whose default export is `async` and awaits something before returning JSX has
nothing to put in the shell.

**A blocking dependency in the root layout blocks every route in the app.** If
`app/layout.tsx` awaits a session, no route in the app can be instant. Move the
read down into the components that use it.

### Nest Suspense boundaries, do not use siblings

```tsx
// Wrong: two sibling boundaries resolve independently and shove each other
// down the page as they land. That is measurable layout shift.
<Suspense fallback={<DetailSkeleton />}>
  <Detail id={id} />
</Suspense>
<Suspense fallback={<RepliesSkeleton />}>
  <Replies id={id} />
</Suspense>
```

```tsx
// Right: nested. The page settles top down, and replies cannot move the detail.
<Suspense fallback={<DropDetailSkeleton />}>
  <DropDetail id={id} />
  <Suspense fallback={<RepliesSkeleton />}>
    <Replies id={id} />
  </Suspense>
</Suspense>
```

## Choosing a cache

Three directives, and picking the wrong one is either a privacy bug or a wasted
cache. Decide by **who is allowed to see the result**.

| Directive | Stored | Use for |
|---|---|---|
| `'use cache: remote'` | Shared across all users and server instances | Public data: a product, a published template, a blog post |
| `'use cache: private'` | The one user's browser | Personalized data: their settings, their dashboard, their usage |
| `'use cache'` | Memory of one instance | Short-lived memoisation inside a single render path |

```ts
// lib/queries/drops.ts
import { cacheLife, cacheTag } from "next/cache";

async function getDrop(id: string) {
  "use cache: remote";
  cacheTag(`drop-${id}`);
  cacheLife("hours");

  const row = await db.drop.findUnique({ where: { id } });
  if (!row) notFound();
  return row;
}
```

```tsx
// Personalized, so it must not go in a shared cache.
async function AdvancedSettings({ scope }: { scope: string }) {
  "use cache: private";
  cacheLife({ stale: 300 });
  cacheTag("settings:advanced");

  return <AdvancedSettingsContent scope={scope} />;
}
```

**The function's arguments are part of the cache key.** That is why `scope` is a
parameter above rather than read from inside: pass the thing that makes the
result different, or you will serve one user's data to another.

Never put personalized data in `'use cache: remote'`. On a shared cache that is
a cross-user data leak, and it is the exact failure the `private` variant exists
to prevent.

**Self-hosting caveat:** under a self-hosted `next start`, `'use cache: remote'`
falls back to memory unless you configure `cacheHandlers.remote`. On Vercel it
uses the Runtime Cache with no configuration. If the project is self-hosted and
you have not configured a remote cache handler, `remote` buys you nothing across
instances, so say so rather than assuming it worked.

### Every cached read needs an invalidation path

A cache with no invalidation is a bug with a delay on it. Tag the read, then
expire the tag in the Server Action that changes the data.

```ts
// app/actions/repost.ts
"use server";

import { updateTag } from "next/cache";

export async function toggleRepost(dropId: string) {
  const me = await verifyAuth();

  // ... write to the database ...

  updateTag(`drop-${dropId}`);
  updateTag(`user-drops-${me}`);
  return { ok: true as const };
}
```

- `updateTag(tag)` expires it in the same roundtrip, so the user sees their own
  change immediately. Use it in the action the user just triggered.
- `revalidateTag(tag)` expires it for everyone, on the next request. Use it for
  publish-style events that change what other people see.

One mutation usually expires several tags, because the changed row appears in
more than one view. List them all. A missed tag is a stale screen that nobody
can explain later.

## Prefetching: decide per link

`prefetch={true}` is not "make it fast", it is "spend a server request now".
On a grid of 60 cards it is 60 requests. In v0's own refactor, setting it on a
template grid raised prefetch requests to that route **2.9 times**, which is
why intent-based prefetching exists.

| Situation | What to use |
|---|---|
| The one destination you expect the user to open next | `prefetch={true}` |
| A large list or grid | Prefetch on intent: hover, focus, touch |
| A small fixed group, like 4 tabs or a nav bar | The default. Change nothing |
| A section that can arrive after the page opens | Leave it out of the prefetch, use `navigation()` |

Valid `prefetch` values: `null` (default), `true`, `false`, `"auto"`,
`"shell"`, `"prefetch"`, `"navigation"` (16.5). `"shell"` and `"prefetch"` are
aliases for the default and `true`.

```tsx
// The expected next destination.
<Link href={`/templates/${template.id}`} prefetch={true}>
  <TemplateCard template={template} />
</Link>
```

```tsx
// components/prefetch-link.tsx
// Intent-based, for lists. Nothing is fetched until the user shows interest.
"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

export function PrefetchLink(props: ComponentProps<typeof Link>) {
  const [intent, setIntent] = useState(false);

  return (
    <Link
      {...props}
      prefetch={intent ? true : "auto"}
      onMouseEnter={() => setIntent(true)}
      onFocus={() => setIntent(true)}
      onTouchStart={() => setIntent(true)}
    />
  );
}
```

For `prefetch={true}` to be worth anything on a dynamic route such as
`/products/[id]`, the page's public data has to be in a cache that the prefetch
can reach. `prefetch={true}` resolves the destination URL so cached content for
that URL can be included. Pair the two: cache the public read with
`'use cache: remote'`, then prefetch the link.

### Deferring work with `navigation()`

Some data is worth caching for the return visit but not worth prefetching.
`await navigation()` holds the work until the page actually opens.

```tsx
// app/projects/recent-chats.tsx
import { navigation } from "next/cache";

async function RecentChats() {
  await navigation();
  const chats = await getRecentChats();
  return <ChatList chats={chats} />;
}
```

Wrap it in `Suspense` with a skeleton. The route stays instant, the section
fills in a moment later, and on the next visit it is already cached.

## Page transitions

React 19.3 made `<ViewTransition>` stable. It only works in the DOM.

```tsx
// components/crossfade.tsx
// Fades streamed content in when Suspense swaps out the skeleton.
import { ViewTransition, type ReactNode } from "react";

export function Crossfade({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="auto" default="none">
      {children}
    </ViewTransition>
  );
}
```

```tsx
// A keyed list: the remaining rows slide into place when one is removed.
{tracks.map((track, i) => (
  <ViewTransition key={track.id}>
    <TrackRow track={track} index={i} />
  </ViewTransition>
))}
```

Directional navigation, in two parts. The link declares the kind of transition,
and CSS says what that kind looks like:

```tsx
<Link href={previousHref} prefetch={true} transitionTypes={["nav-back"]}>
  Previous
</Link>
<Link href={nextHref} prefetch={true} transitionTypes={["nav-forward"]}>
  Next
</Link>
```

```tsx
const directionalSlide = {
  "nav-back": "nav-back",
  "nav-forward": "nav-forward",
  default: "none",
};

<ViewTransition default="none" name={name} share={directionalSlide}>
  {children}
</ViewTransition>
```

```css
@keyframes slide {
  from { translate: var(--slide-offset); }
}

::view-transition-old(.nav-forward) {
  --slide-offset: -60px;
  animation: 200ms ease-in-out both slide reverse;
}

::view-transition-new(.nav-forward) {
  --slide-offset: 60px;
  animation: 200ms ease-in-out both slide;
}
```

Mirror the offsets for `nav-back`. Respect `prefers-reduced-motion`: wrap the
`::view-transition-*` rules in `@media (prefers-reduced-motion: no-preference)`,
or the animation runs for people who asked for no animation.

## Optimistic updates

```tsx
"use client";

import { useOptimistic, useTransition } from "react";

export function FavoriteButton({ id, isFavorite }: Props) {
  const [, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(isFavorite);

  function toggle() {
    startTransition(async () => {
      setOptimistic(!optimistic);
      const result = await toggleFavorite(id);
      if (result.error) toast.error(result.error);
    });
  }

  return <button onClick={toggle} aria-pressed={optimistic}>...</button>;
}
```

`setOptimistic` must be called **inside** the transition. If the action fails,
React returns to the last confirmed value on its own, so handle the error by
telling the user, not by resetting state yourself.

When a second change can land before the first save finishes, queue them with
`useActionState` so they apply in order instead of racing.

## Proving a navigation is instant

`instant()` from `@next/playwright` pauses the navigation and asserts what is on
screen with no network request. A passing test means the user sees that content
immediately.

```ts
// e2e/navigation.spec.ts
import { instant } from "@next/playwright";
import { expect, test } from "@playwright/test";

test("the templates detail page opens instantly", async ({ page }) => {
  await page.goto("/templates");

  await instant(page, async () => {
    await page.getByTestId("template-card-link").first().click();
    await page.waitForURL("**/templates/*");
    await expect(page.getByTestId("template-detail-skeleton")).toHaveCount(0);
    await expect(page.getByTestId("template-detail-header")).toBeVisible();
  });
});
```

Assert the skeleton is **absent** as well as the content being visible.
Otherwise a test passes on a route that shows a skeleton instantly, which is the
thing you were trying to fix.

Keep these tests in CI. Caching and prefetching are easy to undo by accident:
one `await` moved back above a Suspense boundary and the route is slow again,
with nothing else failing to tell you.

## Build and bundle

```bash
next build --analyze     # writes the report to .next/diagnostics/analyze
```

Replaces the older `next analyze --output`. In 16.5 the Turbopack garbage
collector is on by default, so `turbopackGc` no longer needs setting.

## Cost

Caching is not free, and on a shared cache it is metered. v0's own refactor
raised Runtime Cache spend to **4.3 times** its previous level, about **$3.44 a
day**, while total cost per day fell 2.9%. The lesson is not the number, it is
that `'use cache: remote'` on a hot path is a line item. Cache what is read more
than it is written. Do not cache a read that happens once per user per session.

## Never use these

All of these are experimental. They live under the `experimental` key, or the
docs say so outright. Do not put them in a client's project, and if you find one
already there, say so.

| Do not use | Why |
|---|---|
| `experimental.useOffline`, the `useOffline` hook | The docs say "not recommended for production" |
| `experimental.goRoutes`, Go route handlers, `proxy.go` | Experimental, and needs a Go toolchain on every machine that builds the app |
| `experimental.imgOptSafeMode` | Experimental, and ignored on Vercel anyway |
| `experimental.requestInsights` | Development only, keeps 500 requests in memory |
| `experimental.instantInsights` | Useful locally, still experimental. Not in committed config |
| Rust React Compiler | Experimental |
| `next@canary` | Not a release |

The development-only ones are fine to switch on locally while you are debugging.
They must not end up in the `next.config.ts` you commit.

## The failure this prevents

A Next.js blog post is marketing for a release, not a stability statement. The
four posts covering 16.3 through 16.5 describe `cacheComponents`,
`partialPrefetching`, `navigation()`, Go route handlers and offline support in
the same voice, and only one of them is labelled experimental anywhere on the
page. An agent reading those posts and copying the snippets will ship
`experimental.useOffline` into a client's production app having been told, in
the same article, that it is not recommended for production.

When you are unsure whether something is stable, the test is not how confidently
the blog post describes it. It is whether it sits under `experimental` in the
config, and what the feature's own reference page says in its version history.
