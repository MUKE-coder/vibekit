#!/usr/bin/env node
/**
 * Reads the four planning files and turns them into one machine-readable
 * manifest at `.vibekit/plan.json`.
 *
 * The four files are the contract for a project, but they are prose: an agent
 * that wants to know "which integrations are in play" or "which phase are we
 * on" has to re-read and re-interpret a few thousand words of markdown every
 * time, and two agents reading the same file can reach different answers. The
 * manifest is the parsed answer, written once.
 *
 * This file owns the parser. `validate-plan.mjs` imports it rather than
 * carrying its own, so the thing the validator checks is the thing a consumer
 * will actually read. That is the same arrangement as `setup-env.mjs` and
 * `validate-env-example.mjs`, and for the same reason: two parsers drift, and
 * then the validator passes a file the consumer cannot use.
 *
 * Usage:
 *   node scripts/plan-manifest.mjs              write .vibekit/plan.json
 *   node scripts/plan-manifest.mjs --print      write nothing, print the JSON
 *   node scripts/plan-manifest.mjs --dir path   read the plan from elsewhere
 *
 * The manifest is derived, never authored. Editing it does nothing: the four
 * markdown files remain the source of truth, and this regenerates from them.
 * It is also disposable, so `.vibekit/` belongs in .gitignore.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";

/** The four files, and whether the project is unusable without each. */
export const PLAN_FILES = [
  { name: "project-description.md", required: true },
  { name: "project-phases.md", required: true },
  { name: "design-style-guide.md", required: true },
  { name: "prompt.md", required: false },
];

/**
 * The integration lines `## Integrations` is expected to carry, as written by
 * CLAUDE_PROMPT.md. `off` lists the values that mean "not in this project":
 * matched case-insensitively against the whole value.
 */
/**
 * Whether a value switches an integration off is decided by `decidedOff` below,
 * for every key, so there is one list of off words rather than one per key.
 */
export const INTEGRATION_KEYS = [
  { key: "auth", label: "Auth" },
  { key: "email", label: "Email" },
  { key: "payments", label: "Payments" },
  { key: "fileUploads", label: "File uploads" },
  { key: "aiFeatures", label: "AI features" },
  { key: "darkMode", label: "Dark mode" },
];

/** Sections project-description.md must have for the rest to mean anything. */
export const REQUIRED_DESCRIPTION_SECTIONS = [
  "What This App Does",
  "Features: Complete List",
  "Data Model",
  "Pages / Screens",
  "Integrations",
];

/* ------------------------------------------------------------------ helpers */

const lines = (text) => text.replace(/\r\n/g, "\n").split("\n");

/**
 * Strips inline code spans before looking for placeholders.
 *
 * A route in the template is written `` `/dashboard/[feature]` ``, and
 * `[feature]` there is a Next.js dynamic segment that belongs in the finished
 * file. The same brackets outside backticks are template text nobody replaced.
 * Telling them apart is the difference between a useful check and one that
 * cries wolf on every correct plan, so code spans come out first.
 */
export function withoutCode(line) {
  return line.replace(/`[^`]*`/g, "");
}

/**
 * Bracketed template text still sitting in the file.
 *
 * Skips task checkboxes (`- [ ]`, `- [x]`) and markdown links (`[text](url)`),
 * both of which are brackets that are meant to be there.
 */
export function placeholdersIn(line) {
  const stripped = withoutCode(line)
    .replace(/^\s*[-*]\s*\[[ xX]\]/, "")
    .replace(/\[[^\]]*\]\([^)]*\)/g, "");

  const found = [];
  for (const m of stripped.matchAll(/\[([^\]\n]{2,})\]/g)) {
    found.push(m[1].trim());
  }
  return found;
}

/** Splits markdown into `## ` sections, keeping the line each started on. */
function sections(text) {
  const out = [];
  let current = null;

  lines(text).forEach((line, i) => {
    const m = /^##\s+(.+?)\s*$/.exec(line);
    if (m) {
      current = { title: m[1], line: i + 1, body: [] };
      out.push(current);
      return;
    }
    if (current) current.body.push({ text: line, line: i + 1 });
  });

  return out;
}

const bullets = (body) =>
  body
    .map((l) => ({ ...l, m: /^\s*[-*]\s+(.*)$/.exec(l.text) }))
    .filter((l) => l.m)
    .map((l) => ({ text: l.m[1].trim(), line: l.line }));

const numbered = (body) =>
  body
    .map((l) => ({ ...l, m: /^\s*\d+[.)]\s+(.*)$/.exec(l.text) }))
    .filter((l) => l.m)
    .map((l) => ({ text: l.m[1].trim(), line: l.line }));

/**
 * Every list in the four files, whichever shape it was written in.
 *
 * A human writing a plan has no reason to know that this parser once wanted
 * bullets for the integrations and numbers for the pages. Getting it wrong used
 * to produce an empty section and no complaint, so a plan whose pages were
 * bulleted reported zero pages and the "page never built" check never ran.
 */
const listed = (body) => [...bullets(body), ...numbered(body)].sort((a, b) => a.line - b.line);

/**
 * `- **Name:** rest`, and also `- Name: rest`.
 *
 * The bold is what the template emits, not something the parser may insist on:
 * requiring it meant a plan written with plain bullets declared no integrations
 * at all, and the contradiction checks silently had nothing to compare.
 */
function labelled(entries) {
  const out = [];
  for (const e of entries) {
    const bold = /^\*\*(.+?):?\*\*:?\s*(.*)$/.exec(e.text);
    if (bold) {
      out.push({ name: bold[1].trim(), value: bold[2].trim(), line: e.line });
      continue;
    }
    const plain = /^([^:*`][^:]*?):\s*(.*)$/.exec(e.text);
    if (plain) out.push({ name: plain[1].trim(), value: plain[2].trim(), line: e.line });
  }
  return out;
}

/**
 * Is this value a decision to switch the integration off?
 *
 * The test used to be an exact match against "none", so
 * `Auth: None (single user, PIN lock)` read as a decision to BUILD auth, and
 * the manifest an agent reads said so. A qualifier in brackets, or anything
 * after a comma, is commentary on the decision and not the decision.
 */
export const OFF_VALUES = ["none", "no", "false", "off", "n/a", "na", "nil", "nope", "never", "not needed", "skip"];

export function decidedOff(value) {
  const bare = withoutCode(String(value ?? ""))
    .replace(/\([^)]*\)/g, " ")
    .replace(/[[\]]/g, " ")
    .split(/[,;:]| - |\.\s|\/|$/)[0]
    .trim()
    .toLowerCase();
  return OFF_VALUES.includes(bare);
}

/**
 * The name at the head of a list entry, however it was separated from its
 * description. "Notes: create and edit", "**Notes** - create and edit" and
 * "Notes, create and edit" all name the same feature. Splitting on a colon
 * alone turned the whole sentence into the name, so nothing matched it and
 * every feature was reported as having no task.
 */
function headName(text) {
  return String(text)
    .split(/:| - | \u2013 | \u2014 /)[0]
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .trim();
}

/* ------------------------------------------------- project-description.md */

export function parseDescription(text) {
  const secs = sections(text);
  const byTitle = new Map(secs.map((s) => [s.title.toLowerCase(), s]));
  const find = (title) => byTitle.get(title.toLowerCase()) ?? null;

  const appName = (/^#\s+(.+?)(?::\s*Project Description)?\s*$/m.exec(text)?.[1] ?? "")
    .trim();

  const integrationsSection = find("Integrations");
  const integrations = {};
  if (integrationsSection) {
    const entries = labelled(listed(integrationsSection.body));
    for (const spec of INTEGRATION_KEYS) {
      const hit = entries.find(
        (l) => l.name.toLowerCase() === spec.label.toLowerCase(),
      );
      const value = hit?.value ?? "";
      const bare = withoutCode(value).replace(/[[\]]/g, "").trim().toLowerCase();
      integrations[spec.key] = {
        label: spec.label,
        value,
        line: hit?.line ?? null,
        declared: Boolean(hit),
        // "[Resend / None]" unreplaced is not a decision, so it is not "on".
        enabled: Boolean(hit) && bare.length > 0 && !decidedOff(value),
        unresolved: Boolean(hit) && placeholdersIn(value).length > 0,
      };
    }
  }

  const dataModel = find("Data Model");
  const entities = dataModel
    ? labelled(listed(dataModel.body))
        .filter((e) => e.name.toLowerCase() !== "relationships")
        .map((e) => ({ name: e.name, fields: e.value, line: e.line }))
    : [];

  const pagesSection = find("Pages / Screens");
  const pages = pagesSection
    ? listed(pagesSection.body).map((p) => {
        const route = /`([^`]+)`/.exec(p.text)?.[1] ?? headName(p.text);
        return { route, text: p.text, line: p.line };
      })
    : [];

  const featuresSection = find("Features: Complete List");
  const features = featuresSection
    ? listed(featuresSection.body).map((f) => ({
        name: headName(f.text),
        text: f.text,
        line: f.line,
      }))
    : [];

  const jbSection = find("JB Components to Install");
  const jbComponents = jbSection
    ? listed(jbSection.body).map((b) => {
        const name = headName(b.text);
        const command = /`([^`]+)`/.exec(b.text)?.[1] ?? null;
        return { name, command, text: b.text, line: b.line };
      })
    : [];

  const rolesSection = find("User Roles & Permissions");
  const roles = rolesSection
    ? labelled(listed(rolesSection.body)).map((r) => ({
        name: r.name,
        can: r.value,
        line: r.line,
      }))
    : [];

  return {
    appName,
    sections: secs.map((s) => ({ title: s.title, line: s.line })),
    integrations,
    entities,
    pages,
    features,
    jbComponents,
    roles,
  };
}

/* ------------------------------------------------------ project-phases.md */

export function parsePhases(text) {
  const all = lines(text);
  const phases = [];
  let current = null;
  let subheading = null;

  all.forEach((raw, i) => {
    const phase = /^##\s+Phase\s+(\d+)\s*:?\s*(.*)$/i.exec(raw);
    if (phase) {
      current = {
        number: Number(phase[1]),
        title: phase[2].trim(),
        line: i + 1,
        tasks: [],
        dependencies: [],
      };
      phases.push(current);
      subheading = null;
      return;
    }

    const sub = /^###\s+(.+?)\s*$/.exec(raw);
    if (sub) {
      subheading = sub[1].trim().toLowerCase();
      return;
    }

    if (!current) return;

    const task = /^\s*[-*]\s*\[([ xX])\]\s*(.*)$/.exec(raw);
    if (task) {
      current.tasks.push({
        done: task[1].toLowerCase() === "x",
        text: task[2].trim(),
        line: i + 1,
      });
      return;
    }

    if (subheading === "dependencies") {
      const dep = /^\s*[-*]\s+(.*)$/.exec(raw);
      if (dep) current.dependencies.push({ text: dep[1].trim(), line: i + 1 });
    }
  });

  const tasks = phases.flatMap((p) => p.tasks);
  const done = tasks.filter((t) => t.done).length;

  // The phase in progress is the first with any task still open. A project
  // with every box ticked has no current phase rather than a last one, which
  // is what "finished" looks like to a consumer.
  const currentPhase = phases.find((p) => p.tasks.some((t) => !t.done)) ?? null;

  return {
    phases: phases.map((p) => ({
      number: p.number,
      title: p.title,
      line: p.line,
      taskCount: p.tasks.length,
      doneCount: p.tasks.filter((t) => t.done).length,
      tasks: p.tasks,
      dependencies: p.dependencies,
    })),
    currentPhase: currentPhase
      ? { number: currentPhase.number, title: currentPhase.title }
      : null,
    taskCount: tasks.length,
    doneCount: done,
  };
}

/* ------------------------------------------------------------------- plan */

/**
 * Reads whichever of the four files exist. A missing file is recorded rather
 * than thrown on, because reporting "project-phases.md is absent" is more
 * useful than a stack trace, and the validator needs to say exactly that.
 */
export function readPlan(dir = process.cwd()) {
  const files = {};

  for (const spec of PLAN_FILES) {
    const full = path.join(dir, spec.name);
    files[spec.name] = existsSync(full)
      ? { present: true, path: full, text: readFileSync(full, "utf8") }
      : { present: false, path: full, text: null };
  }

  const description = files["project-description.md"].present
    ? parseDescription(files["project-description.md"].text)
    : null;

  const phases = files["project-phases.md"].present
    ? parsePhases(files["project-phases.md"].text)
    : null;

  return { dir, files, description, phases };
}

/** Every bracketed placeholder still in the plan, with where it is. */
export function unresolvedPlaceholders(plan) {
  const out = [];

  for (const spec of PLAN_FILES) {
    const file = plan.files[spec.name];
    if (!file?.present) continue;

    lines(file.text).forEach((line, i) => {
      for (const text of placeholdersIn(line)) {
        out.push({ file: spec.name, line: i + 1, text });
      }
    });
  }

  return out;
}

/** The manifest an agent reads instead of re-interpreting the markdown. */
export function buildManifest(plan) {
  const d = plan.description;
  const p = plan.phases;

  return {
    // Bumped when a consumer would break on the new shape, so an agent can
    // refuse a manifest it does not understand rather than guess.
    manifestVersion: 1,
    generatedAt: new Date().toISOString(),
    generatedBy: "scripts/plan-manifest.mjs",
    appName: d?.appName ?? null,
    files: Object.fromEntries(
      PLAN_FILES.map((s) => [s.name, plan.files[s.name].present]),
    ),
    integrations: d
      ? Object.fromEntries(
          Object.entries(d.integrations).map(([k, v]) => [
            k,
            { value: v.value, enabled: v.enabled, declared: v.declared },
          ]),
        )
      : {},
    entities: d ? d.entities.map((e) => e.name) : [],
    pages: d ? d.pages.map((x) => x.route) : [],
    features: d ? d.features.map((f) => f.name) : [],
    jbComponents: d
      ? d.jbComponents.map((c) => ({ name: c.name, command: c.command }))
      : [],
    roles: d ? d.roles.map((r) => r.name) : [],
    phases: p
      ? p.phases.map((x) => ({
          number: x.number,
          title: x.title,
          taskCount: x.taskCount,
          doneCount: x.doneCount,
        }))
      : [],
    progress: p
      ? { current: p.currentPhase, taskCount: p.taskCount, doneCount: p.doneCount }
      : null,
    unresolvedPlaceholders: unresolvedPlaceholders(plan).length,
  };
}

/* -------------------------------------------------------------------- main */

/**
 * True only when this file is what node was asked to run.
 *
 * Without it, `validate-plan.mjs` importing the parser would also write a
 * manifest as a side effect, which is the same trap `setup-env.mjs` guards
 * against by starting a web server.
 */
function invokedDirectly() {
  const invoked = process.argv[1];
  if (!invoked) return false;
  if (import.meta.url === pathToFileURL(invoked).href) return true;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(invoked);
  } catch {
    return false;
  }
}

export function main(argv = process.argv.slice(2)) {
  const dirFlag = argv.indexOf("--dir");
  const dir =
    dirFlag !== -1 && argv[dirFlag + 1]
      ? path.resolve(process.cwd(), argv[dirFlag + 1])
      : process.cwd();

  const plan = readPlan(dir);
  const manifest = buildManifest(plan);
  const json = `${JSON.stringify(manifest, null, 2)}\n`;

  if (argv.includes("--print")) {
    process.stdout.write(json);
    return 0;
  }

  const out = path.join(dir, ".vibekit", "plan.json");
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, json, "utf8");

  const missing = PLAN_FILES.filter((s) => !plan.files[s.name].present);
  const rel = path.relative(process.cwd(), out).split(path.sep).join("/") || out;
  console.log(
    `ok ${rel}: ${manifest.entities.length} entities, ${manifest.phases.length} phases` +
      (missing.length > 0 ? ` (${missing.length} planning file(s) absent)` : ""),
  );
  return 0;
}

if (invokedDirectly()) {
  process.exit(main());
}
