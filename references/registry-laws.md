# Laws for the registry

The oracle method behind this file comes from `@tanstack/oracles` (MIT) and is
credited there.

Read this when changing a primitive under `registry/`, or when a primitive has
produced the same class of bug twice.

## The gap this closes

`CLAUDE.md` in this repo says it plainly:

> `typecheck/` is the fix: it maps each item's install target back to its source
> and compiles the lot. **It still can't see runtime behaviour**: render loops,
> missing effect cleanup and subscription leaks pass a typecheck. Re-read those
> by hand.

"Re-read those by hand" has already failed once. The last audit found an
unsigned auth cookie, three infinite render loops and two cross-tenant leaks on
`main`, and every one of them compiled. Reading is not a control: it catches
what the reader thought to look for, and the reader is usually the author.

So there are two halves to this file. The **hand pass** is the checklist for
what no tool will tell you. The **laws** are for the behaviour that can be
stated as a promise and checked mechanically, which is where the hand pass
keeps failing.

## The hand pass, every time a primitive changes

Run this before `npm run typecheck`, because it is the part the typecheck
cannot do. Each line is a bug class that has reached `main`.

| Check | The failure it catches |
|---|---|
| Every effect that subscribes, unsubscribes | Listeners, intervals, observers, `EventSource`, `BroadcastChannel`, `AbortController`. A missing cleanup leaks per mount and survives navigation |
| No object or array literal in a dep array | Callers pass inline `{ id, name }`. An object dep is a new reference every render, which is an infinite loop. Depend on the primitive fields |
| No state set unconditionally in an effect that depends on that state | The other render loop |
| `"use client"` only where needed, and never on a module reading a non-`NEXT_PUBLIC_` env var | It inlines as `undefined` in the client bundle and the feature silently never runs. Nothing errors |
| `cookies()`, `headers()`, `draftMode()`, `params`, `searchParams` are awaited | Next 15+ made them async. Including in the docblock example, which users copy verbatim |
| Security categories fail closed | `auth`, `security`, `payments`, `utilities`. An error path that returns "allowed" is the whole bug |
| Anything client-held is signed | An unsigned auth cookie is a cookie the client writes |
| Secrets compared with `timingSafeEqual` | Not `===` |
| Idempotency keys claimed atomically before the handler | Never check-then-write after. A replayed webhook charges twice |
| Every import is declared | A bare npm import to `dependencies`, a `@/components/ui/*` or cross-primitive import to `registryDependencies`. An undeclared import is a broken install for every user |

The last one `validate-registry.mjs` does check. The rest it cannot.

## What a law is

Not property-based testing renamed. Five parts that stay separate:

| Part | What it is |
|---|---|
| The law | One "for every ..." sentence, in prose, with the authority quoted at `file:line` |
| The model | The expected answer computed the simple way, without the production code |
| The histories | Generated inputs and call sequences, plus hand-built ones that reach each edge every run |
| The driver | Calls the real primitive and records what a caller would see |
| The check | Compares the two at every checkpoint, and is the only place a violation is reported |

Then the **gap check**: mutate the primitive and report every change no law
noticed. A survivor is behaviour the laws cannot see. Green is not done.

**A failing law comes before the fix.** It is the proof the bug is real and the
thing that catches it again. A law written after a fix tends to test the fix
rather than the promise.

## The spots worth a law in this registry

Present two or three, say what each promises, recommend one, and let the user
choose. Avoid an internal helper whose only law would restate its own code.

| Primitive | The law, roughly | Category |
|---|---|---|
| `use-table-state` | For every filter set and page size, the pages concatenate to the filtered set: no duplicates, nothing missing | tables |
| `use-filters` | For every filter set, writing to the URL and reading back gives the same set | search |
| `cache-redis` | For every key and tag, invalidating a tag drops exactly the keys carrying it and no others | data-fetching |
| `use-optimistic-mutation` | For every mutation that fails, the cache ends as it began | data-fetching |
| `parse-form-data` | For every input, either a typed value or a 422 naming the fields. Never both, never neither | forms |
| `zod-schemas` | For every schema, a value it accepts round-trips through parse unchanged | forms |
| `formatters` | For every amount and locale, formatting then parsing returns the input | utilities |
| `idempotency` | For every key, two concurrent claims grant exactly one | security |
| `audit-log` | For every sequence of appends, verification passes, and altering any single row makes it fail | security |
| `rate-limit` | For every window, the allowed count does not exceed the limit under concurrent calls | security |
| `use-paginated-query` | For every page sequence, no row appears twice and none is skipped | data-fetching |
| Scoped queries | For every query path into a scoped table the scope is applied, the bulk ones included | multi-tenant |

The security and multi-tenant rows are the ones that have already cost a
release. Start there.

## The TypeScript engine

The toolkit is `@tanstack/oracles`, and **its skills ship inside the npm
package**, so they are installed in the project and move with the release. A
copy here would be a second version with no way to tell which is right. Point
at it, never summarise it.

**This repo has no test runner yet.** The registry is verified by `typecheck/`
and `scripts/validate-registry.mjs` only, so the first law also means standing
up Vitest. Do it in `typecheck/`, which already has the dependency set the
primitives compile against, rather than adding a third npm project:

```bash
cd typecheck
npm i -D vitest @tanstack/oracles fast-check
```

Then read these from `node_modules/@tanstack/oracles/skills/`, in full:

| Skill | When |
|---|---|
| `oracles-explore/SKILL.md` | Finding where a law would help, and proposing one |
| `oracles-design/SKILL.md` | Writing or changing a law, or changing code a law owns |
| `oracles-review/SKILL.md` | Reviewing law work |
| `oracles-evaluate-review/SKILL.md` | Acting on review findings |

The options of `oracleProperty` are typed in
`node_modules/@tanstack/oracles/src/oracle-property.ts`. Read them there rather
than guessing.

`oracles-setup` also exists, and it wants to write a block into `CLAUDE.md`.
**Do not let it.** `CLAUDE.md` in this repo is the contract for agents working
on the repo and is hand-maintained: a generated block in it is a merge conflict
waiting to happen. Put the block in this file instead.

## Two things that bite here

**A law about rendered output is a bad law.** An unknown Tailwind utility
renders nothing and reports nothing, so a law on a rendered surface will pass
against a component that renders an invisible element. Put laws on the data and
the logic. The pixels belong to `pre-design-review.md`.

**Do not edit `typecheck/shims/**` to make a law pass.** The shims model a real
user's project. An error against them is normally a real defect in the
primitive, and that rule does not change because the failure arrived from a law
instead of the compiler.

## Where the files go

Beside the code they own, as `registry/<category>/__laws__/<name>.law.test.ts`,
and committed. Make sure the Vitest config picks them up: the gap check prints
which config it used, so read that line on the first run.

Add the run to `.github/workflows/ci.yml` next to the typecheck, or it will rot
within a month.
