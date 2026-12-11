# The design journal

A designer who does not write down what they learned on a project arrives at
the next one as the same designer. An agent has the same problem and worse:
every session starts from the written rules and nothing else, so a correction
that is not written into the rules is a correction that will be made again, by
hand, on every future project.

VibeKit regenerates `design-style-guide.md` for each new project. That is the
right design, and it means a correction made on one build reaches no other
build unless somebody carries it. The journal is how it gets carried.

**Where it lives:** `.vibekit/design-journal.md` in the project being built.
Create it on the first entry. It is committed, because it is a record of
decisions, and because the next person to open the project deserves to know why
the dashboard looks the way it does.

## When to write an entry

Four moments, all cheap to spot because somebody is telling you that you were
wrong.

1. **You were overruled.** You built it one way, they changed it or asked for
   it changed.
2. **They gave you a reference.** A link, a screenshot, a product name, "make
   it feel like X".
3. **They stated a behaviour.** "Always do this." "Never do that." "We do it
   this way here."
4. **You had to invent a rule**, because nothing in `design-style-guide.md`,
   `master_prompt.md` or `anti-ai-slop-checklist.md` covered the situation.

**Write it when it happens, not at the end of the phase.** The reason they gave
is the most valuable part of the entry and the first thing that gets forgotten.

**Do not write an entry while the thing is still being argued about.** A
correction that gets corrected again was never a learning. Wait until the
surface is accepted.

## The entry

Six lines. Keeping it this short is what makes it actually get written.

```md
### 2026-12-11 The invoice list empty state

- **surface:** dashboard
- **shipped:** a dashed box reading "No invoices yet"
- **wanted:** a sentence saying what belongs here, plus the one action that
  fills it
- **why:** "a new account's first screen is the first time the product looks
  broken" (their words)
- **kind:** correction
- **where:** app/invoices/page.tsx:88
```

`kind` is one of:

| kind | What happened |
|---|---|
| `correction` | A framework rule said do X; they wanted Y |
| `gap` | Nothing in the framework said anything; you decided |
| `taste` | A reference, a direction, a feeling they want |
| `behaviour` | A rule they stated outright |
| `mine` | The framework was right and you did not follow it |

**`mine` entries are written and never proposed upstream.** They are the most
useful entries in the journal for whoever reads it later, and the least useful
upstream, because the rule already exists and already says the right thing.
Writing them down is also the only honest way to keep the other counts
meaningful.

## What never goes upstream

The journal holds everything. Only some of it is a framework rule.

**The client's identity is not a rule.** Their accent colour, their fonts,
their voice, their logo, the fact that they wanted the pricing table reversed.
That is what `design-style-guide.md` is for. A pull request proposing somebody's
brand colour as a VibeKit default is noise, and a few of those teach everyone to
ignore the rest.

**Anything you cannot name a second project for.** If the only evidence is one
client saying one thing once, it is their preference until it happens again.
Leave the entry in the journal. If a second project produces the same
correction, that is the moment it becomes a proposal, and the first project's
journal is the evidence.

**Anything still being argued about.**

## The three tests

Run all three before proposing anything. In this order, because the first is
the cheapest and rejects the most.

### 1. Did it correct a default, fill a gap, or was it yours?

- The framework said do X and they wanted Y: a **correction**. The strongest
  candidate there is, because the rule is not merely missing, it is wrong.
- The framework said nothing: a **gap**. Worth proposing, but as "the framework
  is silent on N" rather than "the framework is wrong about N".
- The framework said Y and you did X: **yours**. Not a proposal. Write it as
  `mine` and move on.

That third case is the one that gets misread, and misreading it is how a rule
gets rewritten to fix a mistake the rule already prevented.

### 2. Would it have been right on the last three projects?

Name them. If you cannot name a second project where this correction would also
have applied, it is this client's preference and it stays in the journal.

**One exception: a correction to a registry primitive or to the scaffolding in
`master_prompt.md` passes this test by construction.** Those are not one
project, they are every project, so a fault there is a fault in all of them at
once and there is no second one to name. Say explicitly that you are using the
exception and name the file, because it is easy to claim and hard to notice
being claimed wrongly. It does not cover a change made to one generated
project's own code after generation: that is a project, and it needs a second
one like anything else.

### 3. Invert it. Is the opposite ever right?

This is the test that decides what kind of change to propose, and the one that
keeps the rules from becoming a style guide nobody can follow.

- **Never right inverted** means a **rule**. "No em dash in rendered copy." "A
  failed request is not a fact about the account." Propose it as a rule in
  `master_prompt.md` or the owning reference.
- **Sometimes right inverted** means a **default**. A 4px base unit is right
  most of the time and 8px is right sometimes. Propose it as a default that
  `design-style-guide.md` offers, never as a rule forbidding the alternative.
- **Often right inverted** means a **taste**. It belongs in
  `design-system-guide.md` as one option among several, with the context it
  suits.

A rule that should have been a default is worse than no rule, because the next
project fights it.

## Where a proposal goes

| What it is | As |
|---|---|
| A rule that is always true | A pull request editing `master_prompt.md` or the owning file in `references/` |
| A default that is usually right | A pull request to `design-style-guide.md`'s options or `design-system-guide.md` |
| A missing primitive | An issue or pull request on the registry: see `framework-feedback.md` and `CONTRIBUTING.md` |
| A bug in a primitive | An issue: see `framework-feedback.md` |
| A reference or direction worth keeping | A pull request to `design-system-guide.md` |

**A pull request when the edit is obvious and small.** One rule, stated in a
sentence or two, in a file that already has a section for it.

**An issue when it is a judgement call.** A new section, a changed default,
anything that trades one correct answer for another. Those need a decision, and
a pull request that assumes the decision is a pull request that sits open.
