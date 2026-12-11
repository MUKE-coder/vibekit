# VibeKit: Agent Rules Installation

> **The fast path is `npx vibekit-framework init`**: it detects your agent, writes the
> right rules file, and installs the three framework files alongside it. See
> [`cli/README.md`](../cli/README.md). Everything below is the manual
> equivalent, kept for people who want to see exactly what lands where.

This folder ships TWO files that contain the same rules in two formats:

| File | For | Format |
|---|---|---|
| [`SKILL.md`](./SKILL.md) | **Claude Code** | YAML frontmatter (`name`, `description`): registers as the `/vibekit` slash-command skill |
| [`AGENTS.md`](./AGENTS.md) | **Every other agent** (Cursor, Codex CLI, Cline, Windsurf, Gemini CLI, Aider, Continue, Cody, Junie, OpenCode) | Plain markdown: drop into the agent's auto-loaded rules path |

Pick the install for your agent below. All commands assume you're at the root of your VibeKit project.

---

## Claude Code

Two install options.

### Project-local (recommended: travels with the repo)

```bash
mkdir -p .claude/skills/vibekit
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/SKILL.md \
  -o .claude/skills/vibekit/SKILL.md
```

After install, restart Claude Code. Type `/vibekit` to invoke it explicitly, or it auto-loads when Claude Code detects the framework files.

### Global (every Claude Code session anywhere on your machine)

```bash
mkdir -p ~/.claude/skills/vibekit
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/SKILL.md \
  -o ~/.claude/skills/vibekit/SKILL.md
```

---

## Cursor

Cursor reads `.cursor/rules/*.mdc` (newer) and the legacy root `.cursorrules` file. Both work; we recommend the newer path.

```bash
mkdir -p .cursor/rules
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o .cursor/rules/vibekit.mdc
```

Restart Cursor (or reload the rules from Settings → Cursor Settings → Rules).

---

## OpenAI Codex CLI

Codex CLI auto-loads `AGENTS.md` from the project root. This is the simplest install:

```bash
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o AGENTS.md
```

Run `codex` in the project, the rules load automatically. (Note: you may already have an `AGENTS.md` from another tool, if so, append the contents instead of overwriting.)

---

## Cline (VS Code)

Cline auto-loads `.clinerules` from the project root.

```bash
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o .clinerules
```

Reload Cline.

---

## Windsurf

Windsurf auto-loads `.windsurfrules` from the project root.

```bash
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o .windsurfrules
```

Restart Windsurf.

---

## Gemini CLI

Gemini CLI auto-loads `GEMINI.md` from the project root.

```bash
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o GEMINI.md
```

---

## Aider

Aider doesn't auto-load: you reference the file via config. Add to `.aider.conf.yml`:

```yaml
read:
  - AGENTS.md
  - master_prompt.md
  - jb-components.md
```

Then download the rules:

```bash
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o AGENTS.md
```

---

## Continue (VS Code / JetBrains)

Continue reads rules from `~/.continue/config.json`. Add a `rules` entry referencing the file:

```bash
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o AGENTS.md
```

Then in `~/.continue/config.json`:

```json
{
  "rules": [
    { "name": "vibekit", "rule": "Always read AGENTS.md at the start of every task and follow it strictly." }
  ]
}
```

---

## Cody (Sourcegraph)

```bash
mkdir -p .cody
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o .cody/instructions.md
```

Reference `.cody/instructions.md` in your custom commands.

---

## Junie (JetBrains)

```bash
mkdir -p .junie
curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o .junie/guidelines.md
```

---

## T3 Code (recommended, if you switch models)

T3 Code is a control panel, not an agent. It starts the official CLIs you
already have installed and signed in, gives them one interface, and lets you
switch model per thread, each running in its own git worktree. It drives Claude
Code, Codex, Cursor, OpenCode, Grok Build and Gemini through Antigravity.

That matters for VibeKit in one specific way: **T3 Code reads no rules file of
its own.** Whichever agent it starts reads that agent's own file. So if you
install the rules for Claude Code only, then switch the thread to Codex, Codex
starts with none of the VibeKit rules and will happily write Next 15 patterns,
a `src/` folder and an unannotated `.env.example`.

One command writes all of them:

```bash
npx vibekit-framework init --agent t3
```

That installs `.claude/skills/vibekit/SKILL.md`, `AGENTS.md` (shared by Codex
and OpenCode), `.cursor/rules/vibekit.mdc` and `GEMINI.md`, so the rules follow
you whichever model you switch to.

You still need each underlying CLI installed and signed in. T3 Code does not
provide models of its own: it is the panel, not the engine.

### The workflow, start to finish

> Kept in step with the same section in
> [`agent-tooling.md`](../agent-tooling.md). Both exist on purpose: this is the
> install guide, that is the tooling rationale. Edit both or neither.

The thing worth avoiding is planning in one place and building in another:
generating the four files in a browser chat, then rebuilding the project by
hand inside the workspace. The files are the contract, so they belong in the
repository the agent is editing.

**1. Start from the workspace, not from a chat.** Open or create the T3 Code
workspace for the project first. It is a git repository per thread, which is
what makes the rest of this work.

**2. Install the rules before the first prompt.**

```bash
npx vibekit-framework init --agent t3
```

Do this before asking for any code. An agent that has already written a `src/`
folder has to be talked out of it, and the rules exist to prevent the first
version rather than to fix it.

**3. Plan in the workspace.** Paste `CLAUDE_PROMPT.md` into the thread and
answer the interview there. The agent writes `project-description.md`,
`project-phases.md`, `design-style-guide.md` and `prompt.md` straight into the
project root, because it has file access. Nothing is copied by hand.

**4. Check the plan before any code.**

```bash
pnpm run plan:check
```

This is the step that pays for itself. It finds the contradictions between the
four files: an integration decided in one and absent from the other, a
`[placeholder]` the interview did not replace, a dark mode decision the phase
plan contradicts. Fix those while they are still markdown.

**5. Let the agent read the plan rather than re-derive it.**

```bash
pnpm run plan:manifest
```

Writes `.vibekit/plan.json`: the integrations in play, the entities, the pages,
the phase list and which phase is current. An agent switching into the thread
reads one JSON file instead of re-interpreting a few thousand words of prose,
and two agents reading it reach the same answer. Regenerate it after editing
the plan: it is derived, and editing it does nothing.

**6. Build one phase, then stop.** `project-phases.md` has checkpoints for a
reason. Stopping at one is also what makes switching model safe: the next
agent starts from a checkpoint, not from the middle of a half-written feature.

**7. Verify in the preview, not in the transcript.** T3 Code gives you a
collaborative browser preview, so use it: start the dev server, open the page
the phase was about, click the main flow, and look at the empty and error
states. A phase is done when it has been run. `references/verification.md` is
the full contract.

**8. Run the checks before marking the phase complete.**

```bash
pnpm build
pnpm run plan:check
pnpm run env:check
```

Then the review prompts: `pre-design-review.md` against the style guide, and
`pre-deploy-review.md` before going live. Fix every Critical.

**9. Report what is actually true.** Which tasks are done, which need
credentials nobody has provided yet, and which are not started. Say it in those
three groups rather than as one claim of completion.

### Switching model mid-project

The rules follow you, because step 2 wrote the file every agent reads. Two
things still need care:

- **Stop at a phase checkpoint first.** Handing a half-finished feature to a
  different model is how two implementations of the same thing end up in one
  codebase.
- **Regenerate the manifest** if the plan changed, so the incoming agent reads
  the current state and not the one from two phases ago.

### If credentials are missing

A workspace usually has no Neon, Upstash or R2 credentials on the first day,
and that is not a reason to stop building. Set `DATA_MODE=local` and the
optional integrations stand in for themselves: uploads go to disk, the cache
lives in memory, email is logged. `references/local-first.md` covers it,
including why the database stays Postgres.

---

## Multi-agent setup (use VibeKit with multiple agents)

If you switch between agents on the same project, install for all of them at once:

```bash
# One-shot: install for Claude Code (project-local), Cursor, Codex/Gemini, Cline, Windsurf
mkdir -p .claude/skills/vibekit .cursor/rules

curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/SKILL.md \
  -o .claude/skills/vibekit/SKILL.md

curl -fsSL https://raw.githubusercontent.com/MUKE-coder/vibekit/main/skill/AGENTS.md \
  -o AGENTS.md

# Symlink AGENTS.md to the per-agent filenames
ln -sf AGENTS.md .cursor/rules/vibekit.mdc
ln -sf AGENTS.md .clinerules
ln -sf AGENTS.md .windsurfrules
ln -sf AGENTS.md GEMINI.md
```

(On Windows PowerShell, replace `ln -sf` with `New-Item -ItemType SymbolicLink -Path <link> -Target <target>` or just `Copy-Item`.)

---

## Updating the rules

The rules content changes as the framework evolves. To pull the latest version, re-run `npx vibekit-framework init --force`, or re-run the same `curl` command for your agent. The new file overwrites the old one: your project files are untouched.

---

## Where this fits in the VibeKit workflow

Install the rules in **Module 03: Initialize the project** of the [tutorial](https://vibekit.desishub.com/tutorial). `npx vibekit-framework init` does this step *and* copies `master_prompt.md`, `jb-components.md` and `pre-deploy-review.md` into your project root in one command: the manual commands on this page are the fallback if you'd rather do it by hand or need a target the CLI doesn't cover yet.

If you skip this step, VibeKit still works: the agent reads the framework files manually when you paste `prompt.md` (the build prompt). Installing the rules just makes them load automatically without a long paste.
