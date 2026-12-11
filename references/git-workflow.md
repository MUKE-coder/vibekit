# The git workflow

A VibeKit project lives in a repository from the first command, and every
finished phase is committed with a message that says what it was.

This is not housekeeping. A phase-based build runs for hours. Without commits
there is no point to go back to when phase 4 breaks what phase 2 built, the
work exists on one machine, and nobody can see what changed. The first time a
project needs that and does not have it, it is already too late.

## At project creation

`create-next-app` initialises a repository but commits nothing useful on its
own. Make the scaffold one commit you can read, before any feature is built.

```bash
git init -b main          # if it is not already a repo
git add -A
git commit -m "chore: scaffold Next.js 16 + Prisma v7 with VibeKit"
```

Then the remote. **Ask before creating it, and ask what visibility.** Client
work is private, and a repository created public cannot be made private again
without the history having been visible in between.

```bash
gh repo create <owner>/<name> --private --source=. --remote=origin --push
```

If `gh auth status` fails, stop and say so rather than carrying on locally. A
project that was supposed to be on GitHub and quietly is not is worse than one
that was never meant to be, because nobody finds out until they need it.

## What never goes in

Check these before the first commit. Removing a secret from history is a
different and much worse job than not committing it.

- `.env`, `.env.local`, and anything holding a real key. `.env.example` is
  fine and is required by `master_prompt.md`
- `lib/generated/prisma`, the Prisma v7 client output
- `node_modules`, `.next`, `dist`, `tmp`, `.vercel`
- A database file, unless it is a fixture somebody chose to commit
- `.vibekit/`, all of it. Everything in there is derived or local: one
  machine's token usage, the generated `plan.json`, and in `DATA_MODE=local`
  whatever you uploaded while testing

Read the generated `.gitignore` rather than assuming, and add what the project
adds. Prisma v7's custom output path is the one most often missing.

## Commit at the end of each phase

`project-phases.md` is the unit. One commit per finished phase, not one per
file and not one for an afternoon. If a phase is large, commit the coherent
pieces inside it, but never leave a phase uncommitted when you stop to ask for
confirmation: that is precisely the moment the work is worth saving.

| Prefix | For |
|---|---|
| `feat:` | A capability that was not there before |
| `fix:` | Something that was wrong and now is not |
| `docs:` | Documentation only |
| `refactor:` | Same behaviour, different shape |
| `perf:` | Measurably faster, with the measurement in the body |
| `test:` | Tests only |
| `chore:` | Dependencies, config, scaffolding, tooling |
| `style:` | Formatting only, no behaviour change |
| `build:` | The build or the toolchain |
| `ci:` | The pipeline |

A scope in brackets when it helps: `feat(invoices): server-side filters`.

The subject is what changed, in the imperative, under about 70 characters. The
body is why, and is worth writing whenever the reason is not obvious from the
diff. **No em dashes** in either: a commit message is something a person reads.

Say which phase it was, so `project-phases.md` and the history agree:

```
feat(invoices): list, detail and create, with server-side pagination

Phase 3 of project-phases.md. Filters are URL-synced via use-table-state so
a filtered view is shareable. Totals are integers in minor units, as agreed.
```

## Never commit on the user's behalf without being asked

Committing is the user's call, and so is pushing. Offer it at the end of a
phase and wait. The exception is a user who has said once that they want every
phase committed: then do it, and say that you did.

**Never push to a branch you did not create, never force-push, and never
merge.** A pull request is the user's to merge.

## Before you commit, verify

A commit is a claim that something works. `verification.md` says what that
means per change type. Run the build before committing a phase, not after.

```bash
pnpm build && git add -A && git commit -m "..."
```

A commit that does not build is worse than no commit, because it looks like a
safe point and is not.

## When the work is not finished

Do not commit a half-built feature onto `main` to save it. Either finish the
coherent piece and commit that, or leave it uncommitted and say what state it
is in. If the user wants it saved anyway, a branch is the answer:

```bash
git checkout -b wip/invoice-pdf
git add -A && git commit -m "chore: wip, invoice PDF renderer half done"
```
