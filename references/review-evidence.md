# Reviewing something somebody called done

Read this before running `pre-deploy-review.md` or `pre-design-review.md`, and
any time the task is to check work rather than to produce it.

## The rule that makes a review worth running

**You verify. You do not read and conclude.**

A feature marked done has already been judged finished by whoever wrote it.
Reading the code and agreeing is not a second opinion, it is the same opinion
with more steps. So every finding comes from something you ran, measured or
looked at:

| The claim | What has to back it |
|---|---|
| "This is slow" | A timing, a query count, or a profile |
| "This has an N+1" | The query log showing it |
| "This breaks with no data" | The screen, empty |
| "This breaks at scale" | The row count at which it does, measured |
| "This is not tested" | The test run, with the gap named |
| "This looks wrong" | The screenshot |
| "This is insecure" | The request that gets through without a session |
| "This leaks between tenants" | The query, and the row it returned for the wrong org |

A finding you cannot back is a **suspicion**. Say so, put it in its own
section, and say what would settle it. Suspicions dressed as findings are how
a review stops being read.

## Use it before you read it

Stand the app up and do the thing the feature is for, as a user, with
real-shaped data.

```bash
pnpm dev
```

Work through it and note every moment you hesitated, every screen that
flashed, every error message you could not act on. Most findings that matter
come from this rather than from reading.

**Use the data a real account would have, not one row.** A list that is fine
with three rows and unusable with three hundred is the commonest thing a build
misses, because the person who built it only ever had three. `prisma/seed.ts`
exists for this: seed it properly, then look again.

With Playwright MCP available, drive it: open the page, click through the flow,
read the accessibility tree. `agent-tooling.md` covers the setup. A review that
never rendered the page is a code review, and should say so.

## The order to work down

Stop at the first thing that is big, report it, and do not carry on silently.

1. **Auth on every route.** Call each API route with no session. Anything that
   answers with data rather than 401 is the finding, and it outranks everything
   below it.
2. **Tenant scoping.** If the project has organisations, call a route with a
   session from org A and an id belonging to org B. A row coming back is a
   cross-tenant leak.
3. **Query count per request.** The N+1 is the default bug of an ORM. Turn on
   Prisma's query log and count what one request does. One query plus one per
   row is the finding.
4. **Pagination, everywhere a list exists.** Including the ones feeding a
   dropdown, which are the ones that ship unpaginated. Ask what happens at ten
   thousand rows, and answer with a number.
5. **The empty, loading and error states.** Load each screen with no data, with
   a slow network, and with the API returning 500. VibeKit's eight-state
   contract is in `pre-design-review.md`; most builds implement three.
6. **Secrets.** Grep the client bundle for every secret the project has. A
   non-`NEXT_PUBLIC_` variable read in a `"use client"` module is inlined as
   undefined, so the feature silently never runs and nothing errors.
7. **Webhook idempotency.** Replay the same webhook twice. If it charges twice,
   writes twice, or emails twice, the key is being claimed after the handler
   rather than atomically before it.

## Report it in the order it will cost

Lead with the judgement, then the findings, worst first, then the suspicions in
their own section. Not a table of everything.

Each finding gets: what breaks, the evidence, the file and line, and the fix.
A finding without a fix is a complaint, and a fix without evidence is a guess.

## What not to do

- **Do not approve.** Your output is a list of what is wrong, ordered by cost.
  If the list is empty, say what you ran to get there, so an empty list means
  something.
- **Do not report style as severity.** A naming preference is not a Critical.
  Inflating severity trains the reader to discount all of it.
- **Do not fix while reviewing.** Finding and fixing in one pass means the
  person who wrote the fix is judging whether it worked. Report, then fix on a
  second pass if asked.
