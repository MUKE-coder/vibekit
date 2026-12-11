import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Bundled copies of the framework files, produced by scripts/bundle.mjs at pack time. */
export const TEMPLATES_DIR = path.resolve(__dirname, "..", "templates");

/**
 * The framework files that step 5 of the quickstart used to ask people to
 * download by hand from GitHub.
 */
export const FRAMEWORK_FILES = [
  { name: "master_prompt.md", purpose: "The coding constitution: rules the agent must follow" },
  { name: "jb-components.md", purpose: "Component registry reference" },
  { name: "pre-deploy-review.md", purpose: "Security + performance audit prompt (before deploy)" },
  { name: "pre-design-review.md", purpose: "UI/UX design audit prompt (against your style guide)" },
];

/**
 * The on-demand references. master_prompt.md names these in its conditional
 * references section, so they are loaded when the work calls for them rather
 * than on every turn. Installed as a folder to keep the project root readable.
 */
export const REFERENCE_FILES = [
  { name: "references/README.md", purpose: "Index: which reference to read when" },
  { name: "references/token-efficiency.md", purpose: "How not to burn tokens, with the settings to enforce it" },
  { name: "references/verification.md", purpose: "A thing is done when it has been run" },
  { name: "references/review-evidence.md", purpose: "Every review finding traces to something you ran" },
  { name: "references/git-workflow.md", purpose: "Commit per phase, and what never gets committed" },
  { name: "references/ui-skill-registry.md", purpose: "Index to the installed design skills" },
  { name: "references/design-journal.md", purpose: "How a correction becomes a framework rule" },
  { name: "references/framework-feedback.md", purpose: "Filing registry gaps and bugs while you work" },
  { name: "references/nextjs-16.md", purpose: "Stable Next.js 16 features, and the experimental ones to refuse" },
  { name: "references/registry-laws.md", purpose: "Catching what the typecheck cannot see" },
  { name: "references/ux-laws.md", purpose: "The UX laws as build rules you can check" },
  { name: "references/local-first.md", purpose: "Running with no credentials, and apps with one user" },
  { name: "references/crud-path.md", purpose: "One entity wired end to end, every layer" },
];

/**
 * Code the CLI installs into the project, as opposed to prompts the agent
 * reads. `from` is the bundled name, `to` is where it lands.
 *
 * setup-env.mjs runs as the project's `predev`, so a missing environment
 * variable stops `pnpm dev` with a form rather than with a stack trace from
 * whichever library happened to read the variable first.
 */
export const SCAFFOLD_FILES = [
  {
    from: "scaffold/setup-env.mjs",
    to: "scripts/setup-env.mjs",
    purpose: "Walks the user through missing env vars on `pnpm dev`",
  },
  {
    from: "scaffold/validate-env-example.mjs",
    to: "scripts/validate-env-example.mjs",
    purpose: "Checks .env.example is annotated well enough to generate the form",
  },
  {
    from: "scaffold/deploy.mjs",
    to: "scripts/deploy.mjs",
    purpose: "Takes the project live: repo, Vercel project, env vars, deploy",
  },
  {
    from: "scaffold/env.example.annotated",
    to: "references/env.example.annotated",
    purpose: "The annotated .env.example the setup form reads",
  },
  {
    from: "scaffold/plan-manifest.mjs",
    to: "scripts/plan-manifest.mjs",
    purpose: "Turns the four planning files into .vibekit/plan.json",
  },
  {
    from: "scaffold/validate-plan.mjs",
    to: "scripts/validate-plan.mjs",
    purpose: "Finds contradictions between the four planning files",
  },
];

/** Expands a leading `~` to the user's home directory. */
export function expandHome(p) {
  if (p === "~") return homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(homedir(), p.slice(2));
  return p;
}

export async function readTemplate(name) {
  const file = path.join(TEMPLATES_DIR, name);
  if (!existsSync(file)) {
    throw new Error(
      `Bundled template "${name}" is missing from this package (looked in ${TEMPLATES_DIR}).\n` +
        `This is a packaging bug: please report it at https://github.com/MUKE-coder/vibekit/issues`,
    );
  }
  return readFile(file, "utf8");
}

/**
 * Writes `content` to `destination`, honouring the overwrite policy.
 * Returns "written" | "skipped" | "identical".
 */
export async function writeFileSafe(destination, content, { force = false } = {}) {
  const dest = expandHome(destination);

  if (existsSync(dest)) {
    const current = await readFile(dest, "utf8");
    // Re-running init after an upgrade is common; don't report a no-op as a change.
    if (current === content) return "identical";
    if (!force) return "skipped";
  }

  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, content, "utf8");
  return "written";
}

/** Relative-to-cwd display path, so output stays readable. */
export function displayPath(p, cwd) {
  const expanded = expandHome(p);
  const rel = path.relative(cwd, expanded);
  // If it escapes the project (e.g. a global ~/.claude path), show the original.
  return rel.startsWith("..") ? p : rel.split(path.sep).join("/");
}
