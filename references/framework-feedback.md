# Improving VibeKit while you use it

When the framework fails you, **file it while you are there.** Do not batch it
to the end of the build and do not wait to be asked.

The reason is selfish rather than civic. A registry gap you worked around
silently is a gap you will work around again on the next project, and so will
everybody else, forever. A primitive that exists because one build needed it
and said so is the entire mechanism by which 144 became useful.

## What is worth filing

**File it** when VibeKit:

- Made you hand-write a hook, helper or single-file component that belongs in
  the registry. This is the commonest one and the most valuable
- Shipped a primitive that does not compile, or compiles and is wrong
- Shipped a primitive with an undeclared dependency, so `shadcn add` installs
  something broken
- Advertises a primitive in `registry/INDEX.md` under a name that 404s
- Has a rule in `master_prompt.md` that contradicts another rule in it
- Has docs that are wrong, missing, or that cost you an hour
- Told you something succeeded while leaving the project broken

**Do not file**:

- Your own mistake, including a primitive name you guessed instead of grepping
  `registry/INDEX.md`
- Something you have not reproduced
- A preference. "I would have built this differently" is not a bug unless you
  can say what it costs a user
- A gap you can fill in one file. Open a pull request adding the primitive
  instead: `CONTRIBUTING.md` has the schema

## Where it goes

| The problem is in | Repo |
|---|---|
| The framework prompts, the registry, the CLI, the docs site | `MUKE-coder/vibekit` |
| A JB legacy registry component (`jb.desishub.com/r/*`) | `MUKE-coder/vibekit`, labelled `jb-registry` |

Everything lives in one repo, so the routing is simple. Label it so it sorts:
`registry-gap`, `primitive-bug`, `prompt-conflict` or `docs`.

## Search before you file

```bash
gh issue list --repo MUKE-coder/vibekit \
  --search "<three distinctive words from the symptom>" --state all --limit 5
```

If it exists and is open, add your case as a comment. A second report is
genuinely useful and a duplicate issue is not. If it exists and is closed,
check which version closed it against what the project has before reopening.

## The body

An issue that gets fixed has three things: what you ran, what happened, and
what you expected. One that does not get fixed is a description of a feeling.

```markdown
## What I was building

A list page for Invoices with status and date-range filters, server-side.

## What I ran

grep -i "date range" registry/INDEX.md
pnpm dlx shadcn@latest add MUKE-coder/vibekit/use-filters

## What happened

use-filters covers status and search but has no range type, so a date range
needs two params and a comparator written by hand. I wrote 40 lines in
lib/filters.ts that every CRM in this framework will write again.

## What I expected

A range filter in use-filters, or a date-range-filter primitive in the
Search category, findable from INDEX.md under "filter by date range".

## What I wrote, in case it is the fix

<the 40 lines, or a link to the commit>

## Environment

vibekit-framework 0.3.1, Next 16.2.2, registry at commit <sha>
```

Rules for the body:

- **A reproduction someone else can run.** One that starts "in my project" is
  not one.
- **Paste the real error**, not a paraphrase.
- Name the versions: the CLI, Next, and the registry commit if you have it.
- If you know the cause, say it. If you are guessing, say you are guessing.
- **Include what you hand-wrote.** For a registry gap this is the single most
  useful thing in the issue: it is most of the primitive already.
- No em dashes.
- **Never paste a secret, a token, a connection string or a customer's data.**
  Redact, and say you have. A client's data in a public issue is a worse
  outcome than the bug.

Then:

```bash
gh issue create --repo MUKE-coder/vibekit \
  --title "<the symptom, not the cause>" \
  --label registry-gap --body "$(cat issue.md)"
```

If `gh auth status` fails, write the body to `.vibekit/feedback.md` in the
project and tell the user it is queued. Do not drop it.

## Leave a pointer in the code

If you worked around the problem to keep going, put the issue number next to
the workaround so it can be removed when the fix lands:

```ts
// Hand-rolled because use-filters has no range type: vibekit#214
```

A workaround with no pointer becomes permanent.

## If the user would rather approve each one

Some users do not want issues opened on their behalf. Check
`project-description.md` for a constraint saying so, and if it is there, queue
everything to `.vibekit/feedback.md` and raise it at the end of the phase
instead.

## Checking whether the fix shipped

At the start of a phase, for anything you filed:

```bash
gh issue list --repo MUKE-coder/vibekit --author @me --state closed --limit 20
```

A closed issue is not a fixed project. Update the CLI, re-install the
primitive, remove the workaround, and delete the pointer comment. Work left on
the table because nobody checked is the reason this loop has a second half.
