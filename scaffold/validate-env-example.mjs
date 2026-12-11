#!/usr/bin/env node
/**
 * Checks that .env.example is annotated well enough to be useful.
 *
 * The annotations are load-bearing: scripts/setup-env.mjs turns each comment
 * block into one step of the setup form. A variable with no comments above it
 * gets a step with no instructions, which is exactly the dead end the form was
 * built to remove. Nothing else notices that, so this does.
 *
 * It shares the parser with setup-env.mjs rather than carrying its own, so the
 * thing it validates is the thing the form will actually read.
 *
 * Usage:
 *   node scripts/validate-env-example.mjs            errors fail, warnings print
 *   node scripts/validate-env-example.mjs --strict   warnings fail too
 *   node scripts/validate-env-example.mjs --file p   validate another file
 *   node scripts/validate-env-example.mjs --no-scan  skip the process.env sweep
 *
 * It also checks the `# deploy:` annotation that scripts/deploy.mjs reads, since
 * a wrong one there is only discovered in production.
 *
 * Exit code 0 when it passes, 1 when it does not.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import {
  parseExample,
  parseEnvFile,
  looksLikePlaceholder,
  DEPLOY_MODES,
  AUTOFILL_MODES,
} from "./setup-env.mjs";

const CWD = process.cwd();
const argv = process.argv.slice(2);
const ARGS = new Set(argv);
const STRICT = ARGS.has("--strict");
const NO_SCAN = ARGS.has("--no-scan");

const fileFlag = argv.indexOf("--file");
const EXAMPLE =
  fileFlag !== -1 && argv[fileFlag + 1]
    ? path.resolve(CWD, argv[fileFlag + 1])
    : path.join(CWD, ".env.example");

const c = process.env.NO_COLOR
  ? { b: (s) => s, dim: (s) => s, red: (s) => s, green: (s) => s, yellow: (s) => s }
  : {
      b: (s) => `\x1b[1m${s}\x1b[0m`,
      dim: (s) => `\x1b[2m${s}\x1b[0m`,
      red: (s) => `\x1b[31m${s}\x1b[0m`,
      green: (s) => `\x1b[32m${s}\x1b[0m`,
      yellow: (s) => `\x1b[33m${s}\x1b[0m`,
    };

const errors = [];
const warnings = [];
const rel = (p) => path.relative(CWD, p).split(path.sep).join("/") || p;
const at = (spec) => c.dim(`${rel(EXAMPLE)}:${spec.line}`);
const fail = (spec, msg) => errors.push(`${spec.name} ${msg}\n      ${at(spec)}`);
const warn = (spec, msg) => warnings.push(`${spec.name} ${msg}\n      ${at(spec)}`);

/**
 * True when the steps describe generating the value locally, which means the
 * project can mint it rather than fetch it. A Stripe key is issued by Stripe,
 * so the name is not the signal: the instructions are.
 */
function selfIssuedSecret(spec) {
  return /openssl\s+rand|randombytes|uuidgen|generate\s+(one|it|a\s+\w+)\s+yourself|rand\s+-base64/i.test(
    spec.steps.join(" "),
  );
}

/* -------------------------------------------------------------- the variables */

if (!existsSync(EXAMPLE)) {
  console.error(`\n${c.red("x")} ${rel(EXAMPLE)} does not exist.`);
  console.error(`  Every project needs one: it is the only list of what this app`);
  console.error(`  requires, and the setup form is generated from it.\n`);
  process.exit(1);
}

const specs = parseExample(readFileSync(EXAMPLE, "utf8"));

if (specs.length === 0) {
  console.error(`\n${c.red("x")} ${rel(EXAMPLE)} declares no variables.\n`);
  process.exit(1);
}

const seen = new Map();

for (const spec of specs) {
  // A duplicate is a silent trap: dotenv takes the last one, the form shows
  // the first, so the user fills in a field that has no effect.
  if (seen.has(spec.name)) {
    fail(spec, `is declared twice (first at line ${seen.get(spec.name)})`);
  } else {
    seen.set(spec.name, spec.line);
  }

  // No comment block at all. This is the whole reason the check exists.
  if (!spec.title) {
    fail(spec, "has no description: add a comment line above it saying what it is");
  } else if (!spec.title.includes(":")) {
    // setup-env.mjs reads the text before the colon as the service name for
    // step 1, the list of accounts to create. Without one it guesses.
    warn(
      spec,
      `has no "Service: what it is" colon in its description, so the accounts ` +
        `step will label it "${spec.accountName}"`,
    );
  }

  // Without steps the form step is a text box and a shrug.
  const steps = spec.steps.filter((s) => s.trim() !== "");
  if (steps.length === 0) {
    fail(spec, "has no `steps:` saying how to obtain it");
  } else {
    const prose = steps.join(" ").trim();
    if (prose.length < 25) {
      warn(spec, `has a one-word \`steps:\` ("${prose}"): say where to click`);
    }
  }

  // A variable that already carries a working default is a choice, not a
  // credential: nobody signs up for STORAGE_PROVIDER=uploadthing. Only ask for
  // an `account:` where the user has to go and obtain the value.
  //
  // An `autofill:` mode says the same thing from the other direction: the value
  // is minted, by this script or by the user running a command, so there is no
  // signup page to send anybody to.
  const hasUsableDefault = !!spec.example && !looksLikePlaceholder(spec.example);
  if (
    !spec.account &&
    !hasUsableDefault &&
    !spec.autofill &&
    !/^(NEXT_PUBLIC_)?(APP|SITE|BETTER_AUTH)_URL$/.test(spec.name)
  ) {
    warn(spec, "has no `account:` URL, so step 1 cannot tell the user where to sign up");
  }

  if (spec.secret && spec.name.startsWith("NEXT_PUBLIC_")) {
    // NEXT_PUBLIC_ is inlined into the client bundle. If it is really a secret,
    // the name is wrong; if the name is right, the marker is.
    fail(
      spec,
      "is marked `secret` but NEXT_PUBLIC_ ships to the browser: " +
        "drop the prefix or drop the marker",
    );
  }

  // A `secret` whose committed value is not a placeholder is a leaked key.
  if (spec.secret && spec.example && !looksLikePlaceholder(spec.example)) {
    fail(
      spec,
      "is marked `secret` but its value in this file looks real, not a placeholder: " +
        "rotate it and commit a placeholder",
    );
  }

  // An unknown `deploy:` mode fails silently at the worst moment: deploy.mjs
  // would fall through to pushing the local value, which for a URL means every
  // production redirect points at the developer's laptop.
  if (!Object.hasOwn(DEPLOY_MODES, spec.deploy)) {
    fail(
      spec,
      `has an unknown \`deploy: ${spec.deploy}\`. Use one of: ` +
        Object.keys(DEPLOY_MODES).join(", "),
    );
  }

  // An unknown autofill mode means the value is silently never filled, and the
  // user is asked for something the project could have obtained for them.
  if (spec.autofill && !Object.hasOwn(AUTOFILL_MODES, spec.autofill)) {
    fail(
      spec,
      `has an unknown \`autofill: ${spec.autofill}\`. Use one of: ` +
        Object.keys(AUTOFILL_MODES).join(", "),
    );
  }

  // A secret the project mints itself never needs to be asked for at all.
  if (spec.secret && !spec.autofill && selfIssuedSecret(spec)) {
    warn(
      spec,
      "is generated locally, so `# autofill: generate` would fill it in without " +
        "asking. Every question removed is one the user cannot get wrong",
    );
  }

  // A localhost value that is pushed unchanged is a broken production app.
  if (spec.deploy === "same" && /localhost|127\.0\.0\.1/i.test(spec.example)) {
    warn(
      spec,
      "has a localhost value and no `deploy:` line, so it would be pushed to " +
        "production as localhost. Add `# deploy: url`",
    );
  }

  // Reusing one secret in dev and production means a leaked dev secret is a
  // production compromise. Only self-issued secrets can be regenerated though:
  // a Stripe key is issued by Stripe, so `deploy: generate` would replace a
  // working key with noise. The steps say which kind it is, so read those
  // rather than guessing from the name.
  if (spec.secret && spec.deploy === "same" && selfIssuedSecret(spec)) {
    warn(
      spec,
      "is a secret you generate yourself, pushed unchanged to production. " +
        "Add `# deploy: generate` so production gets its own",
    );
  }

  if (spec.match !== null) {
    let re = null;
    try {
      re = new RegExp(spec.match);
    } catch (err) {
      fail(spec, `has an invalid \`match:\` regex (${err.message})`);
    }
    // A placeholder is expected to fail its own pattern. A real-looking value
    // that fails it means the pattern is wrong, and every answer will bounce.
    if (re && spec.example && !looksLikePlaceholder(spec.example) && !re.test(spec.example)) {
      fail(spec, `has a \`match:\` its own example value "${spec.example}" fails`);
    }
  }
}

/* ------------------------------------------------------------------- the drift */

// Keys the developer already has locally but never wrote down. The next person
// to clone the repo gets a green setup form and a broken app.
const LOCAL = path.join(path.dirname(EXAMPLE), ".env.local");
if (existsSync(LOCAL)) {
  const declared = new Set(specs.map((s) => s.name));
  for (const key of Object.keys(parseEnvFile(LOCAL))) {
    if (!declared.has(key) && !isPlatformVar(key)) {
      warnings.push(`${key} is set in .env.local but absent from ${rel(EXAMPLE)}`);
    }
  }
}

/**
 * Variables the platform or the toolchain provides. Nobody signs up for these,
 * so they do not belong in .env.example and must not be reported as missing.
 */
function isPlatformVar(name) {
  return (
    /^(NODE_ENV|PORT|CI|TZ|HOME|PATH|PWD|USER|TMPDIR|LANG|SHELL)$/.test(name) ||
    /^(VERCEL|npm_|NEXT_RUNTIME|NEXT_PHASE|NEXT_DEPLOYMENT|TURBO|AWS_|GITHUB_|RAILWAY_|RENDER_|FLY_|NETLIFY)/.test(
      name,
    ) ||
    /^(ANALYZE|DEBUG|NO_COLOR|FORCE_COLOR|SKIP_ENV_VALIDATION)$/.test(name)
  );
}

// Variables the code reads but the file never declares. The failure mode is the
// one this whole feature exists to kill: setup says everything is fine and the
// app throws on the first request that touches the undeclared one.
const SOURCE_DIRS = ["src", "app", "pages", "lib", "components", "server", "scripts", "prisma"];
const SOURCE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
// These two are this feature's own tooling, not app code. They read CI and
// VERCEL legitimately, and this file quotes the scan pattern in a comment,
// which would otherwise report itself.
const SKIP_FILES = new Set(["setup-env.mjs", "validate-env-example.mjs"]);
const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".turbo",
  ".vercel",
  "dist",
  "build",
  "out",
  "coverage",
]);

if (!NO_SCAN) {
  const declared = new Set(specs.map((s) => s.name));
  const root = path.dirname(EXAMPLE);
  const found = new Map(); // name -> first file that reads it

  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") && e.name !== ".") continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(full);
      } else if (SOURCE_EXT.has(path.extname(e.name)) && !SKIP_FILES.has(e.name)) {
        let text;
        try {
          if (statSync(full).size > 2_000_000) continue;
          text = readFileSync(full, "utf8");
        } catch {
          continue;
        }
        // Comments first. A docblock often shows the wrong way to do something
        // as a counter-example, and `pin-gate` documents exactly that with
        // `process.env.PIN`: scanning the comment reported PIN as a variable
        // the project needs, which is the opposite of what the file says.
        const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

        // Both spellings that appear in real code: the dotted one and the
        // bracketed one with a string key.
        const re = /process\.env(?:\.([A-Z0-9_]+)|\[\s*["'`]([A-Z0-9_]+)["'`]\s*\])/g;
        let m;
        while ((m = re.exec(code)) !== null) {
          const name = m[1] || m[2];
          if (!found.has(name)) found.set(name, rel(full));
        }
      }
    }
  };

  for (const d of SOURCE_DIRS) {
    const full = path.join(root, d);
    if (existsSync(full)) walk(full);
  }

  for (const [name, where] of found) {
    if (!declared.has(name) && !isPlatformVar(name)) {
      warnings.push(`${name} is read by the code but absent from ${rel(EXAMPLE)}\n      ${c.dim(where)}`);
    }
  }
}

/* ------------------------------------------------------------------- the report */

if (warnings.length > 0) {
  console.error(`\n${c.yellow("!")} ${warnings.length} warning(s) in ${rel(EXAMPLE)}:\n`);
  for (const w of warnings) console.error(`  ${c.yellow("-")} ${w}`);
}

if (errors.length > 0) {
  console.error(`\n${c.red("x")} ${rel(EXAMPLE)} is not properly annotated: ${errors.length} error(s):\n`);
  for (const e of errors) console.error(`  ${c.red("-")} ${e}`);
  console.error(`\n  The setup form is generated from these comments, so a variable`);
  console.error(`  without them hands the user a blank box. The convention is in`);
  console.error(`  references/env.example.annotated.\n`);
  process.exit(1);
}

if (STRICT && warnings.length > 0) {
  console.error(`\n  --strict: warnings are errors.\n`);
  process.exit(1);
}

const plural = specs.length === 1 ? "variable" : "variables";
console.log(
  `${c.green("ok")} ${rel(EXAMPLE)}: ${specs.length} ${plural} annotated` +
    (warnings.length > 0 ? c.dim(` (${warnings.length} warning(s))`) : ""),
);
