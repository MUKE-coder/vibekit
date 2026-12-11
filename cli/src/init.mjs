import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { AGENTS, AGENT_KEYS, detectAgent, isMetaAgent, resolveTargets } from "./agents.mjs";
import { FRAMEWORK_FILES, REFERENCE_FILES, SCAFFOLD_FILES, displayPath, readTemplate, writeFileSafe } from "./files.mjs";
import { installPlaywrightMcp } from "./mcp.mjs";
import { installUiUxSkill, UIUX_MANUAL_CMD } from "./skills.mjs";
import { bold, confirm, cyan, dim, fail, green, log, ok, select, skip, step, warn, isInteractive } from "./ui.mjs";

/**
* Adds `"predev": "node scripts/setup-env.mjs"` to the project's package.json,
 * so a missing environment variable is caught by `pnpm dev` itself.
 *
 * Only when package.json exists: `init` is often run before the Next app is
 * scaffolded, and writing one here would fight create-next-app. When it is
 * absent, master_prompt.md tells the agent to add the hook in Phase 1, which is
 * the other half of this.
 *
 * Never clobbers an existing predev: chaining somebody else's hook is their
 * decision, so this reports it and leaves it.
 */
async function wirePredev(cwd) {
  const pkgPath = path.join(cwd, "package.json");
  if (!existsSync(pkgPath)) {
    skip("package.json not here yet: the agent adds the predev hook in Phase 1");
    return;
  }

  let pkg;
  try {
    pkg = JSON.parse(await readFile(pkgPath, "utf8"));
  } catch {
    warn("package.json could not be parsed, leaving it alone");
    return;
  }

  const HOOK = "node scripts/setup-env.mjs";
  const LINT = "node scripts/validate-env-example.mjs";
  const SHIP = "node scripts/deploy.mjs";
  pkg.scripts ??= {};
  let changed = false;

  if (pkg.scripts.predev === HOOK) {
    skip("predev already wired");
  } else if (pkg.scripts.predev) {
    // Someone else's predev is theirs. Clobbering it would break their build
    // to fix a problem they have not got.
    warn(`predev is already "${pkg.scripts.predev}", leaving it alone`);
    log(dim(`     Add this yourself to enable the env form: ${HOOK}`));
  } else {
    pkg.scripts.predev = HOOK;
    changed = true;
    ok("package.json: predev runs the env check before dev");
  }

  if (pkg.scripts["env:check"] === LINT) {
    skip("env:check already wired");
  } else if (pkg.scripts["env:check"]) {
    warn(`env:check is already "${pkg.scripts["env:check"]}", leaving it alone`);
  } else {
    pkg.scripts["env:check"] = LINT;
    changed = true;
    ok("package.json: env:check validates the .env.example annotations");
  }

  // Named "deploy" because that is what people look for, but note that
  // `pnpm deploy` is one of pnpm's own builtins and will NOT run this: it has
  // to be `pnpm run deploy`. npm and yarn have no such conflict.
  if (pkg.scripts.deploy === SHIP) {
    skip("deploy already wired");
  } else if (pkg.scripts.deploy) {
    warn(`deploy is already "${pkg.scripts.deploy}", leaving it alone`);
  } else {
    pkg.scripts.deploy = SHIP;
    changed = true;
    ok("package.json: deploy opens the one-click deploy page");
  }

  if (changed) {
    // Two spaces and a trailing newline: what npm itself writes.
    await writeFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  }
}

/**
 * `vibekit init`: replaces quickstart step 5.
 *
 * Previously the user had to open GitHub, download master_prompt.md,
 * jb-components.md and pre-deploy-review.md by hand, drop them in the project
 * root, then run a separate curl command to install the agent rules. Four manual
 * steps that silently half-complete if any one is skipped. This does all of it,
 * idempotently, and tells you exactly what changed.
 */
export async function init(options) {
  const cwd = path.resolve(options.dir ?? process.cwd());

  // Validate everything we can before printing the banner, so failures read as
  // errors rather than a half-finished run.
  if (!existsSync(cwd)) {
    fail(`Directory does not exist: ${cwd}`);
    return 1;
  }

  let agentKey = options.agent;

  if (agentKey && agentKey !== "all" && !AGENTS[agentKey]) {
    fail(`Unknown agent "${agentKey}". Supported: ${AGENT_KEYS.join(", ")}, all`);
    return 1;
  }

  log();
  log(bold(`  VibeKit`) + dim(": framework setup"));
  log(dim(`  ${cwd}`));
  log();

  // ── Choose the agent ────────────────────────────────────────────────────
  if (!agentKey) {
    const detected = detectAgent(existsSync, path.join, cwd);

    if (options.yes || !isInteractive()) {
      agentKey = detected ?? "claude";
      if (!isInteractive() && !options.yes) {
        warn("Not a TTY: using defaults. Pass --agent to be explicit.");
      }
    } else {
      agentKey = await select(
        "Which coding agent are you using?",
        [
          ...AGENT_KEYS.map((k) => ({
            value: k,
            label: AGENTS[k].label,
            hint: isMetaAgent(k)
              ? `drives ${AGENTS[k].drives.length} agents: writes all their rules`
              : k === detected
                ? "detected in this project"
                : undefined,
          })),
          { value: "all", label: "All of them", hint: "writes every rules file" },
        ],
        detected ?? "claude",
      );
    }
  }

  const targets = resolveTargets(agentKey);

  // ── Scope for Claude Code ───────────────────────────────────────────────
  let useGlobal = options.global ?? false;
  if (targets.includes("claude") && options.global === undefined && !options.yes && isInteractive()) {
    const scope = await select(
      "Where should the Claude Code skill go?",
      [
        { value: "project", label: "This project", hint: ".claude/skills/: travels with the repo" },
        { value: "global", label: "All my projects", hint: "~/.claude/skills/" },
      ],
      "project",
    );
    useGlobal = scope === "global";
  }

  log();

  // ── 1. Framework files ──────────────────────────────────────────────────
  const results = { written: 0, skipped: 0, identical: 0 };
  const skippedPaths = [];

  step(`Framework files ${dim("→ project root")}`);
  for (const { name, purpose } of FRAMEWORK_FILES) {
    const content = await readTemplate(name);
    const dest = path.join(cwd, name);
    const result = await writeFileSafe(dest, content, { force: options.force });

    results[result]++;
    if (result === "written") ok(`${name}${dim(`: ${purpose}`)}`);
    else if (result === "identical") skip(`${name}: already up to date`);
    else {
      skip(`${name}: exists, left alone`);
      skippedPaths.push(name);
    }
  }

  // ── 2. On-demand references ─────────────────────────────────────────────
  // A folder rather than more root files: master_prompt.md loads these only
  // when the work calls for them, so they should not crowd the project root.
  log();
  step(`References ${dim("→ references/")}`);
  for (const { name, purpose } of REFERENCE_FILES) {
    const content = await readTemplate(name);
    const result = await writeFileSafe(path.join(cwd, name), content, { force: options.force });

    results[result]++;
    const short = name.replace(/^references\//, "");
    if (result === "written") ok(`${short}${dim(`: ${purpose}`)}`);
    else if (result === "identical") skip(`${short}: already up to date`);
    else {
      skip(`${short}: exists, left alone`);
      skippedPaths.push(name);
    }
  }

  // ── 3. Project scaffolding ──────────────────────────────────
  log();
  step(`Project scripts ${dim("\u2192 scripts/")}`);
  for (const { from, to, purpose } of SCAFFOLD_FILES) {
    const content = await readTemplate(from);
    const result = await writeFileSafe(path.join(cwd, to), content, { force: options.force });

    results[result]++;
    if (result === "written") ok(`${to}${dim(`: ${purpose}`)}`);
    else if (result === "identical") skip(`${to}: already up to date`);
    else {
      skip(`${to}: exists, left alone`);
      skippedPaths.push(to);
    }
  }
  await wirePredev(cwd);

  // ── 4. Agent rules ──────────────────────────────────────────────────────
  log();
  step(`Agent rules`);

  // Several agents share AGENTS.md; only write it once.
  const seen = new Set();

  for (const key of targets) {
    const agent = AGENTS[key];
    const relative = useGlobal && agent.global ? agent.global : agent.project;

    if (seen.has(relative)) {
      skip(`${agent.label}: uses ${relative}, already written`);
      continue;
    }
    seen.add(relative);

    const content = await readTemplate(agent.source === "skill" ? "SKILL.md" : "AGENTS.md");
    const dest = relative.startsWith("~") ? relative : path.join(cwd, relative);
    const result = await writeFileSafe(dest, content, { force: options.force });

    results[result]++;
    const shown = displayPath(dest, cwd);
    if (result === "written") ok(`${agent.label} ${dim(`→ ${shown}`)}${agent.note ? dim(`: ${agent.note}`) : ""}`);
    else if (result === "identical") skip(`${agent.label}: ${shown} already up to date`);
    else {
      skip(`${agent.label}: ${shown} exists, left alone`);
      skippedPaths.push(shown);
    }
  }

  // ── 5. Playwright MCP ───────────────────────────────────────────────────
  // Gives the agent a real browser to verify its own UI work. Pure file I/O: 
  // writes/merges the project MCP config without touching any other server.
  if (options.mcp !== false) {
    log();
    step(`Playwright MCP ${dim("→ browser automation for your agent")}`);
    const mcpResults = await installPlaywrightMcp(cwd, targets, { force: options.force });
    for (const { file, status } of mcpResults) {
      if (status === "written") ok(`playwright ${dim(`→ ${file}`)}`);
      else if (status === "identical") skip(`${file}: already configured`);
      else if (status === "exists") {
        skip(`${file}: a different "playwright" server is set, left alone`);
        skippedPaths.push(file);
      } else if (status === "unparseable") {
        warn(`${file}: couldn't parse existing JSON, left untouched. Add the playwright server manually.`);
      }
    }
    log(dim(`     Restart your agent, then it can drive a browser via @playwright/mcp.`));
  }

  // ── 6. ui-ux-pro-max skill (Claude Code) ────────────────────────────────
  // A Claude Code skill (a git repo), so the install is a clone: the one step
  // that needs the network. Best-effort and non-fatal: skipped in CI unless
  // forced, and a failure just prints the manual command.
  const wantSkill =
    options.skills !== false &&
    targets.includes("claude") &&
    (isInteractive() || options.skills === true);

  if (options.skills !== false && targets.includes("claude")) {
    log();
    step(`ui-ux-pro-max skill ${dim("→ senior-designer rules for Claude Code")}`);
    if (!wantSkill) {
      skip(`skipped in non-interactive mode: re-run with ${cyan("--skills")} to install`);
    } else {
      log(dim(`     cloning… (needs git + network)`));
      const { status, dir } = installUiUxSkill();
      if (status === "installed") ok(`ui-ux-pro-max ${dim(`→ ${dir}`)}`);
      else if (status === "already") skip(`already installed at ${dim(dir)}`);
      else {
        warn(
          status === "no-git"
            ? `git not found: install it, then run:`
            : `couldn't clone the skill. Install it manually:`,
        );
        log(`      ${dim(UIUX_MANUAL_CMD)}`);
      }
    }
  }

  // ── Summary ─────────────────────────────────────────────────────────────
  log();
  const parts = [];
  if (results.written) parts.push(green(`${results.written} written`));
  if (results.identical) parts.push(dim(`${results.identical} already current`));
  if (results.skipped) parts.push(`${results.skipped} skipped`);
  log(`  ${parts.join(dim(" · "))}`);

  if (skippedPaths.length > 0) {
    log();
    warn(`Left existing files alone. Re-run with ${cyan("--force")} to overwrite:`);
    for (const p of skippedPaths) log(`      ${dim(p)}`);
  }

  log();
  log(bold("  Next"));
  log(`  ${dim("1.")} Add your generated ${cyan("project-description.md")}, ${cyan("project-phases.md")},`);
  log(`     ${cyan("design-style-guide.md")} and ${cyan("prompt.md")} to this folder.`);
  log(`  ${dim("2.")} Open your agent and paste ${cyan("prompt.md")} to start Phase 1.`);
  log(`  ${dim("3.")} Before deploying, run ${cyan("pre-deploy-review.md")}.`);
  log();
  log(dim("  Docs: https://vibekit.desishub.com/docs/quickstart"));
  log();

  return 0;
}
