# VibeKit references

The material the framework reads on demand rather than carrying in every
prompt.

`master_prompt.md` is loaded on every request. Everything in this folder is
not: it is loaded when the work calls for it, named by the conditional
references section of `master_prompt.md` and by `skill/SKILL.md`. That split is
the point. A rule that applies to one job in twenty does not belong in a file
that is re-sent on every turn.

Read the one you need, in full, and come back.

| File | Read it when |
|---|---|
| `token-efficiency.md` | Any session. How not to drag the whole repo into the context window, and what to put in `.claude/settings.json` so the rules hold without being remembered |
| `verification.md` | Before reporting any work finished. The contract: a thing is done when it has been run |
| `review-evidence.md` | Reviewing a feature somebody called done, or running `pre-deploy-review.md` / `pre-design-review.md`. Every finding traces to something you ran |
| `git-workflow.md` | From the first command of a project. What gets committed, when, and what never does |
| `ui-skill-registry.md` | Any design work. The index to the design skills installed on this machine: job on the left, skill to invoke on the right |
| `design-journal.md` | When the user overrules you, gives a reference, or states a rule. How a correction on one project becomes a framework rule instead of being made again |
| `framework-feedback.md` | When you hand-write something the registry should have given you, or hit a bug in the framework itself. File it while you are there |
| `nextjs-16.md` | Caching, prefetching, a `<Link>`, a page transition, or any `next.config.ts` change. The stable feature set with code, and the experimental list to refuse. Next.js blog posts do not state stability, so this is where that judgement lives |
| `ux-laws.md` | Deciding what goes on a screen, in what order, and what the user does next. The nine UX laws turned into rules you can check: one filled button, 44px targets, 100ms feedback, and the last screen of every flow |
| `local-first.md` | A project with no credentials yet, or an app whose only user is its owner. `DATA_MODE=local` so storage, cache and email stand in for themselves, why the database stays Postgres, and the single-owner PIN gate |
| `crud-path.md` | Building the first list-and-detail feature, or a second one that should match the first. One entity wired end to end: schema, shared Zod, paginated handler, cached GET, React Query hooks, optimistic edit, the eight states, the seed |
| `registry-laws.md` | Changing a registry primitive. The typecheck cannot see runtime behaviour; this is how you catch what it misses |
| `env.example.annotated` | Writing the project's `.env.example`. The annotation format `scripts/setup-env.mjs` reads to build the setup form, with worked entries for Neon, Better Auth, Upstash, Resend and Stripe. Check your own with `node scripts/validate-env-example.mjs --strict` |

## Two rules about this folder

**Point at other people's work, never summarise it.** `ui-skill-registry.md` is
an index of skills written by other people, with their own opinions and their
own release cycle. A copy of their content here would be a second version with
no way to tell which is current. Find the row, invoke the skill, come back.

**Where a reference disagrees with the project, the project wins.**
`design-style-guide.md` is generated for one project and is the authority on
that project's look. These files are defaults and methods, not overrides.
