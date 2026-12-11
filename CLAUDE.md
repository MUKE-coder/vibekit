# CLAUDE.md: working on the VibeKit repo

> **Scope:** these are the rules for agents working **on this repository**.
> They are *not* the rules VibeKit ships to user projects: those live in
> [`master_prompt.md`](./master_prompt.md) and [`skill/SKILL.md`](./skill/SKILL.md),
> and are installed into a user's project by `npx vibekit-framework init`.

## What this repo is

Four products in one repo. Only one of them compiles, which is the single most
important thing to know before changing anything.

| Surface | What it is | Verified by |
|---|---|---|
| Root `*.md` | **The actual product**: prompts consumed by LLM agents | Nothing automatic. Read carefully. |
| `references/` | On-demand references the CLI installs into user projects | Nothing automatic. Bundled by `cli/scripts/bundle.mjs`. |
| `scaffold/` | Code the CLI installs into user projects, not prompts | `node --check`, then run it. `scaffold/validate-env-example.mjs` gates the template in CI. Bundled by `cli/scripts/bundle.mjs`. |
| `registry/` | 156 shadcn-installable primitives in 18 categories | `typecheck/` + `scripts/validate-registry.mjs` |
| `web/` | Next 16 + React 19 + Tailwind v4 marketing/docs site | `pnpm build` (must stay green) |
| `cli/` | `npx vibekit-framework init` | `npm test` in `cli/` (24 tests) |
| `typecheck/` | Compiles every primitive against shims of a real app | `npm run typecheck` |
| `public-templates/` | 14 starter templates | Not built here |

Everything runs in CI via `.github/workflows/ci.yml`.

**The registry used to be uncompiled.** Primitives ship as copy-paste files, so
they live outside any TypeScript project and `tsc` never saw them. Every bug in
the last audit: an unsigned auth cookie, three infinite render loops, two
cross-tenant data leaks: reached `main` because of that. `typecheck/` is the
fix: it maps each item's install target back to its source and compiles the lot.

It still can't see runtime behaviour: render loops, missing effect cleanup and
subscription leaks pass a typecheck. Re-read those by hand.

## Non-negotiables

### Registry
- Install syntax is **`pnpm dlx shadcn@latest add MUKE-coder/vibekit/<name>`**. Six
  legacy "feature units" live on `https://jb.desishub.com/r/<name>.json` instead.
- **Every file must be declared.** Each `.ts`/`.tsx` under `registry/<cat>/` must
  appear in exactly one item's `files[]` in that category's `registry.json`.
- **Every import must be declared.** A bare npm import → the item's
  `dependencies`. A `@/components/ui/*` or cross-primitive `@/lib/*` import →
  `registryDependencies`. An undeclared import is a broken install for every user.
  A lazy `import()` counts: TypeScript still resolves it, so `storage` and
  `ai-provider` each shipped a project that would not compile. `validate-registry.mjs`
  now checks both import forms against `registryDependencies`.
- **No file `target` may start with `~/`.** shadcn reads `~/` as the project root,
  so every `@/lib/...` import in the installed file misses in a project with a
  `src/` directory: 165 of 165 files were pinned that way. Written without it, a
  target resolves against the project's own source directory and both layouts
  work. Drop the target entirely only where the file's name and the alias default
  already give the right path; eight items rename their file via the target.
- **A leading comment does not survive the install.** shadcn strips every comment
  above the first statement, so a file-level docblock reaches nobody: five of six
  files checked lost theirs, including `pin-gate`'s warning that one unguarded
  route makes the database public. Put the docblock below the first import, or
  carry the same text in the item's `docs`, which shadcn prints after installing.
- **Names are globally unique.** shadcn installs are flat-namespaced, so two
  items sharing a `name` in different categories silently overwrite each other.
- **`registry/INDEX.md` must stay in sync.** It is the discovery surface
  `/vibekit-find` greps. Its per-section counts and every `**name**` must match
  the real registry: an item advertised under a name that doesn't exist hands
  the user a command that 404s. Counts must sum to the real item total.

### Primitives (`registry/**`)
- Next 15+ made `cookies()`, `headers()`, `draftMode()`, `params` and
  `searchParams` **async**. Await them: including in docblock usage examples,
  which users copy verbatim.
- Prisma v7 generates `client.ts` with no index beside it, so the import is
  `./generated/prisma/client`, **with the suffix**. Four primitives imported the
  shorter path and the harness stayed green, because `shims/prisma.d.ts` declared
  both. It now declares only the real one. v7 also takes the connection string
  from the client, not from a `url` in the datasource, so `new PrismaClient()`
  needs `adapter: new PrismaPg({ connectionString })` or it does not type check.
- `"use client"` only where it's needed, and **never** on a module that reads a
  non-`NEXT_PUBLIC_` env var: it gets inlined as `undefined` in the client
  bundle and the feature silently never runs.
- Every effect that subscribes must unsubscribe: listeners, intervals,
  observers, `EventSource`, `BroadcastChannel`, `AbortController`.
- Never put an object or array literal in a dep array. Callers pass inline
  `{ id, name }` objects; depend on the primitive fields instead.
- Security-sensitive categories (`auth`, `security`, `payments`, `utilities`)
  must fail **closed**, sign anything client-held, compare secrets with
  `timingSafeEqual`, and claim idempotency keys **atomically before** running
  the handler, never check-then-write after.

### Web (`web/`)
- Tailwind **v4**, CSS-first. Tokens live in the `@theme` block in
  `globals.css`. **Do not create `tailwind.config.ts`**: it's ignored unless
  explicitly imported, so config placed there silently has no effect.
- `pnpm build` must stay green. Run it before you commit.
- Route handlers under `/r` are the shadcn install endpoint and are prerendered.
  **Exporting anything other than `GET` reverts them to per-request rendering**: 
  don't add `OPTIONS` back.
- `readPrompt()` throws in production when a framework file is missing. That is
  deliberate: a silent stub used to ship a broken quickstart page on a green build.

### CLI (`cli/`)
- Zero runtime dependencies. Keep it that way: it runs via `npx`.
- `templates/` is generated by `scripts/bundle.mjs` and gitignored. Never commit
  it, and never hand-edit it; edit the source files at the repo root.
- Adding an agent means editing `src/agents.mjs`, `cli/README.md` **and**
  `skill/README.md`: those three drifting apart is the problem the CLI exists
  to solve.
- An agent entry with `drives` instead of `project` is a harness, not an agent:
  it runs other agents' CLIs and reads no rules file of its own, so it expands
  to the agents it drives. `--agent all` must never include one. T3 Code is the
  only one so far.

## Before you finish

- Changed a primitive? `cd typecheck && npm run typecheck`, then
  `node scripts/validate-registry.mjs`. Both must be green. Also re-read the
  file for the things a compiler can't see: effect cleanup, dep arrays, and
  whether the security rules above still hold.
- Changed a primitive's name or added one? Update `registry/INDEX.md`: name,
  TRIGGERS, and the section count. `validate-registry.mjs` enforces this.
- Changed anything in `web/`? `cd web && pnpm build`.
- Changed anything in `cli/` or a file it bundles? `cd cli && npm test`.
- Changed `scaffold/env.example.annotated` or any scaffold script?
  `node scaffold/validate-env-example.mjs --file scaffold/env.example.annotated --strict`
  must stay green: CI runs exactly that. The two scripts share one parser,
  exported from `setup-env.mjs`, so that what the validator checks is what the
  form will show. Do not give the validator a parser of its own, and keep
  `main()` in `setup-env.mjs` behind its entry-module guard: without it,
  importing the parser starts a web server. `deploy.mjs` imports that parser
  too, so CI asserts the import does not hang.
- The three `.env.example` annotations the scripts read (`match:`, `deploy:`,
  `autofill:`) all have their allowed values exported from `setup-env.mjs`
  (`DEPLOY_MODES`, `AUTOFILL_MODES`) and validated against those exports. Add a
  mode in one place only, or the validator and the script disagree about what
  is legal.
- `scaffold/deploy.mjs` creates a GitHub repository and deploys. Three things
  in it are load-bearing and must not be relaxed: it binds to `127.0.0.1` and
  checks the `Host` header, the execute endpoint needs a per-run token, and it
  refuses to start when the preflight failed (a disabled button is not
  enforcement). Its `run()` prefers spawning without a shell and only falls
  back to one for `.cmd` shims such as the Vercel CLI, where it refuses any
  argument holding a shell metacharacter: one of those arguments is a project
  name typed into a web form.
- Changed `scaffold/plan-manifest.mjs` or `scaffold/validate-plan.mjs`? Run
  them: `node scaffold/validate-plan.mjs --dir <a project>` must fail on a
  contradictory plan and pass on a fixed one, and `cd cli && npm test` covers
  both directions. They share one parser, exported from `plan-manifest.mjs`,
  for the same reason the env pair does: two parsers drift, and then the
  validator passes a plan the manifest cannot describe. Keep `main()` behind
  its entry-module guard, or importing the parser writes a manifest.
  **The parser must never fail open.** It used to accept one markdown shape per
  section (bold-labelled bullets for the integrations, a numbered list for the
  pages) and read anything else as an empty section, so a plan that said
  "Email: None" beside a task to send email via Resend reported `ok` and exit 0.
  Lists are now read as bullets or numbers, a label may be bold or plain, and a
  required section that parses to zero items is an error. Whether a value
  switches an integration off is `decidedOff()` and nothing else: the old exact
  match on "none" read `Auth: None (single user, PIN lock)` as a decision to
  build auth. The shape the parser expects is printed by
  `node scaffold/validate-plan.mjs --template`, which is the only place it is
  written down: keep the two in step.
- Changed the T3 Code workflow? It is stated in full in TWO files by a
  deliberate decision: `agent-tooling.md` (the rationale) and
  `skill/README.md` (the install guide). Each carries a note naming the other.
  Nothing enforces that they agree, so edit both or neither.
- Changed a doc? Check whether the same fact is stated in another doc, and
  whether any relative link you touched still resolves.
- Changed anything in `references/`? It ships to user projects, so
  `cd cli && npm test` must pass and the file must stay free of em dashes.
  Adding or removing one means editing `cli/src/files.mjs` (`REFERENCE_FILES`),
  `cli/scripts/bundle.mjs` (`SOURCES`), `references/README.md`, `README.md`'s
  file tree, `README.md`'s `references/` table row and `cli/README.md`'s
  installed-files row (both state a count, which goes stale silently), and the
  table in both `skill/SKILL.md` and `skill/AGENTS.md`.
  Eight places: that is the cost of a new reference, so add one only when it
  earns it. `master_prompt.md` also states the count in its conditional
  references line.

**House style: no em dashes.** Not in the root prompts, not in `references/`,
not in registry docblocks, not in commit messages, not in UI copy on the site.
A colon, a comma or a full stop instead. `master_prompt.md` rule 25 ships this
rule to users, and a framework that breaks its own rule in the file that states
it is not worth following.

Never edit `typecheck/shims/**` to silence an error: the shims model a user's
real project, so an error against them is normally a real defect in the
primitive. Correcting a shim that models the project *wrongly* is the opposite
and is fine: a shim declaring a module path no real project has turns the
harness green over a broken import. The harness is also blind to anything that
depends on how an npm package's own types resolve: `storage-vercel-blob` passed
here and failed `pnpm build` in a stock `create-next-app`. For a change to a
primitive that calls into an SDK, install it into a real app and build. And never round-trip a `registry.json` through a JSON
serializer: it reformats every array and mangles em-dashes. Edit them as text.
