#!/usr/bin/env node
/**
 * Enforces the registry invariants that have actually broken in the past.
 * Runs in CI; run it locally with `node scripts/validate-registry.mjs`.
 *
 * Each check exists because the corresponding breakage shipped to main:
 *   1. an item advertised in INDEX.md under a name no registry item has, so the
 *      documented install command 404s
 *   2. INDEX.md section counts drifting from reality
 *   3. a source file present on disk but declared by no item (never installed)
 *   4. a declared file that doesn't exist (install fails)
 *   5. two items sharing a name: shadcn is flat-namespaced, so one silently
 *      overwrites the other
 *   6. an import that no item declares, which is a broken install for every user
 */
import fs from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const registryDir = path.join(repoRoot, "registry");

const errors = [];
const fail = (msg) => errors.push(msg);

// ── Load every category manifest ────────────────────────────────────────────
const categories = fs
  .readdirSync(registryDir)
  .filter((c) => fs.existsSync(path.join(registryDir, c, "registry.json")));

const itemsByName = new Map();
const declaredFiles = new Set();

for (const cat of categories) {
  const manifestPath = path.join(registryDir, cat, "registry.json");
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (err) {
    fail(`registry/${cat}/registry.json is not valid JSON: ${err.message}`);
    continue;
  }

  for (const item of manifest.items ?? []) {
    if (!item.name) {
      fail(`registry/${cat}/registry.json has an item with no name`);
      continue;
    }

    // 5. Global name uniqueness.
    if (itemsByName.has(item.name)) {
      fail(
        `Duplicate item name "${item.name}" in registry/${cat} and registry/${itemsByName.get(item.name).cat}: ` +
          `shadcn installs are flat-namespaced, so one would overwrite the other`,
      );
    }
    itemsByName.set(item.name, { ...item, cat });

    if (!item.type) fail(`Item "${item.name}" has no "type"`);

    for (const file of item.files ?? []) {
      if (!file.path) {
        fail(`Item "${item.name}" has a file entry with no "path"`);
        continue;
      }
      if (!file.type) fail(`Item "${item.name}" file "${file.path}" has no "type"`);

      // 7. A target must not start with "~/". shadcn reads "~/" as the project
      // root, so every "@/lib/..." import in the installed file misses in a
      // project with a src/ directory. Without it, shadcn resolves against the
      // project's own source directory and both layouts work.
      if (typeof file.target === "string" && file.target.startsWith("~")) {
        fail(
          `Item "${item.name}" file "${file.path}" has target "${file.target}": the leading ` +
            `"~/" pins the install to the project root, which breaks every "@/" import ` +
            `in a project with a src/ directory. Drop the "~/".`,
        );
      }

      // 8. A leading comment is deleted by shadcn on install, so a docblock at
      // the top of a file never reaches the user. Either it sits below the
      // first import, or the item carries the same text in "docs", which
      // shadcn prints after installing.
      const absForDoc = path.join(registryDir, cat, file.path);
      if (fs.existsSync(absForDoc)) {
        const head = fs.readFileSync(absForDoc, "utf8").trimStart();
        if (head.startsWith("/*") && !item.docs) {
          fail(
            `Item "${item.name}" file "${file.path}" starts with a comment, which shadcn ` +
              `strips on install, and the item has no "docs" field to carry it. Move the ` +
              `docblock below the first import, or add "docs" to the item.`,
          );
        }
      }

      const abs = path.join(registryDir, cat, file.path);
      // 4. Declared files must exist.
      if (!fs.existsSync(abs)) {
        fail(`Item "${item.name}" declares registry/${cat}/${file.path}, which does not exist`);
      }
      declaredFiles.add(path.relative(repoRoot, abs).split(path.sep).join("/"));
    }
  }
}

// ── 3. Every source file must be declared by exactly one item ───────────────
for (const cat of categories) {
  const dir = path.join(registryDir, cat);
  for (const entry of fs.readdirSync(dir)) {
    if (!/\.tsx?$/.test(entry)) continue;
    const rel = `registry/${cat}/${entry}`;
    if (!declaredFiles.has(rel)) {
      fail(`${rel} exists but no item declares it: it will never be installed`);
    }
  }
}

// ── 6. Every bare npm import must be declared in the item's dependencies ────
// Docblock examples contain illustrative imports, so comments are stripped first.
// React and Next are peer-provided by any Next.js app, so they are never
// declared per-item. Node builtins are resolved by the runtime: matched via
// the real builtin list so that unprefixed forms (`crypto`, `stream`) are
// recognised too, not just `node:crypto`.
const PEER_PROVIDED = /^(react$|react-dom|react\/|next$|next\/)/;
const NODE_BUILTINS = new Set(builtinModules);

const isRuntimeProvided = (pkg) =>
  PEER_PROVIDED.test(pkg) || pkg.startsWith("node:") || NODE_BUILTINS.has(pkg);

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

for (const [name, item] of itemsByName) {
  const declared = new Set(item.dependencies ?? []);

  for (const file of item.files ?? []) {
    const abs = path.join(registryDir, item.cat, file.path);
    if (!fs.existsSync(abs)) continue;

    const src = stripComments(fs.readFileSync(abs, "utf8"));

    // Three import forms, all of which install-break identically if undeclared:
    //   static      `import x from "pkg"` / `export … from "pkg"`
    //   dynamic     `import("pkg")` : used for client-side code splitting
    //   commonjs    `require("pkg")`
    // Missing the dynamic form let an undeclared `import("qrcode")` pass.
    const specifiers = [
      ...[...src.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((m) => m[1]),
      ...[...src.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]),
      ...[...src.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]),
    ];

    for (const spec of specifiers) {
      if (spec.startsWith(".") || spec.startsWith("@/")) continue;

      // "@scope/pkg/sub" -> "@scope/pkg";  "pkg/sub" -> "pkg"
      const pkg = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];

      if (isRuntimeProvided(pkg)) continue;

      if (!declared.has(pkg)) {
        fail(
          `Item "${name}" imports "${pkg}" in ${file.path} but does not declare it in "dependencies": ` +
            `installing it would produce a file importing a package the user never installed`,
        );
      }
    }
  }
}

// ── 9. Every cross-primitive "@/" import must be declared ──────────────────
// The npm check above deliberately skips "@/" specifiers, and that is the hole
// `storage` and `ai-provider` went through: each imported five and two sibling
// adapters it never declared, so `shadcn add storage` produced a project that
// did not compile. The typecheck harness cannot see it, because it compiles all
// 165 registry files into one program where every sibling is always present.
const providerOf = new Map();
for (const [name, item] of itemsByName) {
  for (const file of item.files ?? []) {
    if (!file.target) continue;
    providerOf.set(file.target.replace(/\.(tsx?|jsx?)$/, ""), name);
  }
}

for (const [name, item] of itemsByName) {
  const declared = new Set(
    (item.registryDependencies ?? []).map((d) => d.split("/").pop()),
  );
  const own = new Set(
    (item.files ?? [])
      .filter((f) => f.target)
      .map((f) => f.target.replace(/\.(tsx?|jsx?)$/, "")),
  );

  for (const file of item.files ?? []) {
    const abs = path.join(registryDir, item.cat, file.path);
    if (!fs.existsSync(abs)) continue;

    const src = stripComments(fs.readFileSync(abs, "utf8"));
    const specifiers = [
      ...[...src.matchAll(/\bfrom\s+["']@\/([^"']+)["']/g)].map((m) => m[1]),
      ...[...src.matchAll(/\bimport\s*\(\s*["']@\/([^"']+)["']\s*\)/g)].map((m) => m[1]),
    ];

    for (const spec of new Set(specifiers)) {
      if (own.has(spec)) continue;

      const owner = providerOf.get(spec);
      // A "@/components/ui/*" import is a shadcn primitive, and anything no
      // item provides is the user's own file, documented in the docblock.
      if (!owner || owner === name) continue;

      if (!declared.has(owner)) {
        fail(
          `Item "${name}" imports "@/${spec}" in ${file.path}, which item "${owner}" provides, ` +
            `but does not list it in "registryDependencies": installing "${name}" alone ` +
            `leaves a file importing a module that is not there`,
        );
      }
    }
  }
}

// ── 1 & 2. INDEX.md must match the registry ────────────────────────────────
const indexPath = path.join(registryDir, "INDEX.md");
if (!fs.existsSync(indexPath)) {
  fail("registry/INDEX.md is missing: it is the discovery surface /vibekit-find greps");
} else {
  const lines = fs.readFileSync(indexPath, "utf8").split(/\r?\n/);

  let section = null;
  let claimed = 0;
  let counted = 0;
  let totalListed = 0;
  const listedNames = new Set();

  const closeSection = () => {
    if (section && claimed !== counted) {
      fail(`INDEX.md section "${section}" claims ${claimed} items but lists ${counted}`);
    }
  };

  for (const line of lines) {
    const heading = line.match(/^##\s+\d+\.\s+(.+?)\s+\((\d+)\s+items?\)/);
    if (heading) {
      closeSection();
      section = heading[1];
      claimed = Number(heading[2]);
      counted = 0;
      continue;
    }

    const entry = line.match(/^-\s+\*\*([a-z0-9-]+)\*\*/i);
    if (entry && section) {
      counted++;
      totalListed++;
      listedNames.add(entry[1]);
      if (!itemsByName.has(entry[1])) {
        fail(
          `INDEX.md advertises "${entry[1]}" but no registry item has that name: ` +
            `the documented install command would 404`,
        );
      }
    }
  }
  closeSection();

  for (const name of itemsByName.keys()) {
    if (!listedNames.has(name)) {
      fail(`Registry item "${name}" is missing from INDEX.md: agents grep that file to discover it`);
    }
  }

  if (totalListed !== itemsByName.size) {
    fail(`INDEX.md lists ${totalListed} items but the registry has ${itemsByName.size}`);
  }
}

// ── Report ─────────────────────────────────────────────────────────────────
if (errors.length > 0) {
  console.error(`\n✖ Registry validation failed: ${errors.length} problem(s):\n`);
  for (const e of errors) console.error(`  • ${e}`);
  console.error("");
  process.exit(1);
}

console.log(
  `✓ Registry valid: ${itemsByName.size} items across ${categories.length} categories, ` +
    `${declaredFiles.size} files, INDEX.md in sync`,
);
