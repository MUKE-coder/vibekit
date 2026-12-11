/**
 * Where each supported agent expects its auto-loaded rules file.
 *
 * `source` picks which bundled rules file to write:
 *   - "skill"  → skill/SKILL.md  (YAML frontmatter; registers the /vibekit skill)
 *   - "agents" → skill/AGENTS.md (plain markdown; same rules, no frontmatter)
 *
 * An entry with `drives` instead of `project` is a harness rather than an agent:
 * it runs other agents' CLIs, so it reads no rules file of its own and expands
 * to the agents it drives.
 *
 * Keep this table in sync with skill/README.md and cli/README.md: it is the same
 * mapping, and the three drifting apart is exactly the manual-copy problem this
 * CLI removes.
 */
export const AGENTS = {
  claude: {
    label: "Claude Code",
    source: "skill",
    project: ".claude/skills/vibekit/SKILL.md",
    global: "~/.claude/skills/vibekit/SKILL.md",
    note: "Registers as the /vibekit slash command.",
  },
  cursor: {
    label: "Cursor",
    source: "agents",
    project: ".cursor/rules/vibekit.mdc",
  },
  codex: {
    label: "Codex CLI",
    source: "agents",
    project: "AGENTS.md",
  },
  cline: {
    label: "Cline",
    source: "agents",
    project: ".clinerules",
  },
  windsurf: {
    label: "Windsurf",
    source: "agents",
    project: ".windsurfrules",
  },
  gemini: {
    label: "Gemini CLI",
    source: "agents",
    project: "GEMINI.md",
  },
  aider: {
    label: "Aider",
    source: "agents",
    project: "AGENTS.md",
  },
  continue: {
    label: "Continue",
    source: "agents",
    project: "AGENTS.md",
  },
  cody: {
    label: "Cody",
    source: "agents",
    project: ".cody/instructions.md",
  },
  junie: {
    label: "Junie",
    source: "agents",
    project: ".junie/guidelines.md",
  },
  opencode: {
    label: "OpenCode",
    source: "agents",
    project: "AGENTS.md",
  },

  // A control panel, not an agent. It starts the official CLIs you already have
  // installed and signed in, each in its own git worktree, and lets you switch
  // model per thread. So it has no rules file: it inherits whichever file the
  // underlying agent reads. Writing all of them is what makes switching model
  // mid-task keep the VibeKit rules.
  t3: {
    label: "T3 Code",
    drives: ["claude", "codex", "cursor", "gemini", "opencode"],
    note: "Writes the rules for every agent T3 Code can drive, so switching model keeps them.",
  },
};

/** True for a harness that expands to other agents rather than writing a file. */
export function isMetaAgent(key) {
  return Array.isArray(AGENTS[key]?.drives);
}

/**
 * Turns an `--agent` value into the list of agents whose rules files to write.
 * "all" means every real agent, never a harness: a harness has no file of its
 * own, and expanding it would just duplicate what "all" already covers.
 */
export function resolveTargets(key) {
  if (key === "all") return AGENT_KEYS.filter((k) => !isMetaAgent(k));
  if (isMetaAgent(key)) return AGENTS[key].drives;
  return [key];
}

/**
 * Markers we can look for in a project to guess which agent is already in use.
 * Ordered by specificity: first hit wins.
 */
const DETECTION_MARKERS = [
  [".claude", "claude"],
  [".cursor", "cursor"],
  [".clinerules", "cline"],
  [".windsurfrules", "windsurf"],
  ["GEMINI.md", "gemini"],
  [".cody", "cody"],
  [".junie", "junie"],
];

/**
 * Best-effort guess at which agent this project already uses, so `init` can
 * offer a sensible default instead of making the user pick from ten options.
 * Returns null when nothing is recognisable.
 */
export function detectAgent(existsSync, join, cwd) {
  for (const [marker, agent] of DETECTION_MARKERS) {
    if (existsSync(join(cwd, marker))) return agent;
  }
  return null;
}

export const AGENT_KEYS = Object.keys(AGENTS);
