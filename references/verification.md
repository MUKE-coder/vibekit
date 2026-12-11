# Verification, and how to report it

**A thing is done when it has been run, not when it has been written.**

That sentence is the whole file. The rest is what running it means for each
kind of change, and how to say what happened without dressing it up.

The failure mode of an agent is not writing bad code. It is writing plausible
code and reporting it as finished, because writing it felt like finishing it.
A phase marked complete on the strength of having been typed is the single
commonest way a VibeKit build ships broken.

## Before you say a phase is done

Match the change to its check. Run the check. Quote the result.

| What changed | What has to pass |
|---|---|
| Any TypeScript | `pnpm tsc --noEmit` at minimum, `pnpm build` before a phase is called done |
| A Prisma schema | `pnpm db:push && pnpm db:generate`, then one query against the new shape |
| An API route | Call it. `curl` it, or exercise it from the UI, and show the status and body |
| A form | Submit it. Once valid, once invalid. The invalid path is the one that is broken |
| A list or table page | Load it with enough rows to paginate. Three rows proves nothing |
| Any UI | Open it in a browser and look at it. A screenshot beats a claim |
| An env var | Confirm it is in both `.env.example` and `.env.local`, and that the feature reads it |
| An installed primitive | Build after installing. An undeclared import fails at install time, not at write time |
| A registry primitive in this repo | `cd typecheck && npm run typecheck`, then `node scripts/validate-registry.mjs`, then read it for what a compiler cannot see: see `registry-laws.md` |

**A stale dev server will show you the old code and let you believe it.** If a
change does not appear, restart before concluding anything about the change.

## Say what actually happened

- If a step failed, **say it failed and show the output.** Not "there may be an
  issue". The output.
- If you skipped a check, **say which one and why.** "I did not run the build"
  is a fact the user can act on. Silence is not.
- If part of the work is incomplete, say which part. Never report a partial job
  as finished, and never let a summary imply more than you ran.
- Lead with the result, not with the plan you followed to get it.

A claim with no check behind it is a guess. Mark it as one, in its own
sentence, and say what would settle it.

## Ask rather than assume

The default is to ask. These are worth one question each, because getting them
wrong means rebuilding:

- What the product is and who uses it, in the user's words rather than yours
- Whether a row belongs to a user, an organisation, or everybody
- Money, dates and units: currency, timezone, whether amounts are minor units
- What must never happen: a hard constraint, a regulator, a deadline
- Whether this screen is public or behind auth

Ask with concrete options, not an open question. "Should the invoice total be
an integer in minor units, or a decimal?" beats "how should I handle money?".

**Where a wrong guess is cheap and reversible, pick the obvious option, say
which you picked in one line, and keep going.** Interrupting for something you
could have defaulted wastes the user's attention, which is the resource you are
actually spending. A vibe coder asked to arbitrate a decision they do not have
context for will just say yes, and then you have a decision with a signature on
it and nobody behind it.

**Never ask something `project-description.md` already answers.** Read it
first. A repeat question is a reading failure, not a thoroughness signal.

## Write for the next person

- **No em dashes in anything a person reads:** code comments, UI copy, commit
  messages, documentation, issue bodies. Use a colon, a comma or a full stop.
  An em dash is the clearest single tell that a sentence was generated, and a
  product whose copy reads as generated undoes the work the design did.
- Match the surrounding code. Comment density, naming, idiom. A file that reads
  differently from its neighbours is a file somebody has to decode.
- Comments say **why**, never what. The code already says what.
- A generated project shows its own name, copy and theme. Never VibeKit's, and
  never a placeholder left in place.
- No fabricated content. No invented metrics, testimonials, logos or case
  studies, not even as filler. `pre-design-review.md` treats fabrication as
  Critical because it is a liability, and filler has a way of shipping.
