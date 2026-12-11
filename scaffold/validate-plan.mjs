#!/usr/bin/env node
/**
 * Checks the four planning files agree with each other.
 *
 * They are the contract for the project, and nothing until now noticed when
 * they contradicted themselves. An integration can be decided in
 * project-description.md and absent from project-phases.md, so it never gets
 * built. It can be set to None and still have tasks, so it gets built anyway.
 * A `[Feature name]` placeholder can survive the interview, in which case the
 * agent is about to make an architectural decision from a template.
 *
 * All of that is cheap to find here and expensive to find later: the whole
 * point is to catch it BEFORE an agent starts writing code against it, because
 * by then the inconsistency is in the codebase rather than in a markdown file.
 *
 * It shares the parser with plan-manifest.mjs rather than carrying its own, so
 * what this validates is what a consumer actually reads.
 *
 * Usage:
 *   node scripts/validate-plan.mjs             errors fail, warnings print
 *   node scripts/validate-plan.mjs --strict    warnings fail too
 *   node scripts/validate-plan.mjs --dir path  check a plan elsewhere
 *   node scripts/validate-plan.mjs --template  print the shape it expects
 *
 * Exit code 0 when it passes, 1 when it does not.
 */

import path from "node:path";
import {
  INTEGRATION_KEYS,
  PLAN_FILES,
  REQUIRED_DESCRIPTION_SECTIONS,
  readPlan,
  unresolvedPlaceholders,
} from "./plan-manifest.mjs";

const argv = process.argv.slice(2);
const STRICT = argv.includes("--strict");

/**
 * The shape this script reads, printed on request and pointed at from any
 * error about a missing or empty section.
 *
 * It exists because the contract used to live nowhere a user could see: the
 * five headings below were spelled out only in the parser's source, so a plan
 * written with reasonable headings of its own failed with no way to find out
 * what the right ones were.
 */
const TEMPLATE = `# <App name>

## What This App Does

One paragraph. What it is, who uses it.

## Features: Complete List

- **Notes**: create, edit and delete a note
- **Tags**: attach many tags to a note

## Data Model

- **Note**: id, title, body, createdAt
- **Tag**: id, name

## Pages / Screens

- \`/\` : the note list
- \`/notes/[id]\` : one note

## Integrations

- **Auth**: None
- **Email**: None
- **Payments**: None
- **File uploads**: None
- **AI features**: None
- **Dark mode**: No

Lists may be bulleted or numbered, and a label may be bold or plain: "- Auth:
None" reads the same as "- **Auth**: None". The five headings above are matched
by name, so those have to be spelled as shown. Every integration needs a
decision: "None" is a decision, a missing line is not.
`;

if (argv.includes("--template")) {
  process.stdout.write(TEMPLATE);
  process.exit(0);
}
const dirFlag = argv.indexOf("--dir");
const DIR =
  dirFlag !== -1 && argv[dirFlag + 1]
    ? path.resolve(process.cwd(), argv[dirFlag + 1])
    : process.cwd();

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
const at = (file, line) => c.dim(`${file}${line ? `:${line}` : ""}`);
const fail = (msg, file, line) => errors.push(`${msg}\n      ${at(file, line)}`);
const warn = (msg, file, line) => warnings.push(`${msg}\n      ${at(file, line)}`);

const plan = readPlan(DIR);

/* ------------------------------------------------------------- the files */

for (const spec of PLAN_FILES) {
  if (plan.files[spec.name].present) continue;
  if (spec.required) {
    fail(`${spec.name} is missing. The plan is not complete without it.`, spec.name);
  } else {
    warn(`${spec.name} is missing.`, spec.name);
  }
}

// Without project-description.md there is nothing to cross-check against, so
// stop here rather than reporting every downstream check as a failure too.
if (!plan.description) {
  report();
}

const d = plan.description;
const p = plan.phases;
const DESC = "project-description.md";
const PHASES = "project-phases.md";

/** Everything written in project-phases.md, lowercased, for substring checks. */
const phaseText = (plan.files[PHASES].text ?? "").toLowerCase();
const taskTexts = p ? p.phases.flatMap((x) => x.tasks.map((t) => t.text)) : [];
const taskBlob = taskTexts.join("\n").toLowerCase();

/* ---------------------------------------------------------- the sections */

const titles = new Set(d.sections.map((s) => s.title.toLowerCase()));
for (const required of REQUIRED_DESCRIPTION_SECTIONS) {
  if (!titles.has(required.toLowerCase())) {
    fail(
      `${DESC} has no "## ${required}" section. ` +
        `Run \`node scripts/validate-plan.mjs --template\` to see the expected shape.`,
      DESC,
    );
  }
}

/**
 * A section that is present but parsed to nothing.
 *
 * This is the case that used to pass silently: the heading was right, the
 * list shape was not what the parser read, so the section yielded zero items
 * and every check downstream of it had nothing to compare. A plan that
 * contradicted itself in three places reported "ok".
 */
const parsedCounts = [
  ["Features: Complete List", d.features.length],
  ["Data Model", d.entities.length],
  ["Pages / Screens", d.pages.length],
];

for (const [section, count] of parsedCounts) {
  if (titles.has(section.toLowerCase()) && count === 0) {
    fail(
      `${DESC} has a "## ${section}" section but nothing in it could be read as a list. ` +
        `Nothing downstream can be checked against an empty section. ` +
        `Run \`node scripts/validate-plan.mjs --template\` to see the expected shape.`,
      DESC,
    );
  }
}

/* ------------------------------------------------------- the placeholders */

for (const ph of unresolvedPlaceholders(plan)) {
  fail(
    `unreplaced template text "[${ph.text}]". The interview was supposed to ` +
      `replace this, and an agent will otherwise build from it.`,
    ph.file,
    ph.line,
  );
}

/* ------------------------------------------------------- the integrations */

/**
 * Search terms for an integration, taken from the value the plan actually
 * chose rather than from a fixed list.
 *
 * "Payments: Stripe" searches for stripe; "Payments: DGateway" searches for
 * dgateway. A hardcoded keyword table would go stale the first time somebody
 * picks a provider nobody thought of, and the value names the provider
 * already.
 */
const STOPWORDS = new Set([
  "none", "no", "yes", "only", "and", "or", "the", "a", "an", "with", "for",
  "plus", "if", "else", "skip", "entirely", "oauth", "auth", "email", "features",
  "uploads", "mode", "dark", "sdk",
]);

/**
 * What to look for when an integration is switched OFF.
 *
 * The enabled direction reads the provider out of the value, which is why
 * there is no table for it. Off is different: the value is literally "None",
 * so it names nothing, and the only way to notice leftover tasks is to know
 * what that integration's tasks tend to say. Hence a table here and not there.
 *
 * The label alone will not do. "Email" is in STOPWORDS, so deriving needles
 * from the label found nothing and the check silently passed a plan that said
 * "Email: None" and then scheduled a Resend reminder.
 */
const OFF_NEEDLES = {
  email: ["resend", "transactional email", "send an email", "send email", "email the"],
  payments: ["stripe", "dgateway", "mobile money", "checkout session", "subscription", "paywall"],
  fileUploads: ["uploadthing", "cloudinary", "vercel blob", "cloudflare r2", "presigned", "file upload", "image upload"],
  aiFeatures: ["vercel ai sdk", "openai", "anthropic", "pgvector", "embedding", "rag "],
  auth: ["better auth", "sign-in", "sign in page", "oauth"],
  darkMode: ["next-themes", "themeprovider", "dark mode", "theme toggle"],
};

function termsFor(spec, value) {
  const words = value
    .toLowerCase()
    .replace(/[[\]().,/]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  return [...new Set(words)];
}

for (const spec of INTEGRATION_KEYS) {
  const entry = d.integrations[spec.key];

  if (!entry || !entry.declared) {
    warn(
      `${DESC} does not decide "${spec.label}" under ## Integrations. ` +
        `An undecided integration is one nobody builds and nobody rules out.`,
      DESC,
    );
    continue;
  }

  if (entry.unresolved) {
    // Already reported as a placeholder above; saying it twice is noise.
    continue;
  }

  const terms = termsFor(spec, entry.value);

  if (entry.enabled) {
    // Dark mode is a styling decision rather than a phase task, so its
    // absence from the plan is not evidence of anything.
    if (spec.key === "darkMode") continue;

    const mentioned = terms.length === 0 || terms.some((t) => taskBlob.includes(t));
    if (!mentioned && p) {
      warn(
        `"${spec.label}: ${entry.value}" is in ${DESC} but no task in ` +
          `${PHASES} mentions it, so it is planned and not scheduled.`,
        DESC,
        entry.line,
      );
    }
    continue;
  }

  // Switched off. Tasks that still reference it will get built anyway.
  const needles = OFF_NEEDLES[spec.key] ?? [];
  // One finding per integration, listing what it found. Four separate errors
  // for one contradiction is four times the noise and no extra information.
  const leftovers = needles.filter((t) => phaseText.includes(t));

  if (leftovers.length === 0) continue;

  const found = leftovers.map((t) => `"${t.trim()}"`).join(", ");

  if (spec.key === "darkMode") {
    // Rule 12 is explicit: dark mode No means no ThemeProvider and no
    // next-themes at all, so this is a contradiction rather than a leftover.
    fail(
      `"Dark mode: ${entry.value}" in ${DESC}, but ${PHASES} mentions ${found}. ` +
        `Rule 12 says skip ThemeProvider and next-themes entirely.`,
      PHASES,
    );
    continue;
  }

  fail(
    `"${spec.label}: ${entry.value}" is switched off in ${DESC}, but ${PHASES} ` +
      `mentions ${found}. One of the two files is wrong, and whichever it is, ` +
      `the agent will build from the task.`,
    DESC,
    entry.line,
  );
}

/* --------------------------------------------------------- the data model */

if (d.entities.length === 0 && !titles.has("data model")) {
  warn(`${DESC} declares no entities under ## Data Model`, DESC);
}

for (const entity of d.entities) {
  // Matched against the whole file rather than only task lines, because an
  // entity legitimately appears in a phase heading or a dependency note.
  if (!phaseText.includes(entity.name.toLowerCase())) {
    warn(
      `entity "${entity.name}" is in the data model but never mentioned in ` +
        `${PHASES}, so no task creates its Prisma model.`,
      DESC,
      entity.line,
    );
  }
}

/* -------------------------------------------------------------- the pages */

for (const page of d.pages) {
  if (!page.route) continue;
  // A dynamic segment is written differently in prose than in a route, so
  // compare on the static prefix: `/dashboard/[id]` matches a task about
  // `/dashboard`.
  const needle = page.route.split("[")[0].replace(/\/+$/, "").toLowerCase();
  if (needle.length <= 1) continue; // "/" appears in every path
  if (!phaseText.includes(needle)) {
    warn(`page \`${page.route}\` is not mentioned anywhere in ${PHASES}`, DESC, page.line);
  }
}

/* ----------------------------------------------------------- the features */

for (const feature of d.features) {
  const name = feature.name.toLowerCase();
  if (name.length < 4) continue;
  // Features are prose, so an exact match is too strict. The longest word in
  // the feature name is the signal: "Invoice reminders" looks for "invoice".
  const longest = name
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOPWORDS.has(w))
    .sort((a, b) => b.length - a.length)[0];
  if (!longest) continue;
  // "Reminders" in the feature list is "reminder" in the task that builds it,
  // so a trailing s is dropped before comparing. Without this the check
  // reports a feature that is in fact scheduled.
  const stem = longest.replace(/(?:ies|es|s)$/, "");
  if (!phaseText.includes(longest) && !phaseText.includes(stem)) {
    warn(
      `feature "${feature.name}" has no apparent task in ${PHASES}`,
      DESC,
      feature.line,
    );
  }
}

/* ------------------------------------------------------- the JB components */

for (const comp of d.jbComponents) {
  if (!comp.command) {
    fail(
      `JB component "${comp.name}" is listed with no install command. ` +
        `The agent cannot install what it has no command for.`,
      DESC,
      comp.line,
    );
  }
}

/* -------------------------------------------------------------- the phases */

if (p) {
  if (p.phases.length === 0) {
    fail(`${PHASES} has no "## Phase N:" headings`, PHASES);
  }
  for (const phase of p.phases) {
    if (phase.taskCount === 0) {
      warn(`Phase ${phase.number} ("${phase.title}") has no tasks`, PHASES, phase.line);
    }
  }
  const numbers = p.phases.map((x) => x.number);
  const duplicated = numbers.filter((n, i) => numbers.indexOf(n) !== i);
  for (const n of new Set(duplicated)) {
    fail(`${PHASES} has two "Phase ${n}" headings`, PHASES);
  }
}

/* -------------------------------------------------------------- the report */

report();

function report() {
  const rel = path.relative(process.cwd(), DIR).split(path.sep).join("/") || ".";

  if (warnings.length > 0) {
    console.error(`\n${c.yellow("!")} ${warnings.length} warning(s) in the plan:\n`);
    for (const w of warnings) console.error(`  ${c.yellow("-")} ${w}`);
  }

  if (errors.length > 0) {
    console.error(`\n${c.red("x")} the plan does not hold together: ${errors.length} error(s):\n`);
    for (const e of errors) console.error(`  ${c.red("-")} ${e}`);
    console.error(`\n  Fix these before building: an agent reads these files as the`);
    console.error(`  contract, and a contradiction here becomes a contradiction in`);
    console.error(`  the codebase.\n`);
    process.exit(1);
  }

  if (STRICT && warnings.length > 0) {
    console.error(`\n  --strict: warnings are errors.\n`);
    process.exit(1);
  }

  const counts = plan.description
    ? `${plan.description.entities.length} entities, ${plan.description.pages.length} pages, ` +
      `${plan.phases ? plan.phases.phases.length : 0} phases`
    : "nothing to check";

  console.log(
    `${c.green("ok")} ${rel}: ${counts}` +
      (warnings.length > 0 ? c.dim(` (${warnings.length} warning(s))`) : ""),
  );
  process.exit(0);
}
