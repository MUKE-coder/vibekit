#!/usr/bin/env node
/**
 * Takes a finished project from "it works on my machine" to a live URL.
 *
 * Opens a page on localhost that shows the five things that have to happen,
 * what exactly will be created, and one button. After that button it runs the
 * whole sequence and streams progress back: create the GitHub repo, push, create
 * the Vercel project, push the environment variables, deploy.
 *
 * Why a page and not a prompt: the audience is people who have never used a
 * terminal. A wall of `gh` and `vercel` commands is the step where they give up,
 * and a half-finished sequence (repo created, nothing deployed) is worse than
 * not starting. So the sequence is one confirmation and then automatic, and
 * nothing irreversible happens before that confirmation.
 *
 * Zero dependencies. It shells out to `git`, `gh` and `vercel`, which the
 * preflight checks for first, including that they are signed in: the most
 * common failure here is not a bug, it is a logged-out CLI.
 *
 * Usage:
 *   node scripts/deploy.mjs              preflight, then the page
 *   node scripts/deploy.mjs --dry-run    print the plan and exit, change nothing
 *   node scripts/deploy.mjs --check      preflight only, exit 1 if not ready
 *   node scripts/deploy.mjs --public     plan a public repo instead of private
 *   node scripts/deploy.mjs --ui         serve the page even without a TTY
 */

import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

import {
  parseExample,
  parseEnvFile,
  isUnset,
  looksLikePlaceholder,
  DEPLOY_MODES,
} from "./setup-env.mjs";

const CWD = process.cwd();
const EXAMPLE = path.join(CWD, ".env.example");
const LOCAL = path.join(CWD, ".env.local");
const ARGS = new Set(process.argv.slice(2));
const DRY_RUN = ARGS.has("--dry-run");
const CHECK_ONLY = ARGS.has("--check");
const WANT_PUBLIC = ARGS.has("--public");
const FORCE_UI = ARGS.has("--ui");
const IS_WINDOWS = process.platform === "win32";

const c = process.env.NO_COLOR
  ? { b: (s) => s, dim: (s) => s, red: (s) => s, green: (s) => s, cyan: (s) => s, yellow: (s) => s }
  : {
      b: (s) => `\x1b[1m${s}\x1b[0m`,
      dim: (s) => `\x1b[2m${s}\x1b[0m`,
      red: (s) => `\x1b[31m${s}\x1b[0m`,
      green: (s) => `\x1b[32m${s}\x1b[0m`,
      cyan: (s) => `\x1b[36m${s}\x1b[0m`,
      yellow: (s) => `\x1b[33m${s}\x1b[0m`,
    };

/* ------------------------------------------------------------ running things */

const SHELL_UNSAFE = /[;&|`$<>(){}[\]!#*?~"'\\\s]/;

/**
 * Runs a command and resolves with its code and output. Never rejects on a
 * non-zero exit: a failing `gh auth status` is an answer, not an exception.
 *
 * Spawned without a shell wherever that works, which on a normal machine is
 * git and gh. The Vercel CLI is usually a .cmd shim on Windows and cannot be
 * spawned directly, so that one falls back to a shell. A shell concatenates
 * arguments instead of passing them as a vector, and one of these arguments is
 * a project name typed into a web form, so the fallback refuses any argument
 * carrying a shell metacharacter. Doing that here is what makes it a guarantee
 * rather than a convention the callers have to remember.
 */
function run(cmd, args, { input, cwd = CWD, env } = {}) {
  return attempt(false);

  function attempt(useShell) {
    return new Promise((resolve) => {
      // Through a shell, the command goes as one pre-joined string with an
      // empty argument vector. Node only warns about unescaped arguments when
      // given both a shell and an args array, and the guard above has already
      // established that every argument is a bare token with no whitespace, so
      // joining on a single space cannot change where one argument ends.
      let spawnCmd = cmd;
      let spawnArgs = args;
      if (useShell) {
        const bad = args.find((a) => SHELL_UNSAFE.test(String(a)));
        if (bad !== undefined) {
          resolve({ code: -1, stdout: "", stderr: `refusing unsafe argument: ${bad}` });
          return;
        }
        spawnCmd = [cmd, ...args].join(" ");
        spawnArgs = [];
      }

      let child;
      try {
        child = spawn(spawnCmd, spawnArgs, {
          cwd,
          shell: useShell,
          env: env ? { ...process.env, ...env } : process.env,
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (err) {
        resolve(retryOr(useShell, err, resolve));
        return;
      }

      let stdout = "";
      let stderr = "";
      let settled = false;

      child.stdout?.on("data", (d) => (stdout += d));
      child.stderr?.on("data", (d) => (stderr += d));

      child.on("error", (err) => {
        if (settled) return;
        settled = true;
        // ENOENT or EINVAL without a shell means a shim we cannot exec
        // directly, not a missing tool. Try once more through the shell.
        if (!useShell && (err?.code === "ENOENT" || err?.code === "EINVAL")) {
          attempt(true).then(resolve);
          return;
        }
        resolve({ code: -1, stdout, stderr: String(err?.message ?? err) });
      });

      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        resolve({ code: code ?? -1, stdout, stderr });
      });

      if (input !== undefined) child.stdin?.end(input);
      else child.stdin?.end();
    });
  }

  function retryOr(useShell, err, resolve) {
    if (!useShell) return attempt(true);
    return { code: -1, stdout: "", stderr: String(err?.message ?? err) };
  }
}

/**
 * Pulls a username out of CLI output that may also carry warnings. `vercel
 * whoami` prints config-file complaints on stdout next to the answer, and those
 * lines were ending up in the UI as if they were the account name.
 */
function pickName(out) {
  const lines = String(out || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[a-z0-9][a-z0-9._-]*$/i.test(l));
  return lines.length > 0 ? lines[lines.length - 1] : null;
}

/** True when the command exists and runs. */
async function have(cmd, args = ["--version"]) {
  const { code } = await run(cmd, args);
  return code === 0;
}

/* ------------------------------------------------------------------ preflight */

/**
 * Everything that has to be true before any of this can work. Each check
 * returns a fix the user can act on, because "deploy failed" with no next step
 * is the thing that makes people abandon a project.
 */
async function preflight() {
  const checks = [];
  const add = (ok, label, detail, fix) => checks.push({ ok, label, detail, fix });

  // ── Tooling ───────────────────────────────────────────────────────────────
  const hasGit = await have("git");
  add(hasGit, "git", hasGit ? "installed" : "not found", "Install Git: https://git-scm.com/downloads");

  const hasGh = await have("gh", ["--version"]);
  add(
    hasGh,
    "GitHub CLI",
    hasGh ? "installed" : "not found",
    "Install the GitHub CLI: https://cli.github.com",
  );

  let ghUser = null;
  if (hasGh) {
    // `gh auth status` writes to stderr and exits non-zero when logged out.
    const res = await run("gh", ["auth", "status"]);
    const who = await run("gh", ["api", "user", "--jq", ".login"]);
    ghUser = who.code === 0 ? who.stdout.trim() : null;
    add(
      res.code === 0 && !!ghUser,
      "GitHub sign-in",
      ghUser ? `signed in as ${ghUser}` : "not signed in",
      "Run: gh auth login",
    );
  }

  const hasVercel = await have("vercel", ["--version"]);
  add(
    hasVercel,
    "Vercel CLI",
    hasVercel ? "installed" : "not found",
    "Install it: npm i -g vercel",
  );

  let vercelUser = null;
  if (hasVercel) {
    const res = await run("vercel", ["whoami"]);
    vercelUser = res.code === 0 ? pickName(res.stdout) : null;
    add(
      !!vercelUser,
      "Vercel sign-in",
      vercelUser ? `signed in as ${vercelUser}` : "not signed in",
      "Run: vercel login",
    );
  }

  // ── Repository state ──────────────────────────────────────────────────────
  let branch = null;
  let hasCommits = false;
  let remote = null;
  if (hasGit) {
    const isRepo = await run("git", ["rev-parse", "--is-inside-work-tree"]);
    add(
      isRepo.code === 0,
      "Git repository",
      isRepo.code === 0 ? "initialised" : "this folder is not a git repository",
      "Run: git init",
    );

    if (isRepo.code === 0) {
      const b = await run("git", ["branch", "--show-current"]);
      branch = b.stdout.trim() || "main";

      const count = await run("git", ["rev-list", "--count", "HEAD"]);
      hasCommits = count.code === 0 && Number(count.stdout.trim()) > 0;
      add(
        hasCommits,
        "A first commit",
        hasCommits ? `on ${branch}` : "nothing committed yet",
        'Run: git add -A && git commit -m "Initial commit"',
      );

      const r = await run("git", ["remote", "get-url", "origin"]);
      remote = r.code === 0 ? r.stdout.trim() : null;
    }
  }

  // ── The one that must never be wrong ─────────────────────────────────────
  // Pushing .env.local to GitHub publishes every key in it. Checked with
  // check-ignore rather than by reading .gitignore, so a negation rule or a
  // global ignore file is accounted for.
  if (hasGit && existsSync(LOCAL)) {
    const ignored = await run("git", ["check-ignore", "-q", ".env.local"]);
    add(
      ignored.code === 0,
      ".env.local is gitignored",
      ignored.code === 0 ? "yes" : "NO: your keys would be published",
      "Add a line reading .env.local to .gitignore, then commit that change",
    );

    // Already committed in a past commit? Then ignoring it now changes nothing.
    const tracked = await run("git", ["ls-files", "--error-unmatch", ".env.local"]);
    if (tracked.code === 0) {
      add(
        false,
        ".env.local not in git history",
        "it is tracked by git, so it is already in your history",
        "Run: git rm --cached .env.local, commit, and rotate every key in it",
      );
    }
  }

  // ── Environment ───────────────────────────────────────────────────────────
  const specs = existsSync(EXAMPLE) ? parseExample(readFileSync(EXAMPLE, "utf8")) : [];
  add(
    specs.length > 0,
    ".env.example",
    specs.length > 0 ? `${specs.length} variables declared` : "missing or empty",
    "Run: node scripts/setup-env.mjs",
  );

  const current = parseEnvFile(LOCAL);
  const missing = specs.filter(
    (s) => s.required && s.deploy !== "url" && s.deploy !== "generate" && isUnset(current[s.name], s),
  );
  add(
    missing.length === 0,
    "Required variables set",
    missing.length === 0 ? "all set" : `missing: ${missing.map((s) => s.name).join(", ")}`,
    "Run: node scripts/setup-env.mjs",
  );

  return { checks, specs, current, branch, hasCommits, remote, ghUser, vercelUser };
}

/* ---------------------------------------------------------------- the plan */

/** A safe default project name: the folder, lowercased, punctuation collapsed. */
function defaultName() {
  let base = path.basename(CWD);
  try {
    const pkg = JSON.parse(readFileSync(path.join(CWD, "package.json"), "utf8"));
    if (typeof pkg.name === "string" && pkg.name.trim()) base = pkg.name.trim();
  } catch {
    // no package.json, or not valid JSON: the folder name is fine
  }
  return (
    base
      .toLowerCase()
      .replace(/^@[^/]+\//, "")
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 90) || "my-app"
  );
}

/**
 * What will be created, and what each environment variable becomes in
 * production. This is the object the review screen renders, so it has to be
 * the whole truth: anything that happens but is not listed here is a surprise,
 * and a surprise is how trust in a tool like this dies.
 */
function buildPlan(state, overrides = {}) {
  const name = overrides.name || defaultName();
  const visibility = overrides.visibility || (WANT_PUBLIC ? "public" : "private");
  const productionUrl = `https://${name}.vercel.app`;

  const env = state.specs
    .filter((s) => s.deploy !== "skip")
    .map((s) => {
      const local = state.current[s.name];
      const set = !isUnset(local, s);

      if (s.deploy === "url") {
        return { name: s.name, mode: "url", shown: productionUrl, note: "set to your live URL" };
      }
      if (s.deploy === "generate") {
        return { name: s.name, mode: "generate", shown: "a new random secret", note: "fresh for production" };
      }
      // Not in .env.local, but .env.example ships a real default. That default
      // IS the intended production value, so push it. Skipping it was a bug:
      // a variable like AI_DEFAULT_MODEL has a default in the example file and
      // throws when absent, so the app built fine and failed on first use.
      if (!set && s.example && !looksLikePlaceholder(s.example)) {
        return {
          name: s.name,
          mode: "default",
          shown: s.secret ? "hidden" : preview(s.example),
          note: "default from .env.example",
        };
      }

      if (!set) {
        return { name: s.name, mode: "absent", shown: "not set locally", note: s.required ? "required" : "optional" };
      }
      // Never show the value. The page is served over plain HTTP on loopback,
      // and a screen-share of this page should not leak a production key.
      return {
        name: s.name,
        mode: "same",
        shown: s.secret ? "hidden" : preview(local),
        note: "copied from .env.local",
      };
    });

  return {
    name,
    visibility,
    productionUrl,
    branch: state.branch || "main",
    existingRemote: state.remote,
    ghUser: state.ghUser,
    vercelUser: state.vercelUser,
    env,
  };
}

/** A short, non-secret hint of a value, so the user can recognise it. */
function preview(v) {
  const s = String(v);
  return s.length <= 28 ? s : `${s.slice(0, 25)}...`;
}

/* ------------------------------------------------------------ the five steps */

const STEPS = [
  { id: "repo", label: "Create the GitHub repository" },
  { id: "push", label: "Push your code" },
  { id: "project", label: "Create the Vercel project" },
  { id: "env", label: "Add the environment variables" },
  { id: "deploy", label: "Deploy" },
];

/**
 * Runs the sequence, reporting through `emit`. Stops at the first failure:
 * continuing past a failed step is how you end up with a repo full of code and
 * a project that was never linked to it.
 */
async function orchestrate(plan, state, emit) {
  const log = (msg) => emit({ type: "log", msg });
  const begin = (id) => emit({ type: "step", id, status: "running" });
  const done = (id, detail) => emit({ type: "step", id, status: "done", detail });
  const failed = (id, detail) => emit({ type: "step", id, status: "failed", detail });

  // ── 1. The repository ────────────────────────────────────────────────────
  begin("repo");
  let repoUrl = plan.existingRemote;
  if (repoUrl) {
    log(`origin already points at ${repoUrl}, keeping it.`);
    done("repo", "already existed");
  } else {
    const res = await run("gh", [
      "repo",
      "create",
      plan.name,
      `--${plan.visibility}`,
      "--source=.",
      "--remote=origin",
    ]);
    if (res.code !== 0) {
      failed("repo", firstLine(res.stderr) || "gh repo create failed");
      log(res.stderr.trim());
      return { ok: false };
    }
    const url = await run("git", ["remote", "get-url", "origin"]);
    repoUrl = url.stdout.trim();
    log(`Created ${plan.visibility} repository ${plan.name}.`);
    done("repo", plan.visibility);
  }

  // ── 2. Push ──────────────────────────────────────────────────────────────
  begin("push");
  const push = await run("git", ["push", "-u", "origin", plan.branch]);
  if (push.code !== 0) {
    failed("push", firstLine(push.stderr) || "git push failed");
    log(push.stderr.trim());
    return { ok: false };
  }
  log(`Pushed ${plan.branch}.`);
  done("push", plan.branch);

  // ── 3. The Vercel project ────────────────────────────────────────────────
  begin("project");
  const link = await run("vercel", ["link", "--yes", "--project", plan.name]);
  if (link.code !== 0) {
    failed("project", firstLine(link.stderr) || "vercel link failed");
    log(link.stderr.trim());
    return { ok: false };
  }
  log(`Linked this folder to the Vercel project ${plan.name}.`);
  done("project", plan.name);

  // ── 4. Environment variables ─────────────────────────────────────────────
  // Done before the deploy on purpose: the build reads these, so a deploy that
  // runs first builds without them and fails in a way that looks unrelated.
  begin("env");
  let pushed = 0;
  const skipped = [];
  for (const item of plan.env) {
    if (item.mode === "absent") {
      skipped.push(item.name);
      continue;
    }

    let value;
    if (item.mode === "url") value = plan.productionUrl;
    else if (item.mode === "generate") value = randomBytes(32).toString("base64");
    else if (item.mode === "default") {
      value = state.specs.find((s) => s.name === item.name)?.example;
    } else value = state.current[item.name];

    if (value === undefined || value === "") {
      skipped.push(item.name);
      continue;
    }

    // --force overwrites an existing variable for the same target, so this is
    // idempotent in one command. The obvious alternative, removing first, is
    // worse in three ways: it is two round trips, it leaves a window where the
    // variable does not exist, and `vercel env remove --yes` is deprecated and
    // is refused outright for agents on current CLI versions. --force is
    // accepted by both the version installed here and current ones.
    const res = await run("vercel", ["env", "add", item.name, "production", "--force", "--yes"], {
      input: value,
    });
    if (res.code !== 0) {
      // Never echo the value into the log, even on failure.
      failed("env", `could not set ${item.name}`);
      log(`Failed on ${item.name}: ${firstLine(res.stderr)}`);
      return { ok: false };
    }
    pushed += 1;
    log(`Set ${item.name}${item.mode === "same" ? "" : ` (${item.note})`}.`);
  }
  if (skipped.length > 0) log(`Not set, because they are not set locally: ${skipped.join(", ")}.`);
  done("env", `${pushed} set`);

  // ── 5. Deploy ────────────────────────────────────────────────────────────
  begin("deploy");
  const dep = await run("vercel", ["deploy", "--prod", "--yes"]);
  if (dep.code !== 0) {
    failed("deploy", firstLine(dep.stderr) || "the build failed");
    log(dep.stderr.trim().slice(-4000));
    return { ok: false };
  }
  const liveUrl = lastUrl(dep.stdout) || plan.productionUrl;
  log(`Deployed to ${liveUrl}.`);
  done("deploy", liveUrl);

  return { ok: true, liveUrl, repoUrl };
}

function firstLine(s) {
  return String(s || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)[0];
}

/** The Vercel CLI prints the deployment URL on stdout; take the last one. */
function lastUrl(s) {
  const m = String(s || "").match(/https:\/\/[^\s]+/g);
  return m ? m[m.length - 1] : null;
}

/* ------------------------------------------------------------------- the page */

const PAGE = (plan, checks, token) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Deploy ${esc(plan.name)}</title>
<style>
  :root{
    --bg:#0b0b0c; --panel:#141416; --panel-2:#1b1b1f; --border:#2a2a30;
    --border-strong:#3a3a42; --text:#f4f4f5; --text-2:#a6a6ad; --text-3:#72727a;
    --accent:#6366f1; --accent-fg:#fff; --ok:#22c55e; --bad:#f87171;
    --warn:#fbbf24; --radius:10px;
  }
  @media (prefers-color-scheme: light){
    :root{ --bg:#faf9f8; --panel:#fff; --panel-2:#f4f4f5; --border:#e4e4e7;
      --border-strong:#c8c8cf; --text:#18181b; --text-2:#52525b; --text-3:#8a8a93; }
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);
    font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
    display:flex;align-items:flex-start;justify-content:center;padding:48px 20px}
  .wrap{width:100%;max-width:660px}
  .eyebrow{font:500 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;
    letter-spacing:.12em;text-transform:uppercase;color:var(--text-3)}
  h1{font-size:26px;line-height:1.2;margin:14px 0 6px;letter-spacing:-.02em}
  .sub{color:var(--text-2);margin:0 0 28px}
  .card{background:var(--panel);border:1px solid var(--border);
    border-radius:var(--radius);padding:24px;margin-bottom:18px}
  .card h2{font-size:15px;margin:0 0 16px;letter-spacing:-.01em}
  .row{display:flex;gap:10px;align-items:baseline;padding:7px 0;
    border-bottom:1px solid var(--border);font-size:14px}
  .row:last-child{border-bottom:0}
  .row .k{color:var(--text-2);flex:0 0 190px}
  .row .v{color:var(--text);font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;
    word-break:break-all}
  .pill{font:600 10px/1 ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;
    padding:4px 7px;border-radius:5px;border:1px solid var(--border-strong);color:var(--text-2)}
  .pill.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 40%,transparent)}
  .pill.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 40%,transparent)}
  .pill.warn{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 40%,transparent)}
  label{display:block;font-size:13px;color:var(--text-2);margin:0 0 6px}
  input[type=text]{width:100%;padding:11px 13px;background:var(--bg);color:var(--text);
    border:1px solid var(--border-strong);border-radius:8px;
    font:13px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace}
  input[type=text]:focus{outline:2px solid var(--accent);outline-offset:1px;border-color:var(--accent)}
  .choice{display:flex;gap:8px;margin-top:10px}
  .choice button{flex:1;padding:10px;background:var(--panel-2);color:var(--text-2);
    border:1px solid var(--border-strong);border-radius:8px;cursor:pointer;font:inherit;font-size:13px}
  .choice button[aria-pressed=true]{background:var(--accent);color:var(--accent-fg);
    border-color:var(--accent)}
  .warning{margin:0 0 18px;padding:13px 15px;border-radius:8px;font-size:13.5px;
    background:color-mix(in srgb,var(--warn) 12%,transparent);
    border:1px solid color-mix(in srgb,var(--warn) 35%,transparent);color:var(--text)}
  .go{width:100%;padding:14px;margin-top:4px;background:var(--accent);color:var(--accent-fg);
    border:0;border-radius:9px;font:600 15px/1 inherit;cursor:pointer}
  .go:disabled{opacity:.45;cursor:not-allowed}
  .steps li{list-style:none;display:flex;gap:11px;align-items:flex-start;padding:9px 0;
    border-bottom:1px solid var(--border)}
  .steps{margin:0;padding:0}
  .steps li:last-child{border-bottom:0}
  .dot{flex:0 0 18px;height:18px;margin-top:2px;border-radius:50%;
    border:2px solid var(--border-strong);display:grid;place-items:center;font-size:10px}
  .dot.running{border-color:var(--accent);border-top-color:transparent;animation:spin .7s linear infinite}
  .dot.done{border-color:var(--ok);background:var(--ok);color:#04130a}
  .dot.failed{border-color:var(--bad);background:var(--bad);color:#1a0505}
  @keyframes spin{to{transform:rotate(360deg)}}
  @media (prefers-reduced-motion: reduce){ .dot.running{animation:none} }
  .slabel{flex:1}
  .sdetail{color:var(--text-3);font:12px/1.5 ui-monospace,monospace;word-break:break-all}
  pre.log{margin:16px 0 0;padding:14px;background:var(--bg);border:1px solid var(--border);
    border-radius:8px;font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;
    color:var(--text-2);max-height:260px;overflow:auto;white-space:pre-wrap}
  .live{display:block;margin-top:18px;padding:15px;border-radius:9px;text-align:center;
    background:color-mix(in srgb,var(--ok) 14%,transparent);
    border:1px solid color-mix(in srgb,var(--ok) 40%,transparent);
    color:var(--text);font-weight:600;text-decoration:none}
  .foot{color:var(--text-3);font-size:12.5px;text-align:center;margin-top:22px}
</style></head><body><div class="wrap">

<div class="eyebrow">VibeKit</div>
<h1>Put ${esc(plan.name)} online</h1>
<p class="sub">Five things have to happen. This page does all of them.</p>

<div id="setup">
  <div class="card">
    <h2>Before we start</h2>
    ${checks
      .map(
        (ch) => `<div class="row">
        <span class="k">${esc(ch.label)}</span>
        <span class="v">${esc(ch.detail)}</span>
        <span class="pill ${ch.ok ? "ok" : "bad"}">${ch.ok ? "ok" : "fix"}</span>
      </div>${
        ch.ok
          ? ""
          : `<div class="row"><span class="k"></span><span class="v" style="color:var(--text-2)">${esc(ch.fix)}</span></div>`
      }`,
      )
      .join("")}
  </div>

  <div class="card">
    <h2>What will be created</h2>
    <label for="name">Repository and project name</label>
    <input type="text" id="name" value="${esc(plan.name)}" spellcheck="false">
    <div class="choice" role="group" aria-label="Repository visibility">
      <button type="button" id="priv" aria-pressed="true">Private</button>
      <button type="button" id="pub" aria-pressed="false">Public</button>
    </div>
    <div style="margin-top:18px">
      <div class="row"><span class="k">GitHub account</span><span class="v">${esc(plan.ghUser || "not signed in")}</span></div>
      <div class="row"><span class="k">Vercel account</span><span class="v">${esc(plan.vercelUser || "not signed in")}</span></div>
      <div class="row"><span class="k">Branch to push</span><span class="v">${esc(plan.branch)}</span></div>
      <div class="row"><span class="k">Your site will be at</span><span class="v" id="url">${esc(plan.productionUrl)}</span></div>
    </div>
  </div>

  <div class="card">
    <h2>Environment variables (${plan.env.length})</h2>
    ${plan.env
      .map(
        (e) => `<div class="row">
          <span class="k">${esc(e.name)}</span>
          <span class="v">${esc(e.shown)}</span>
          <span class="pill ${e.mode === "absent" ? (e.note === "required" ? "bad" : "warn") : "ok"}">${esc(e.note)}</span>
        </div>`,
      )
      .join("")}
  </div>

  <p class="warning" id="vis-warning" hidden>
    A public repository means anyone can read your code. Your keys are not in it,
    but any comment or note you left in the code is readable by everybody.
  </p>

  <button class="go" id="go"${checks.every((ch) => ch.ok) ? "" : " disabled"}>
    ${checks.every((ch) => ch.ok) ? "Create everything and deploy" : "Fix the items above first"}
  </button>
  <p class="foot">Nothing has happened yet. This button is the point of no return.</p>
</div>

<div id="running" hidden>
  <div class="card">
    <h2>Working</h2>
    <ul class="steps" id="steps">
      ${STEPS.map(
        (s) => `<li data-id="${s.id}"><span class="dot"></span>
          <span class="slabel">${esc(s.label)}</span>
          <span class="sdetail"></span></li>`,
      ).join("")}
    </ul>
    <pre class="log" id="log"></pre>
    <a class="live" id="live" hidden></a>
  </div>
  <p class="foot" id="runfoot">You can leave this page open. It updates itself.</p>
</div>

<script>
  const token = ${JSON.stringify(token)};
  let visibility = ${JSON.stringify(plan.visibility)};

  const nameEl = document.getElementById("name");
  const urlEl  = document.getElementById("url");
  const priv   = document.getElementById("priv");
  const pub    = document.getElementById("pub");
  const warn   = document.getElementById("vis-warning");

  function setVis(v){
    visibility = v;
    priv.setAttribute("aria-pressed", String(v === "private"));
    pub.setAttribute("aria-pressed", String(v === "public"));
    warn.hidden = v !== "public";
  }
  priv.onclick = () => setVis("private");
  pub.onclick  = () => setVis("public");
  setVis(visibility);

  nameEl.oninput = () => {
    const clean = nameEl.value.toLowerCase().replace(/[^a-z0-9._-]+/g,"-").replace(/^-+|-+$/g,"");
    urlEl.textContent = "https://" + (clean || "my-app") + ".vercel.app";
  };

  document.getElementById("go").onclick = async () => {
    document.getElementById("go").disabled = true;
    const res = await fetch("/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, name: nameEl.value, visibility })
    });
    if (!res.ok) { alert("Could not start: " + await res.text()); return; }
    document.getElementById("setup").hidden = true;
    document.getElementById("running").hidden = false;
    listen();
  };

  function listen(){
    const es = new EventSource("/events?token=" + encodeURIComponent(token));
    const logEl = document.getElementById("log");

    es.onmessage = (ev) => {
      const m = JSON.parse(ev.data);

      if (m.type === "log") {
        logEl.textContent += m.msg + "\\n";
        logEl.scrollTop = logEl.scrollHeight;
      }

      if (m.type === "step") {
        const li = document.querySelector('[data-id="' + m.id + '"]');
        if (!li) return;
        const dot = li.querySelector(".dot");
        dot.className = "dot " + m.status;
        dot.textContent = m.status === "done" ? "\\u2713" : m.status === "failed" ? "\\u2715" : "";
        if (m.detail) li.querySelector(".sdetail").textContent = m.detail;
      }

      if (m.type === "finished") {
        es.close();
        const foot = document.getElementById("runfoot");
        if (m.ok) {
          const a = document.getElementById("live");
          a.href = m.liveUrl; a.textContent = "Your site is live at " + m.liveUrl;
          a.hidden = false;
          foot.textContent = "Done. Pushing to this branch again redeploys automatically.";
        } else {
          foot.textContent = "It stopped at the step marked above. The log says why.";
        }
      }
    };
  }
</script>
</div></body></html>`;

function esc(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch],
  );
}

/* ------------------------------------------------------------------- the main */

function printPlan(plan, checks) {
  console.log();
  console.log(`  ${c.b("Deployment plan")}`);
  console.log(`    repository   ${plan.name} (${plan.visibility})`);
  console.log(`    project      ${plan.name}`);
  console.log(`    branch       ${plan.branch}`);
  console.log(`    live URL     ${plan.productionUrl}`);
  console.log();
  console.log(`  ${c.b("Preflight")}`);
  for (const ch of checks) {
    const mark = ch.ok ? c.green("ok") : c.red("fix");
    console.log(`    ${mark}  ${ch.label}: ${c.dim(ch.detail)}`);
    if (!ch.ok) console.log(`        ${c.yellow(ch.fix)}`);
  }
  console.log();
  console.log(`  ${c.b("Environment variables")}`);
  for (const e of plan.env) {
    console.log(`    ${e.name} ${c.dim(`${e.shown}  (${e.note})`)}`);
  }
  console.log();
}

async function main() {
  const state = await preflight();
  const plan = buildPlan(state);
  const ready = state.checks.every((ch) => ch.ok);

  if (DRY_RUN || CHECK_ONLY) {
    printPlan(plan, state.checks);
    if (DRY_RUN) console.log(`  ${c.dim("--dry-run: nothing was created.")}\n`);
    return ready ? 0 : 1;
  }

  // A page is the point of this script, but a CI runner has no browser and
  // nobody to click the button. Printing the plan is the useful thing there.
  if (!process.stdout.isTTY && !FORCE_UI) {
    printPlan(plan, state.checks);
    console.log(`  ${c.dim("Not a terminal, so the page was not opened. Use --dry-run to see the plan.")}\n`);
    return ready ? 0 : 1;
  }

  // The token makes the execute endpoint unguessable, so a page the user
  // happens to have open in another tab cannot post to this server and start a
  // deployment. Combined with binding to loopback, that is the whole threat
  // model: this process can create a public repository.
  const token = randomUUID();
  let started = false;
  const listeners = new Set();

  const emit = (msg) => {
    const line = `data: ${JSON.stringify(msg)}\n\n`;
    for (const res of listeners) res.write(line);
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");

    // A browser will only send Host: 127.0.0.1 or localhost here. Anything else
    // is a DNS-rebinding attempt against a server that can deploy code.
    const host = (req.headers.host || "").split(":")[0];
    if (host !== "127.0.0.1" && host !== "localhost") {
      res.writeHead(403).end("bad host");
      return;
    }

    if (url.pathname === "/" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(PAGE(plan, state.checks, token));
      return;
    }

    if (url.pathname === "/events" && req.method === "GET") {
      if (url.searchParams.get("token") !== token) {
        res.writeHead(403).end("bad token");
        return;
      }
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      res.write(": connected\n\n");
      listeners.add(res);
      req.on("close", () => listeners.delete(res));
      return;
    }

    if (url.pathname === "/start" && req.method === "POST") {
      const body = await readBody(req);
      let parsed;
      try {
        parsed = JSON.parse(body || "{}");
      } catch {
        res.writeHead(400).end("bad json");
        return;
      }
      if (parsed.token !== token) {
        res.writeHead(403).end("bad token");
        return;
      }
      if (started) {
        res.writeHead(409).end("already started");
        return;
      }

      // The button is disabled when a check fails, but a disabled button is a
      // suggestion, not a rule. Refuse here too: a sequence begun with a
      // failing preflight is how you get a created repository and no
      // deployment, which is the half-finished state this flow exists to avoid.
      if (!ready) {
        const broken = state.checks.filter((ch) => !ch.ok).map((ch) => ch.label);
        res.writeHead(409).end(`preflight not satisfied: ${broken.join(", ")}`);
        return;
      }
      started = true;

      const confirmed = buildPlan(state, {
        name: String(parsed.name || plan.name)
          .toLowerCase()
          .replace(/[^a-z0-9._-]+/g, "-")
          .replace(/^-+|-+$/g, ""),
        visibility: parsed.visibility === "public" ? "public" : "private",
      });

      res.writeHead(200, { "content-type": "text/plain" }).end("started");

      // Give the browser a moment to open the event stream, so the first step
      // is not emitted into nothing.
      setTimeout(async () => {
        console.log(`  ${c.b("Deploying")} ${confirmed.name} ${c.dim(`(${confirmed.visibility})`)}`);
        let result;
        try {
          result = await orchestrate(confirmed, state, (m) => {
            if (m.type === "log") console.log(`    ${c.dim(m.msg)}`);
            if (m.type === "step" && m.status === "done") {
              console.log(`    ${c.green("ok")}  ${m.id}${m.detail ? c.dim(` ${m.detail}`) : ""}`);
            }
            if (m.type === "step" && m.status === "failed") {
              console.log(`    ${c.red("x")}   ${m.id}: ${m.detail}`);
            }
            emit(m);
          });
        } catch (err) {
          emit({ type: "log", msg: String(err?.message ?? err) });
          result = { ok: false };
        }
        emit({ type: "finished", ...result });

        if (result.ok) {
          console.log();
          console.log(`  ${c.green("Live:")} ${c.cyan(result.liveUrl)}`);
          console.log(`  ${c.dim("Pushing to this branch again redeploys automatically.")}`);
        } else {
          console.log();
          console.log(`  ${c.red("Stopped.")} ${c.dim("Nothing further was attempted.")}`);
        }
        console.log();
        setTimeout(() => process.exit(result.ok ? 0 : 1), 1500);
      }, 300);
      return;
    }

    res.writeHead(404).end("not found");
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      const href = `http://127.0.0.1:${port}/`;
      console.log();
      console.log(`  ${c.b("Deploy")} ${plan.name}`);
      if (!ready) {
        console.log(`  ${c.yellow("Some checks need fixing first. The page lists them.")}`);
      }
      console.log(`  Open ${c.cyan(href)}`);
      console.log();
      openBrowser(href);
      // Resolved by the exit inside the handler: this server waits for a person.
      void resolve;
    });
  });
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (d) => {
      body += d;
      if (body.length > 1_000_000) req.destroy(); // nothing legitimate is this big
    });
    req.on("end", () => resolve(body));
  });
}

function openBrowser(url) {
  // The URL here is one this process built from a loopback port, never user
  // input, so there is nothing to escape. Passed as a single shell string on
  // Windows because `start` is a shell builtin rather than an executable.
  try {
    if (process.platform === "win32") {
      spawn(`start "" "${url}"`, [], { stdio: "ignore", detached: true, shell: true }).unref();
    } else {
      const cmd = process.platform === "darwin" ? "open" : "xdg-open";
      spawn(cmd, [url], { stdio: "ignore", detached: true }).unref();
    }
  } catch {
    // No browser is fine: the URL is printed above.
  }
}

if (process.argv[1] && isEntryPoint()) {
  main()
    .then((code) => {
      if (typeof code === "number") process.exit(code);
    })
    .catch((err) => {
      console.error(`  deploy failed: ${err?.stack ?? err}`);
      process.exit(1);
    });
}

function isEntryPoint() {
  const invoked = process.argv[1];
  if (!invoked) return false;
  try {
    if (import.meta.url === pathToFileURL(invoked).href) return true;
  } catch {
    // fall through
  }
  try {
    return fileURLToPath(import.meta.url) === path.resolve(invoked);
  } catch {
    return false;
  }
}

export { preflight, buildPlan, defaultName, DEPLOY_MODES, STEPS };
