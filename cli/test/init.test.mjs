import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliRoot = path.resolve(__dirname, "..");
const BIN = path.join(cliRoot, "bin", "vibekit.mjs");

/** Runs the CLI, returning { code, stdout, stderr } without throwing on non-zero. */
async function vibekit(args, options = {}) {
  try {
    const { stdout, stderr } = await run(process.execPath, [BIN, ...args], {
      env: { ...process.env, NO_COLOR: "1" },
      ...options,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code ?? 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}

/**
 * Removes a temp dir, retrying briefly. On Windows a child process that was
 * spawned with its cwd inside the directory keeps a handle on it for a moment
 * after exit, and rmdir fails with EBUSY. The assertions have already run by
 * then, so a leftover temp dir is not worth failing a test over.
 */
async function rmQuiet(d) {
  for (let i = 0; i < 5; i += 1) {
    try {
      await rm(d, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

let dir;

before(async () => {
  // The package must be bundled before it can install anything.
  await run(process.execPath, [path.join(cliRoot, "scripts", "bundle.mjs")]);
});

describe("vibekit CLI", () => {
  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "vibekit-test-"));
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("--help exits 0", async () => {
    const { code, stdout } = await vibekit(["--help"]);
    assert.equal(code, 0);
    assert.match(stdout, /vibekit init/);
  });

  it("bare invocation exits 1 with usage", async () => {
    const { code, stdout } = await vibekit([]);
    assert.equal(code, 1);
    assert.match(stdout, /Usage/);
  });

  it("rejects an unknown agent", async () => {
    const { code, stderr } = await vibekit(["init", "--agent", "bogus", "--yes"]);
    assert.equal(code, 1);
    assert.match(stderr, /Unknown agent/);
  });

  it("rejects an unknown option", async () => {
    const { code, stderr } = await vibekit(["init", "--nope"]);
    assert.equal(code, 1);
    assert.match(stderr, /Unknown option/);
  });

  it("rejects --agent with no value", async () => {
    const { code, stderr } = await vibekit(["init", "--agent"]);
    assert.equal(code, 1);
    assert.match(stderr, /requires a value/);
  });

  it("rejects a nonexistent --dir", async () => {
    const { code, stderr } = await vibekit(["init", "--dir", path.join(dir, "nope"), "--yes"]);
    assert.equal(code, 1);
    assert.match(stderr, /does not exist/);
  });

  it("installs the framework files and the Claude skill", async () => {
    const { code } = await vibekit(["init", "--dir", dir, "--agent", "claude", "--yes"]);
    assert.equal(code, 0);

    for (const f of ["master_prompt.md", "jb-components.md", "pre-deploy-review.md", "pre-design-review.md"]) {
      assert.ok(existsSync(path.join(dir, f)), `${f} should exist`);
    }
    assert.ok(existsSync(path.join(dir, ".claude/skills/vibekit/SKILL.md")));

    // The skill must keep its frontmatter or Claude Code won't register it.
    const skill = await readFile(path.join(dir, ".claude/skills/vibekit/SKILL.md"), "utf8");
    assert.match(skill, /^---\r?\nname: vibekit/);
  });

  it("is idempotent: a second run reports no changes", async () => {
    const { code, stdout } = await vibekit(["init", "--dir", dir, "--agent", "claude", "--yes"]);
    assert.equal(code, 0);
    assert.match(stdout, /already up to date/);
    assert.doesNotMatch(stdout, /\d+ written/);
  });

  it("leaves a locally modified file alone without --force", async () => {
    const target = path.join(dir, "master_prompt.md");
    await writeFile(target, "MY EDITS", "utf8");

    const { stdout } = await vibekit(["init", "--dir", dir, "--agent", "claude", "--yes"]);
    assert.match(stdout, /exists, left alone/);
    assert.equal(await readFile(target, "utf8"), "MY EDITS");
  });

  it("overwrites with --force", async () => {
    const target = path.join(dir, "master_prompt.md");
    const { code } = await vibekit(["init", "--dir", dir, "--agent", "claude", "--yes", "--force"]);
    assert.equal(code, 0);
    assert.notEqual(await readFile(target, "utf8"), "MY EDITS");
  });

  it("--agent all writes every rules target exactly once", async () => {
    const allDir = await mkdtemp(path.join(tmpdir(), "vibekit-all-"));
    try {
      const { code, stdout } = await vibekit(["init", "--dir", allDir, "--agent", "all", "--yes"]);
      assert.equal(code, 0);

      for (const f of [
        ".claude/skills/vibekit/SKILL.md",
        ".cursor/rules/vibekit.mdc",
        ".clinerules",
        ".windsurfrules",
        "GEMINI.md",
        "AGENTS.md",
        ".cody/instructions.md",
        ".junie/guidelines.md",
      ]) {
        assert.ok(existsSync(path.join(allDir, f)), `${f} should exist`);
      }

      // Agents sharing AGENTS.md must not each rewrite it.
      assert.match(stdout, /already written/);
    } finally {
      await rm(allDir, { recursive: true, force: true });
    }
  });

  // ── Playwright MCP ────────────────────────────────────────────────────────

  it("registers the Playwright MCP server in .mcp.json", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-mcp-"));
    try {
      // --no-skills so the test never touches the network.
      const { code } = await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-skills"]);
      assert.equal(code, 0);
      const cfg = JSON.parse(await readFile(path.join(d, ".mcp.json"), "utf8"));
      assert.deepEqual(cfg.mcpServers.playwright, {
        command: "npx",
        args: ["@playwright/mcp@latest"],
      });
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("also writes .cursor/mcp.json for the cursor agent", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-mcp-cursor-"));
    try {
      await vibekit(["init", "--dir", d, "--agent", "cursor", "--yes", "--no-skills"]);
      assert.ok(existsSync(path.join(d, ".mcp.json")));
      assert.ok(existsSync(path.join(d, ".cursor/mcp.json")));
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("merges MCP config without disturbing existing servers", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-mcp-merge-"));
    try {
      await writeFile(
        path.join(d, ".mcp.json"),
        JSON.stringify({ mcpServers: { mine: { command: "node" } }, keep: true }),
        "utf8",
      );
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-skills"]);
      const cfg = JSON.parse(await readFile(path.join(d, ".mcp.json"), "utf8"));
      assert.ok(cfg.mcpServers.mine, "existing server must be preserved");
      assert.ok(cfg.mcpServers.playwright, "playwright must be added");
      assert.equal(cfg.keep, true, "unrelated keys must be preserved");
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("does not clobber an unparseable .mcp.json", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-mcp-bad-"));
    try {
      const junk = "{ not valid json";
      await writeFile(path.join(d, ".mcp.json"), junk, "utf8");
      const { code, stdout } = await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-skills"]);
      assert.equal(code, 0);
      assert.equal(await readFile(path.join(d, ".mcp.json"), "utf8"), junk);
      assert.match(stdout, /couldn't parse/i);
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("--no-mcp skips MCP config entirely", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-nomcp-"));
    try {
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-skills", "--no-mcp"]);
      assert.ok(!existsSync(path.join(d, ".mcp.json")), ".mcp.json must not be created");
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  // ── ui-ux-pro-max skill ───────────────────────────────────────────────────

  it("skips the skill in non-interactive runs without --skills (no network)", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-skill-"));
    try {
      const { stdout } = await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);
      assert.match(stdout, /skipped in non-interactive mode/i);
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("--agent t3 writes the rules for every agent it drives, AGENTS.md once", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-t3-"));
    try {
      const { stdout } = await vibekit(["init", "--dir", d, "--agent", "t3", "--yes", "--no-mcp"]);

      // T3 Code reads no rules file of its own: it starts the agent's own CLI.
      // So switching model mid-task only keeps the rules if all of these exist.
      assert.ok(existsSync(path.join(d, ".claude", "skills", "vibekit", "SKILL.md")));
      assert.ok(existsSync(path.join(d, "AGENTS.md")));
      assert.ok(existsSync(path.join(d, ".cursor", "rules", "vibekit.mdc")));
      assert.ok(existsSync(path.join(d, "GEMINI.md")));

      // Codex and OpenCode share AGENTS.md, so it must be written once, not twice.
      assert.equal(stdout.match(/→ AGENTS\.md/g)?.length, 1);
      assert.match(stdout, /OpenCode: uses AGENTS\.md, already written/);
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("--agent all skips the harness, which has no rules file of its own", async () => {
    const { resolveTargets, isMetaAgent } = await import("../src/agents.mjs");
    assert.ok(isMetaAgent("t3"));
    assert.ok(!resolveTargets("all").includes("t3"));
    assert.deepEqual(resolveTargets("t3"), ["claude", "codex", "cursor", "gemini", "opencode"]);
    assert.deepEqual(resolveTargets("claude"), ["claude"]);
  });

  it("installs the env scripts and wires both package.json hooks", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-env-"));
    try {
      await writeFile(
        path.join(d, "package.json"),
        JSON.stringify({ name: "t", scripts: { dev: "next dev" } }, null, 2),
      );
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);

      assert.ok(existsSync(path.join(d, "scripts", "setup-env.mjs")));
      assert.ok(existsSync(path.join(d, "scripts", "validate-env-example.mjs")));
      assert.ok(existsSync(path.join(d, "references", "env.example.annotated")));

      const pkg = JSON.parse(await readFile(path.join(d, "package.json"), "utf8"));
      assert.equal(pkg.scripts.predev, "node scripts/setup-env.mjs");
      assert.equal(pkg.scripts["env:check"], "node scripts/validate-env-example.mjs");
      assert.equal(pkg.scripts.dev, "next dev", "must not touch the dev script");
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("wires the deploy script and installs deploy.mjs", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-ship-"));
    try {
      await writeFile(
        path.join(d, "package.json"),
        JSON.stringify({ name: "t", scripts: {} }, null, 2),
      );
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);

      assert.ok(existsSync(path.join(d, "scripts", "deploy.mjs")));
      const pkg = JSON.parse(await readFile(path.join(d, "package.json"), "utf8"));
      assert.equal(pkg.scripts.deploy, "node scripts/deploy.mjs");
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("deploy.mjs refuses to run anything when the preflight fails", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-preflight-"));
    try {
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);

      // No git repo, no .env.example: --check must report not-ready and exit 1
      // rather than starting a sequence it cannot finish.
      const res = await run(process.execPath, [path.join(d, "scripts", "deploy.mjs"), "--check"], {
        cwd: d,
        env: { ...process.env, NO_COLOR: "1" },
      }).then(
        (r) => ({ code: 0, ...r }),
        (e) => ({ code: e.code ?? 1, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }),
      );

      assert.equal(res.code, 1, "an unready project must exit non-zero");
      assert.match(res.stdout, /Deployment plan/);
      assert.match(res.stdout, /not a git repository/);
    } finally {
      await rmQuiet(d);
    }
  });

  it("never clobbers an existing predev or env:check", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-env-keep-"));
    try {
      await writeFile(
        path.join(d, "package.json"),
        JSON.stringify(
          { name: "t", scripts: { predev: "node mine.mjs", "env:check": "node theirs.mjs" } },
          null,
          2,
        ),
      );
      const { stdout } = await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);

      const pkg = JSON.parse(await readFile(path.join(d, "package.json"), "utf8"));
      assert.equal(pkg.scripts.predev, "node mine.mjs");
      assert.equal(pkg.scripts["env:check"], "node theirs.mjs");
      assert.match(stdout, /predev is already/);
      assert.match(stdout, /env:check is already/);
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("the installed env scripts agree on a valid .env.example", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-env-run-"));
    try {
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);

      // The shipped annotated template is the worked example of the convention,
      // so the validator must pass on it even under --strict.
      const example = path.join(d, ".env.example");
      await writeFile(example, await readFile(path.join(d, "references", "env.example.annotated")));

      const validator = path.join(d, "scripts", "validate-env-example.mjs");
      const res = await run(process.execPath, [validator, "--strict"], {
        cwd: d,
        env: { ...process.env, NO_COLOR: "1" },
      });
      // Asserting the behaviour, not the count: the template grows as providers
      // are added, and a hardcoded number just breaks this test when it does.
      assert.match(res.stdout, /^ok .env\.example: \d+ variables annotated/m);
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("installs the plan scripts and wires both package.json hooks", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-plan-"));
    try {
      await writeFile(
        path.join(d, "package.json"),
        JSON.stringify({ name: "t", scripts: {} }, null, 2),
      );
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);

      assert.ok(existsSync(path.join(d, "scripts", "plan-manifest.mjs")));
      assert.ok(existsSync(path.join(d, "scripts", "validate-plan.mjs")));

      const pkg = JSON.parse(await readFile(path.join(d, "package.json"), "utf8"));
      assert.equal(pkg.scripts["plan:check"], "node scripts/validate-plan.mjs");
      assert.equal(pkg.scripts["plan:manifest"], "node scripts/plan-manifest.mjs");
    } finally {
      await rmQuiet(d);
    }
  });

  it("the installed plan scripts catch a contradiction and agree on a fixed plan", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-plan-run-"));
    try {
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);

      // A plan that contradicts itself twice: an unreplaced placeholder, and
      // a dark mode decision the phases ignore.
      const description = [
        "# Demo: Project Description",
        "",
        "## What This App Does",
        "A demo.",
        "",
        "## Features: Complete List",
        "1. Notes: write a note",
        "",
        "## Data Model",
        "- **Note:** id, body",
        "",
        "## Pages / Screens",
        "1. `/notes`: the list",
        "",
        "## Integrations",
        "- **Auth:** Better Auth",
        "- **Email:** [Resend / None]",
        "- **Payments:** None",
        "- **File uploads:** None",
        "- **AI features:** None",
        "- **Dark mode:** No",
        "",
      ].join("\n");

      const phases = [
        "# Demo: Build Phases",
        "",
        "## Phase 1: Foundation",
        "### Tasks",
        "- [ ] Add the Note model and build `/notes`",
        "- [ ] Add next-themes ThemeProvider",
        "",
      ].join("\n");

      await writeFile(path.join(d, "project-description.md"), description);
      await writeFile(path.join(d, "project-phases.md"), phases);
      await writeFile(path.join(d, "design-style-guide.md"), "# Demo: Style\n");
      await writeFile(path.join(d, "prompt.md"), "# Build\n");

      const validator = path.join(d, "scripts", "validate-plan.mjs");
      const env = { ...process.env, NO_COLOR: "1" };

      const bad = await run(process.execPath, [validator], { cwd: d, env }).then(
        (r) => ({ code: 0, ...r }),
        (e) => ({ code: e.code ?? 1, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }),
      );
      assert.equal(bad.code, 1, "a contradictory plan must fail");
      assert.match(bad.stderr, /unreplaced template text/);
      assert.match(bad.stderr, /Dark mode: No/);

      // Fix both and it passes, which is the half that proves the validator is
      // not simply always failing.
      await writeFile(
        path.join(d, "project-description.md"),
        description.replace("[Resend / None]", "None"),
      );
      await writeFile(
        path.join(d, "project-phases.md"),
        phases.replace("- [ ] Add next-themes ThemeProvider", "- [ ] Hardcode the light palette"),
      );

      const good = await run(process.execPath, [validator], { cwd: d, env });
      assert.match(good.stdout, /^ok /m);

      // And the manifest the agents read is generated from the same parse.
      await run(process.execPath, [path.join(d, "scripts", "plan-manifest.mjs")], {
        cwd: d,
        env,
      });
      const manifest = JSON.parse(
        await readFile(path.join(d, ".vibekit", "plan.json"), "utf8"),
      );
      assert.equal(manifest.appName, "Demo");
      assert.deepEqual(manifest.entities, ["Note"]);
      assert.equal(manifest.integrations.darkMode.enabled, false);
      assert.equal(manifest.unresolvedPlaceholders, 0);
    } finally {
      await rmQuiet(d);
    }
  });

  it("the plan checks do not fail open on a plan written in plain markdown", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-plan-plain-"));
    try {
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);

      // The same contradictions, in the markdown somebody writes by hand: plain
      // labels rather than bold ones, a bulleted page list rather than a
      // numbered one, and a qualifier after the decision. Every one of those
      // used to make the parser read an empty section and report "ok".
      const description = [
        "# Demo: Project Description",
        "",
        "## What This App Does",
        "A demo.",
        "",
        "## Features: Complete List",
        "- Notes - write a note",
        "",
        "## Data Model",
        "- Note: id, body",
        "",
        "## Pages / Screens",
        "- `/notes` - the list",
        "- `/settings` - preferences",
        "",
        "## Integrations",
        "- Auth: None (single owner, PIN lock)",
        "- Email: None",
        "- Payments: None",
        "- File uploads: None",
        "- AI features: None",
        "- Dark mode: No",
        "",
      ].join("\n");

      const phases = [
        "# Demo: Build Phases",
        "",
        "## Phase 1: Foundation",
        "### Tasks",
        "- [ ] Add the Note model and build `/notes`",
        "- [ ] Send the digest email with Resend",
        "",
      ].join("\n");

      await writeFile(path.join(d, "project-description.md"), description);
      await writeFile(path.join(d, "project-phases.md"), phases);
      await writeFile(path.join(d, "design-style-guide.md"), "# Demo: Style\n");
      await writeFile(path.join(d, "prompt.md"), "# Build\n");

      const env = { ...process.env, NO_COLOR: "1" };
      const bad = await run(process.execPath, [path.join(d, "scripts", "validate-plan.mjs")], {
        cwd: d,
        env,
      }).then(
        (r) => ({ code: 0, ...r }),
        (e) => ({ code: e.code ?? 1, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }),
      );

      assert.equal(bad.code, 1, "plain markdown must not make the checks pass");
      assert.match(bad.stderr, /Email: None/, "the Resend task contradicts Email: None");

      // The plain sections have to have been read, not skipped: a parse that
      // silently yielded nothing is what made this pass before.
      await run(process.execPath, [path.join(d, "scripts", "plan-manifest.mjs")], {
        cwd: d,
        env,
      });
      const manifest = JSON.parse(
        await readFile(path.join(d, ".vibekit", "plan.json"), "utf8"),
      );
      assert.deepEqual(manifest.entities, ["Note"], "a plain bullet list is a list");
      assert.deepEqual(manifest.pages, ["/notes", "/settings"], "a bulleted page list is a list");
      // "None (single owner, PIN lock)" is a decision not to build auth.
      assert.equal(manifest.integrations.auth.enabled, false);
      assert.equal(manifest.integrations.darkMode.enabled, false);
    } finally {
      await rmQuiet(d);
    }
  });

  it("validate-plan prints the shape it expects", async () => {
    const d = await mkdtemp(path.join(tmpdir(), "vibekit-plan-tpl-"));
    try {
      await vibekit(["init", "--dir", d, "--agent", "claude", "--yes", "--no-mcp"]);
      const out = await run(
        process.execPath,
        [path.join(d, "scripts", "validate-plan.mjs"), "--template"],
        { cwd: d, env: { ...process.env, NO_COLOR: "1" } },
      );
      // Every heading the parser matches by name has to appear, or the template
      // is not the contract it claims to be.
      for (const heading of [
        "## What This App Does",
        "## Features: Complete List",
        "## Data Model",
        "## Pages / Screens",
        "## Integrations",
      ]) {
        assert.ok(out.stdout.includes(heading), `--template is missing "${heading}"`);
      }
    } finally {
      await rmQuiet(d);
    }
  });
});
