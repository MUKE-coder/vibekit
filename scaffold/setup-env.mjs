#!/usr/bin/env node
/**
 * Walks the user through the environment variables this project needs.
 *
 * Wired as "predev", so `pnpm dev` runs it first. When nothing is missing it
 * prints one line and gets out of the way. When something is missing it serves
 * a short form on localhost, one variable per step, and writes .env.local.
 *
 * Why a standalone server rather than a page in the app: a missing DATABASE_URL
 * makes Prisma throw at import, so by the time a Next route could render the
 * form, the thing that would render it is already broken. This runs before Next
 * starts and needs nothing from it.
 *
 * Zero dependencies, for the same reason the CLI has none: it has to work on a
 * machine where `pnpm install` has not finished.
 *
 * Usage:
 *   node scripts/setup-env.mjs            fill in what is missing
 *   node scripts/setup-env.mjs --check    report and exit 1, for CI
 *   node scripts/setup-env.mjs --all      revisit every variable, not just missing
 *   node scripts/setup-env.mjs --ui       serve the form even without a TTY
 *
 * Variables annotated `# autofill:` are obtained without asking first: see
 * AUTOFILL_MODES. --check never writes, so it does not autofill either.
 */

import { createServer } from "node:http";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const CWD = process.cwd();
const EXAMPLE = path.join(CWD, ".env.example");
const LOCAL = path.join(CWD, ".env.local");
const ARGS = new Set(process.argv.slice(2));
const CHECK_ONLY = ARGS.has("--check");
const REVISIT_ALL = ARGS.has("--all");
const FORCE_UI = ARGS.has("--ui");

// A CI runner has no browser and nobody to type into it. --ui overrides the
// guess, for a terminal that is not a TTY but does have somebody in front of it.
const NON_INTERACTIVE =
  CHECK_ONLY ||
  (!FORCE_UI && (!!process.env.CI || !!process.env.VERCEL || !process.stdout.isTTY));

const c = process.env.NO_COLOR
  ? { b: (s) => s, dim: (s) => s, red: (s) => s, green: (s) => s, cyan: (s) => s }
  : {
      b: (s) => `\x1b[1m${s}\x1b[0m`,
      dim: (s) => `\x1b[2m${s}\x1b[0m`,
      red: (s) => `\x1b[31m${s}\x1b[0m`,
      green: (s) => `\x1b[32m${s}\x1b[0m`,
      cyan: (s) => `\x1b[36m${s}\x1b[0m`,
    };

/**
 * What `# deploy:` in .env.example means. A local value is often wrong in
 * production, and that mismatch is one of the most common ways a first deploy
 * fails: BETTER_AUTH_URL still says http://localhost:3000, so every redirect
 * goes to a machine nobody else can reach.
 */
export const DEPLOY_MODES = {
  same: "Push the local value unchanged. The default, and right for API keys.",
  url: "Replace with the deployment's own URL, which is not known until the project exists.",
  generate: "Mint a fresh secret for production, so a leaked dev secret is not also the live one.",
  skip: "Never push this one. For local-only switches.",
};

/**
 * What `# autofill:` in .env.example means: a value this script can obtain
 * rather than asking a person for it.
 *
 * Every question removed from the form is a question a non-technical user
 * cannot get wrong. `generate` needs nothing at all and should be used for
 * every self-issued secret. The others need their CLI installed and signed in,
 * which is why nothing here is fatal when it fails: it falls back to asking.
 */
export const AUTOFILL_MODES = {
  generate: "Mint it locally with crypto.randomBytes. Needs no account and no network.",
  "vercel-pull": "Read it from the linked Vercel project with `vercel env pull`.",
  neon: "Create or reuse a Neon project with the Neon CLI and take its pooled connection string.",
  prompted:
    "Nothing to fetch and nothing safe to invent: the user runs the command in `steps:` and pastes the result. Says there is no account to create, which is why no `account:` URL is wanted.",
};

/* ------------------------------------------------------------------ parsing */

/**
 * Reads .env.example into a spec, one entry per variable, carrying the comment
 * block directly above it. See scaffold/env.example.annotated for the
 * convention; anything that does not follow it still parses, just with less to
 * show the user.
 */
export function parseExample(text) {
  const vars = [];
  let block = [];
  let lineNo = 0;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    lineNo += 1;

    if (line.startsWith("#")) {
      block.push(line.replace(/^#\s?/, ""));
      continue;
    }
    if (line.trim() === "") {
      block = []; // a blank line ends a block, so a file header is not inherited
      continue;
    }

    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) {
      block = [];
      continue;
    }

    const [, name, rawValue] = m;
    const spec = {
      name,
      line: lineNo,
      example: unquote(rawValue),
      title: "",
      account: "",
      accountName: "",
      steps: [],
      required: true,
      secret: false,
      match: null,
      deploy: "same",
      autofill: "",
    };

    let mode = null;
    for (const cl of block) {
      const low = cl.toLowerCase();
      if (low.startsWith("account:")) {
        spec.account = cl.slice(8).trim();
        mode = null;
      } else if (low.startsWith("steps:")) {
        spec.steps.push(cl.slice(6).trim());
        mode = "steps";
      } else if (low.startsWith("match:")) {
        spec.match = cl.slice(6).trim();
        mode = null;
      } else if (low.startsWith("autofill:")) {
        // How this value can be obtained without asking. See AUTOFILL_MODES.
        spec.autofill = cl.slice(9).trim().toLowerCase();
        mode = null;
      } else if (low.startsWith("deploy:")) {
        // What happens to this variable in production. See DEPLOY_MODES.
        spec.deploy = cl.slice(7).trim().toLowerCase();
        mode = null;
      } else if (low === "optional") {
        spec.required = false;
        mode = null;
      } else if (low === "secret") {
        spec.secret = true;
        mode = null;
      } else if (mode === "steps" && /^\s/.test(cl)) {
        spec.steps.push(cl.trim()); // an indented comment line continues steps
      } else if (!spec.title) {
        spec.title = cl.trim();
        mode = null;
      }
    }

    // "Neon: serverless Postgres" gives the account a name for step 0.
    spec.accountName = spec.title.includes(":")
      ? spec.title.split(":")[0].trim()
      : spec.title || name;

    vars.push(spec);
    block = [];
  }
  return vars;
}

export function unquote(v) {
  const t = v.trim();
  if (t.length > 1 && ((t[0] === '"' && t.endsWith('"')) || (t[0] === "'" && t.endsWith("'")))) {
    return t.slice(1, -1);
  }
  return t;
}

/** Parses a .env file into a plain object. Last assignment wins, as dotenv does. */
export function parseEnvFile(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const m = raw.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) out[m[1]] = unquote(m[2]);
  }
  return out;
}

/**
 * True when a value is absent, or present but obviously still the placeholder.
 * Deliberately conservative: a real value that merely looks odd is left alone,
 * because re-asking for something already set is worse than not asking.
 */
export function isUnset(value, spec) {
  if (value === undefined || value === null || value.trim() === "") return true;
  const v = value.trim();
  if (spec.example && v === spec.example.trim() && looksLikePlaceholder(spec.example)) return true;
  return looksLikePlaceholder(v);
}

export function looksLikePlaceholder(v) {
  const s = v.trim().toLowerCase();
  if (!s) return true;
  return (
    s.includes("your-") ||
    s.includes("your_") ||
    s.includes("changeme") ||
    s.includes("replace-me") ||
    s === "xxx" ||
    s.startsWith("xxxx") ||
    s.includes("<") ||
    s.includes("...") ||
    s.endsWith("_here")
  );
}

/* ------------------------------------------------------------------ autofill */

/**
 * Runs a command, resolving with its output. Spawned without a shell where
 * that works and only falling back to one for a .cmd shim, which is what the
 * Vercel and Neon CLIs are on Windows. Nothing user-supplied reaches these
 * argument lists, but keeping the shell out of the common path costs nothing.
 */
function exec(cmd, args) {
  return new Promise((resolve) => {
    const attempt = (useShell) => {
      let child;
      try {
        child = spawn(useShell ? [cmd, ...args].join(" ") : cmd, useShell ? [] : args, {
          cwd: CWD,
          shell: useShell,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch {
        resolve({ code: -1, stdout: "", stderr: "" });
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
        if (!useShell && (err?.code === "ENOENT" || err?.code === "EINVAL")) {
          attempt(true);
          return;
        }
        resolve({ code: -1, stdout, stderr });
      });
      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        resolve({ code: code ?? -1, stdout, stderr });
      });
    };
    attempt(false);
  });
}

/**
 * Fills in what can be obtained without asking, and returns what it managed.
 *
 * Deliberately best effort. A failure here is not an error: it means the user
 * answers that question in the form instead, which is where they were headed
 * anyway. So nothing in here throws, and nothing blocks on a missing CLI.
 */
async function autofill(specs, current) {
  const filled = new Map();
  const wanted = specs.filter((s) => s.autofill && isUnset(current[s.name], s));
  if (wanted.length === 0) return filled;

  // ── generate: no account, no network, nothing to go wrong ────────────────
  for (const s of wanted.filter((v) => v.autofill === "generate")) {
    filled.set(s.name, randomBytes(32).toString("base64"));
  }

  // ── vercel-pull: one call covers every variable the project already has ──
  if (wanted.some((v) => v.autofill === "vercel-pull")) {
    const pulled = await pullFromVercel();
    for (const s of wanted.filter((v) => v.autofill === "vercel-pull")) {
      const value = pulled[s.name];
      if (value && !isUnset(value, s)) filled.set(s.name, value);
    }
  }

  // ── neon: only with the CLI installed and signed in ──────────────────────
  for (const s of wanted.filter((v) => v.autofill === "neon")) {
    const url = await neonConnectionString();
    if (url) filled.set(s.name, url);
  }

  return filled;
}

/**
 * `vercel env pull` writes a file rather than printing, so it goes to a temp
 * path and is parsed. Pulling straight onto .env.local would be wrong: that
 * file is the user's, and this script is not entitled to rewrite the parts it
 * was not asked about.
 */
async function pullFromVercel() {
  if (!existsSync(path.join(CWD, ".vercel", "project.json"))) return {};

  const tmp = path.join(CWD, ".env.vercel.tmp");
  const res = await exec("vercel", ["env", "pull", tmp, "--environment", "development", "--yes"]);
  if (res.code !== 0 || !existsSync(tmp)) return {};

  try {
    return parseEnvFile(tmp);
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      // A leftover temp file is untidy, not harmful.
    }
  }
}

/**
 * Asks the Neon CLI for a POOLED connection string for the project in context.
 *
 * Pooled on purpose: an app serving traffic on a direct connection exhausts
 * the connection limit, which is the failure `db-provider` exists to describe.
 *
 * Only reuses a project that the CLI already has context for, and never
 * creates one: making a cloud resource on somebody's account as a side effect
 * of running `pnpm dev` is not this script's decision to take.
 */
async function neonConnectionString() {
  const probe = await exec("neonctl", ["--version"]);
  if (probe.code !== 0) return null;

  const res = await exec("neonctl", ["connection-string", "--pooled"]);
  if (res.code !== 0) return null;

  const line = res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => /^postgres(ql)?:\/\//.test(l));
  return line ?? null;
}

/* ------------------------------------------------- writing back to .env.local */

/**
 * Writes the answers into .env.local, replacing the line for a variable it
 * already has and appending the rest. Never reorders or drops a line it does
 * not recognise, because the file is the user's and may hold more than this.
 */
function writeLocal(answers) {
  let lines = existsSync(LOCAL) ? readFileSync(LOCAL, "utf8").split(/\r?\n/) : [];

  if (!existsSync(LOCAL) && existsSync(EXAMPLE)) {
    copyFileSync(EXAMPLE, LOCAL); // keeps the comments, so the file stays readable
    lines = readFileSync(LOCAL, "utf8").split(/\r?\n/);
  }

  for (const [name, value] of Object.entries(answers)) {
    const quoted = /[\s#"']/.test(value) ? JSON.stringify(value) : value;
    const idx = lines.findIndex((l) =>
      new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`).test(l),
    );
    if (idx >= 0) lines[idx] = `${name}=${quoted}`;
    else lines.push(`${name}=${quoted}`);
  }

  if (lines.length && lines[lines.length - 1] !== "") lines.push("");
  writeFileSync(LOCAL, lines.join("\n"), "utf8");
}

/* ------------------------------------------------------------------- the UI */

const PAGE = (steps, accounts, projectName) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Environment setup</title>
<style>
  :root{
    --bg:#0b0b0c; --panel:#141416; --panel-2:#1b1b1f; --border:#2a2a30;
    --border-strong:#3a3a42; --text:#f4f4f5; --text-2:#a6a6ad; --text-3:#72727a;
    --accent:#6366f1; --accent-fg:#fff; --ok:#22c55e; --bad:#f87171; --radius:10px;
  }
  @media (prefers-color-scheme: light){
    :root{ --bg:#faf9f8; --panel:#fff; --panel-2:#f4f4f5; --border:#e4e4e7;
      --border-strong:#c8c8cf; --text:#18181b; --text-2:#52525b; --text-3:#8a8a93; }
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);
    font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
    display:flex;align-items:flex-start;justify-content:center;padding:48px 20px}
  .wrap{width:100%;max-width:620px}
  .eyebrow{font:500 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;
    letter-spacing:.12em;text-transform:uppercase;color:var(--text-3)}
  h1{font-size:26px;line-height:1.2;margin:14px 0 6px;letter-spacing:-.02em}
  .sub{color:var(--text-2);margin:0 0 28px}
  .bar{display:flex;gap:5px;margin-bottom:28px}
  .bar i{height:3px;flex:1;background:var(--border);border-radius:2px;transition:background .18s}
  .bar i.done{background:var(--accent)}
  .card{background:var(--panel);border:1px solid var(--border);
    border-radius:var(--radius);padding:26px}
  .card h2{font-size:18px;margin:0 0 4px;letter-spacing:-.01em}
  .vname{font:600 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;
    color:var(--accent);letter-spacing:.04em}
  .desc{color:var(--text-2);margin:12px 0 0}
  .steps{margin:18px 0 0;padding:16px 18px;background:var(--panel-2);
    border:1px solid var(--border);border-radius:8px;color:var(--text-2);font-size:14px}
  .steps code{font:12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;
    background:var(--bg);border:1px solid var(--border);border-radius:5px;
    padding:1px 5px;color:var(--text);word-break:break-all}
  label{display:block;margin:22px 0 7px;font-weight:500;font-size:13px}
  input[type=text],input[type=password]{width:100%;padding:11px 13px;font:14px/1.4
    ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--text);
    background:var(--bg);border:1px solid var(--border-strong);border-radius:8px}
  input:focus-visible{outline:2px solid var(--accent);outline-offset:1px;border-color:var(--accent)}
  .err{color:var(--bad);font-size:13px;margin-top:8px;display:none}
  .err.show{display:block}
  .row{display:flex;gap:10px;align-items:center;margin-top:26px}
  button{font:500 14px/1 inherit;padding:11px 20px;border-radius:999px;cursor:pointer;
    border:1px solid transparent;transition:filter .15s,background .15s}
  button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  .primary{background:var(--accent);color:var(--accent-fg)}
  .primary:hover{filter:brightness(1.1)}
  .ghost{background:transparent;color:var(--text-2);border-color:var(--border-strong)}
  .ghost:hover{background:var(--panel-2);color:var(--text)}
  .spacer{flex:1}
  a{color:var(--accent)}
  ul.accts{list-style:none;margin:18px 0 0;padding:0;display:grid;gap:10px}
  ul.accts li{border:1px solid var(--border);border-radius:8px;padding:14px 16px;
    background:var(--panel-2)}
  ul.accts b{display:block;font-size:14px}
  ul.accts span{color:var(--text-3);font-size:13px}
  .provides{font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;
    color:var(--text-3);margin-top:6px;display:block}
  .done-ico{font-size:34px}
  @media (prefers-reduced-motion: reduce){*{transition:none!important}}
</style></head><body><div class="wrap">
  <div class="eyebrow">${projectName} setup</div>
  <h1 id="h">Environment variables</h1>
  <p class="sub" id="sub">This takes a few minutes and you only do it once.</p>
  <div class="bar" id="bar"></div>
  <div class="card" id="card"></div>
</div>
<script>
  const STEPS = ${JSON.stringify(steps)};
  const ACCOUNTS = ${JSON.stringify(accounts)};
  const answers = {};
  let i = 0;                       // 0 is the accounts step
  const total = STEPS.length + 2;  // accounts, the variables, then review

  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

  // Renders \`a code span\` and bare URLs inside an instruction line.
  function fmt(s) {
    return esc(s)
      .replace(/\`([^\`]+)\`/g, "<code>$1</code>")
      .replace(/(https?:\\/\\/[^\\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  }

  function bar() {
    el("bar").innerHTML = Array.from({ length: total },
      (_, n) => '<i class="' + (n <= i ? "done" : "") + '"></i>').join("");
  }

  function renderAccounts() {
    el("h").textContent = "First, the accounts you need";
    el("sub").textContent = ACCOUNTS.length
      ? "Create these before you start, then come back. Each one gives you values the next steps ask for."
      : "No external accounts are needed for this project.";
    el("card").innerHTML =
      '<h2>' + ACCOUNTS.length + ' account' + (ACCOUNTS.length === 1 ? '' : 's') + '</h2>' +
      '<p class="desc">Open each in a new tab and sign up. You do not need to configure anything yet.</p>' +
      '<ul class="accts">' + ACCOUNTS.map((a) =>
        '<li><b>' + esc(a.name) + '</b>' +
        (a.url ? '<span><a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(a.url) + '</a></span>' : '') +
        '<span class="provides">' + a.vars.map(esc).join("  ") + '</span></li>').join("") +
      '</ul>' +
      '<div class="row"><div class="spacer"></div>' +
      '<button class="primary" id="next">I have these, continue</button></div>';
    el("next").onclick = () => { i = 1; render(); };
  }

  function renderVar() {
    const s = STEPS[i - 1];
    el("h").textContent = "Step " + i + " of " + STEPS.length;
    el("sub").textContent = s.required ? "Required." : "Optional: leave it blank to skip.";
    el("card").innerHTML =
      '<span class="vname">' + esc(s.name) + '</span>' +
      '<h2 style="margin-top:8px">' + esc(s.title || s.name) + '</h2>' +
      (s.account ? '<p class="desc">From <a href="' + esc(s.account) +
        '" target="_blank" rel="noopener">' + esc(s.account) + '</a></p>' : '') +
      (s.steps.length ? '<div class="steps">' + s.steps.map(fmt).join("<br>") + '</div>' : '') +
      '<label for="v">' + esc(s.name) + '</label>' +
      '<input id="v" type="' + (s.secret ? "password" : "text") +
        '" autocomplete="off" spellcheck="false" value="' +
        esc(answers[s.name] !== undefined ? answers[s.name] : (s.suggest || "")) + '">' +
      '<p class="err" id="err"></p>' +
      '<div class="row">' +
      '<button class="ghost" id="back">Back</button><div class="spacer"></div>' +
      (s.required ? '' : '<button class="ghost" id="skip">Skip</button>') +
      '<button class="primary" id="next">Continue</button></div>';

    const input = el("v");
    input.focus();
    const go = () => {
      const v = input.value.trim();
      if (!v && s.required) return bad("This one is required.");
      if (v && s.match) {
        let re; try { re = new RegExp(s.match); } catch (e) { re = null; }
        if (re && !re.test(v)) return bad("That does not look right. Expected to match " + s.match);
      }
      if (v) answers[s.name] = v; else delete answers[s.name];
      i++; render();
    };
    const bad = (m) => { const e = el("err"); e.textContent = m; e.classList.add("show"); input.focus(); };
    el("next").onclick = go;
    input.onkeydown = (ev) => { if (ev.key === "Enter") go(); };
    el("back").onclick = () => { i--; render(); };
    if (el("skip")) el("skip").onclick = () => { delete answers[s.name]; i++; render(); };
  }

  function renderReview() {
    el("h").textContent = "Review";
    el("sub").textContent = "These go into .env.local. Nothing is sent anywhere.";
    const rows = STEPS.map((s) => {
      const v = answers[s.name];
      const shown = v === undefined ? "<em>skipped</em>"
        : s.secret ? "&bull;".repeat(Math.min(v.length, 24))
        : esc(v.length > 46 ? v.slice(0, 46) + "..." : v);
      return '<li><b>' + esc(s.name) + '</b><span>' + shown + '</span></li>';
    }).join("");
    el("card").innerHTML = '<h2>' + Object.keys(answers).length + ' value' +
      (Object.keys(answers).length === 1 ? '' : 's') + ' to write</h2>' +
      '<ul class="accts">' + rows + '</ul>' +
      '<div class="row"><button class="ghost" id="back">Back</button><div class="spacer"></div>' +
      '<button class="primary" id="save">Write .env.local</button></div>';
    el("back").onclick = () => { i--; render(); };
    el("save").onclick = async () => {
      el("save").textContent = "Writing...";
      el("save").disabled = true;
      try {
        const r = await fetch("/save", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(answers),
        });
        if (!r.ok) throw new Error(await r.text());
        i++; render();
      } catch (e) {
        el("save").disabled = false;
        el("save").textContent = "Write .env.local";
        alert("Could not write the file: " + e.message);
      }
    };
  }

  function renderDone() {
    el("h").textContent = "Saved";
    el("sub").textContent = "";
    el("card").innerHTML = '<div class="done-ico">\\u2713</div>' +
      '<h2 style="margin-top:10px">.env.local is written</h2>' +
      '<p class="desc">You can close this tab. The dev server is starting in your terminal.</p>';
    bar();
  }

  function render() {
    bar();
    if (i === 0) return renderAccounts();
    if (i <= STEPS.length) return renderVar();
    if (i === STEPS.length + 1) return renderReview();
    return renderDone();
  }
  render();
</script></body></html>`;

/* ------------------------------------------------------------------ the flow */

function openBrowser(url) {
  const cmd =
    process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : process.platform === "darwin" ? ["open", [url]]
    : ["xdg-open", [url]];
  try {
    spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }).unref();
  } catch {
    // Opening a browser is a convenience. The URL is printed either way.
  }
}

function projectName() {
  try {
    return JSON.parse(readFileSync(path.join(CWD, "package.json"), "utf8")).name || "This project";
  } catch {
    return "This project";
  }
}

async function main() {
  if (!existsSync(EXAMPLE)) {
    // Not a failure: a project may genuinely need no environment at all.
    console.log(c.dim("  env: no .env.example, nothing to check."));
    return 0;
  }

  const spec = parseExample(readFileSync(EXAMPLE, "utf8"));
  let current = { ...parseEnvFile(path.join(CWD, ".env")), ...parseEnvFile(LOCAL) };

  // Fill in what can be obtained without asking, before deciding what to ask.
  // Every question removed here is a question a non-technical user cannot get
  // wrong. Skipped under --check, which must report the state rather than
  // change it: a CI run that writes a secret into .env.local is a surprise.
  if (!CHECK_ONLY) {
    const filled = await autofill(spec, current);
    if (filled.size > 0) {
      writeLocal(Object.fromEntries(filled));

      // Re-read rather than merging the filled values in: writeLocal seeds a
      // missing .env.local from .env.example, so the file now also carries the
      // defaults the example declared. Merging only what was filled would
      // report those defaults as still missing and ask for them again.
      current = { ...parseEnvFile(path.join(CWD, ".env")), ...parseEnvFile(LOCAL) };

      const names = [...filled.keys()];
      console.log();
      console.log(
        `  ${c.green("Filled in for you")} ${c.dim(`(${names.length} of ${spec.length})`)}`,
      );
      for (const name of names) {
        const how = spec.find((v) => v.name === name)?.autofill;
        const label = how === "generate" ? "generated" : how === "neon" ? "from Neon" : "from Vercel";
        console.log(`    ${c.green("ok")}  ${name} ${c.dim(label)}`);
      }
    }
  }

  const missing = spec.filter((s) => {
    const value = process.env[s.name] ?? current[s.name];
    return REVISIT_ALL || isUnset(value, s);
  });
  const missingRequired = missing.filter((s) => s.required);

  if (missing.length === 0) {
    console.log(c.dim(`  env: ${spec.length} variables checked, all set.`));
    return 0;
  }

  // Optional variables alone never block the dev server and never open the
  // form. Nagging on every `pnpm dev` about a Stripe key the project does not
  // use yet is worse than the problem this script exists to solve. `--all`
  // is how you go back and fill them in deliberately. The header below says
  // setup is needed, so it must not print when it is not.
  if (missingRequired.length === 0 && !REVISIT_ALL) {
    console.log(
      c.dim(
        `  env: ${spec.length} variables checked, ${missing.length} optional and unset ` +
          `(${missing.map((s) => s.name).join(", ")}).`,
      ),
    );
    console.log(c.dim("  Run `node scripts/setup-env.mjs --all` to fill them in."));
    return 0;
  }

  console.log();
  console.log(`  ${c.b("Environment setup needed")}`);
  for (const s of missingRequired) console.log(`    ${c.red("x")} ${s.name} ${c.dim(s.title)}`);
  for (const s of missing.filter((s) => !s.required)) {
    console.log(`    ${c.dim("-")} ${s.name} ${c.dim("(optional) " + s.title)}`);
  }
  console.log();

  if (NON_INTERACTIVE) {
    console.log(`  Set them in ${c.cyan(".env.local")}, or run ${c.cyan("node scripts/setup-env.mjs")}`);
    console.log(`  on a machine with a browser to be walked through it.`);
    console.log();
    return 1;
  }

  // One account entry per service, so the first step is a single to-do list.
  for (const s of missing) {
    // A non-placeholder example value is a real default (BETTER_AUTH_URL), so
    // offer it rather than making the user retype what the file already knows.
    s.suggest = s.example && !looksLikePlaceholder(s.example) ? s.example : "";
  }

  const accounts = [];
  for (const s of missing) {
    if (!s.account) continue;
    const found = accounts.find((a) => a.url === s.account);
    if (found) found.vars.push(s.name);
    else accounts.push({ name: s.accountName, url: s.account, vars: [s.name] });
  }

  const html = PAGE(missing, accounts, projectName());

  return await new Promise((resolve) => {
    let saved = false;
    const server = createServer((req, res) => {
      if (req.method === "GET" && (req.url === "/" || req.url.startsWith("/?"))) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(html);
      }
      if (req.method === "POST" && req.url === "/save") {
        let body = "";
        req.on("data", (d) => {
          body += d;
          if (body.length > 1e6) req.destroy(); // nothing legitimate is this big
        });
        req.on("end", () => {
          try {
            const answers = JSON.parse(body || "{}");
            const allowed = new Set(spec.map((s) => s.name));
            const clean = {};
            for (const [k, v] of Object.entries(answers)) {
              // Only ever write variables .env.example declared.
              if (allowed.has(k) && typeof v === "string" && v.trim()) clean[k] = v.trim();
            }
            writeLocal(clean);
            saved = true;
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, written: Object.keys(clean).length }));

            const stillMissing = missingRequired.filter((s) => !clean[s.name]);
            setTimeout(() => {
              server.close();
              console.log(`  ${c.green("Saved")} ${Object.keys(clean).length} value(s) to .env.local`);
              if (stillMissing.length) {
                console.log(`  ${c.red("Still unset:")} ${stillMissing.map((s) => s.name).join(", ")}`);
                console.log();
                return resolve(1);
              }
              console.log();
              resolve(0);
            }, 300);
          } catch (err) {
            res.writeHead(500, { "Content-Type": "text/plain" });
            res.end(String(err && err.message ? err.message : err));
          }
        });
        return;
      }
      res.writeHead(404).end();
    });

    // Loopback only: this form holds secrets and must not be reachable off-box.
    server.listen(0, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${server.address().port}`;
      console.log(`  Opening ${c.cyan(url)}`);
      console.log(c.dim("  Leave this running. It closes itself when you save."));
      console.log();
      openBrowser(url);
    });

    process.on("SIGINT", () => {
      server.close();
      if (!saved) {
        console.log();
        console.log(`  ${c.red("Cancelled.")} Nothing was written.`);
        console.log(`  Run ${c.cyan("pnpm dev")} again when you are ready.`);
        console.log();
      }
      resolve(saved ? 0 : 1);
    });
  });
}

/**
 * True when this file is what node was asked to run, rather than something a
 * second script imported. validate-env-example.mjs imports the parser above,
 * and without this guard that import would start a web server.
 *
 * Two comparisons, because getting this wrong in the other direction is worse:
 * if the guard failed to match when it should, `predev` would quietly do
 * nothing and `pnpm dev` would start with the env unset, which is the exact
 * failure this script exists to prevent. The realpath compare catches a
 * symlinked or differently spelled path that the URL compare would miss.
 */
function isEntryPoint() {
  const invoked = process.argv[1];
  if (!invoked) return false;
  try {
    if (import.meta.url === pathToFileURL(invoked).href) return true;
  } catch {
    // fall through to the realpath compare
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(invoked);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`  env setup failed: ${err && err.stack ? err.stack : err}`);
      process.exit(1);
    });
}
