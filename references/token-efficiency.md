# Token efficiency

Distilled from https://jb.desishub.com/blog/claude-code-token-efficiency-playbook

Every request re-sends the system prompt, the tool definitions, every loaded
rules file, and the whole conversation including file reads and command output.
Estimate tokens as **bytes / 4**. The cost is not what you write, it is what
you dragged into the window in order to write it.

VibeKit's whole claim is that a build should not cost $200. This file is the
part of that claim an agent can actually act on.

## The thing VibeKit gets wrong by default

`README.md` tells users to rename `master_prompt.md` to `CLAUDE.md` so it
auto-loads. It is **118 KB, about 29,600 tokens**. A root `CLAUDE.md` is
re-sent on every single request, so that is 29,600 tokens before the user has
typed anything, on every turn, for the whole project. Add `jb-components.md`
(11,000) and `design-style-guide.md` (6,700) if those are loaded the same way
and the floor is over 47,000 tokens a turn.

The guidance this file is adapted from says a root rules file should be under
200 lines. `master_prompt.md` is 2,256.

Until that is restructured, know what it costs and do not make it worse:

- **Do not** also paste `master_prompt.md` into the conversation. It is already
  loaded. Pasting it doubles it.
- **Do not** read `master_prompt.md` with the Read tool for the same reason.
  If you need a rule from it, you already have it.
- Keep `design-style-guide.md` and `jb-components.md` out of the root rules
  file. Load them when the work is visual or when you are about to install a
  component, which is what the companion-files section of `master_prompt.md`
  already tells you to do.
- A project-level `CLAUDE.md` that is a short pointer to the framework files
  costs less than one that contains them.

## Where the rest of it leaks

| Leak | Cause |
|---|---|
| Always-loaded instructions | A giant root rules file. See above |
| Wrong files read | Generated Prisma client, `.next`, vendored code, grep then read ten candidates |
| Whole-file reads for one function | Reading a 2,000 line page for a 20 line change |
| Noisy output | Full `next build` output, whole test logs, `git log` |
| Exploration in the main thread | Investigating where the answer has to live |
| Long sessions | Never clearing; resuming past the cache TTL |

## The exploration policy

This is the part that matters in day to day work. These are rules, not advice.

- **Locate before reading.** Grep with a narrow glob. Never read a file "to see
  what is in it".
- **Read slices.** Over 300 lines, read with offset and limit around the match.
- **Never read** `node_modules`, `.next`, `lib/generated/prisma`, `pnpm-lock.yaml`,
  `public-templates`, `.vercel`, or anything built.
- A question needing more than five files is a delegation, not a read.
- **Filter at the source.** One test, not the suite. `--quiet`. `| tail -50`.
  `git log --oneline -20`. `pnpm build 2>&1 | grep -iE "error|warn" | head -20`.
- Do not re-read a file you already read this session.
- Lead the answer with the change. Do not restate the plan or paste the diff.

## In a VibeKit project specifically

**Never read a registry primitive to find out whether one exists.** Two cheaper
moves exist, and both are in the framework already:

```bash
grep -i "<the problem shape>" registry/INDEX.md   # or /vibekit-find <query>
```

`registry/INDEX.md` is a flat index keyed by TRIGGER phrases precisely so an
agent can match a problem to a primitive without reading 144 files. Installing
the primitive is also the cheaper move than writing it: that is the 60 to 80
percent this framework claims, and it only materialises if you look first.

**Never read the generated Prisma client.** Prisma v7 writes it to a custom
output path (`lib/generated/prisma`). Read `prisma/schema.prisma` instead: it
is the source and it is a hundredth of the size.

**Do not read a whole template.** `public-templates/` holds 14 starter apps,
most of them with a full `components/ui` tree. Grep it, never walk it.

## Native configuration, which costs nothing

Deny reads of checked-in noise in `.claude/settings.json`. Gitignored paths are
already excluded, so this is for generated code that is committed:

```json
{
  "permissions": {
    "deny": [
      "Read(./**/lib/generated/**/*)",
      "Read(./**/.next/**/*)",
      "Read(./**/dist/**/*)",
      "Read(./**/build/**/*)",
      "Read(./**/*.generated.*)",
      "Read(./**/*.min.js)",
      "Read(./**/*.map)",
      "Read(./**/__snapshots__/**/*)",
      "Read(./pnpm-lock.yaml)"
    ]
  }
}
```

Patterns end in `/**/*` so listing still works. `.claudeignore` is a community
convention and not official: use `permissions.deny`. Note that `grep -r` and
`find` run through Bash still see denied content, so prefer the built-in Grep
and Glob tools.

Other native wins:

- **Per-directory rules files**, 10 to 40 lines, which load only when a file in
  that directory is read. One per subsystem: `app/`, `lib/`, `prisma/`.
- **Path-scoped rules** in `.claude/rules/*.md` with `paths:` frontmatter. A
  rule with no `paths:` loads every session, so only universal rules go there.
- `@path` imports do **not** save tokens. The imported file loads at startup.
- Compaction instructions in the root rules file: keep the task goal, files
  changed and why, failing test names, decisions. Drop file contents already
  read, dead ends, and full command output.

## Session habits

1. One phase per session. Clear between phases; clearing is free, and
   `project-phases.md` is the record that survives it.
2. Name files and symbols in the prompt. A vague prompt buys a broad scan.
3. Plan mode for multi-file work: the plan survives compaction.
4. Stop early when it goes the wrong way rather than arguing it back.
5. Resuming a huge session after the cache TTL reprocesses everything. Start
   fresh instead.
6. Watch the context indicator and act before auto-compact.

## Measure it rather than believing it

`scripts/token-report.py` reads Claude Code's own transcripts and reports what
a project actually spent, with a per-tool table saying where it went. Run it
before and after adopting any of the above. A habit that did not move the
number is a habit worth dropping.

## Anti-patterns

- A giant root rules file loaded on every request
- Rules without `paths:` for content that is not universal
- `@path` imports believed to save tokens
- Grep then read ten candidates instead of one targeted read
- Unfiltered build output, test logs or `git log`
- Exploring in the main thread
- Writing a hook or helper without checking `registry/INDEX.md` first
- Never clearing
- Keeping a tool or a habit that did not measurably reduce tokens
