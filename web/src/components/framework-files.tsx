import { frameworkFacts } from "@/lib/framework-facts";
import { Section } from "./section";

/**
 * The repo tree, with every count interpolated from the registry rather than
 * typed in. The previous version of this file claimed 150 primitives and 144
 * installable ones long after both numbers had moved, and left out
 * references/ and scaffold/ entirely, which are the two folders `init`
 * actually installs into a project.
 */
function buildTree({
  registryItems,
  registryCategories,
  referenceCount,
}: {
  registryItems: number;
  registryCategories: number;
  referenceCount: number;
}) {
  return `vibekit/
├── README.md                    ← Framework overview
├── CLAUDE_PROMPT.md             ← Paste into Claude to plan your project
│
├── master_prompt.md             ← Coding standards your agent follows (installed)
├── jb-components.md             ← JB component registry reference (installed)
├── pre-design-review.md         ← Design audit prompt, against your style guide (installed)
├── pre-deploy-review.md         ← Security + performance audit before deploy (installed)
├── design-style-guide.md        ← Design style guide template
│
├── references/                  ← ${referenceCount} on-demand references (installed)
│   ├── ux-laws.md               ← The UX laws as rules you can check
│   ├── nextjs-16.md             ← Stable Next.js 16 features, and what to refuse
│   ├── local-first.md           ← Build with no credentials, and one-user apps
│   ├── crud-path.md             ← One entity wired end to end, every layer
│   ├── verification.md          ← A thing is done when it has been run
│   └── ...                      ← token efficiency, git workflow, registry laws
│
├── scaffold/                    ← Code init installs into your project
│   ├── setup-env.mjs            ← The env setup form, run by predev
│   ├── deploy.mjs               ← One-click deploy: repo, env vars, live
│   ├── validate-plan.mjs        ← Finds contradictions in your four files
│   └── plan-manifest.mjs        ← Your plan as machine-readable JSON
│
├── registry/                    ← ${registryItems} installable primitives, ${registryCategories} categories
│   └── INDEX.md                 ← Searchable index with TRIGGERS; agents grep this first
├── cli/                         ← npx vibekit-framework init
├── skill/                       ← Agent rules (SKILL.md, AGENTS.md)
│
├── database-guide.md            ← Neon, Prisma v7, schema patterns, migrations
├── deployment.md                ← Vercel, Cloudflare DNS, SSL
├── environment-variables.md     ← Step-by-step for every secret
├── multi-tenant.md              ← Orgs + RBAC + scoped queries (B2B SaaS)
├── audit-log.md                 ← Hash-chained tamper-evident log (SOC2)
├── ai-guide.md                  ← Vercel AI SDK + pgvector RAG + credit packs
├── dgateway-guide.md            ← Mobile Money + card checkout (African markets)
├── monetization-guide.md        ← Stripe, webhooks, feature gating, billing
├── troubleshooting.md           ← Symptoms → fixes, AI rescue protocols
├── agent-tooling.md             ← ui-ux-pro-max + Playwright MCP + T3 Code
└── demo/                        ← Smoke-test app: installs and exercises every primitive`;
}

const copyFiles = [
  { file: "master_prompt.md", purpose: "Your agent reads this first: stack plus coding rules" },
  { file: "jb-components.md", purpose: "Reference for when to install which component" },
  { file: "pre-design-review.md", purpose: "Design audit prompt, run once the UI is built" },
  { file: "pre-deploy-review.md", purpose: "Security and performance audit, run before deploying" },
  { file: "references/", purpose: "Loaded only when the work calls for one, to keep tokens down" },
  { file: "scripts/", purpose: "Env setup, plan check and the one-click deploy page" },
];

export function FrameworkFiles() {
  const facts = frameworkFacts();

  return (
    <Section
      id="files-tree"
      title="One repo. Everything you need."
      description="Reference guides for every layer of the stack, plus the prompts your agent reads while building. One command copies the ones a project needs into it."
    >
      <div className="reveal overflow-hidden rounded-[var(--radius-lg)] border border-[color:var(--border)] bg-[color:var(--bg-elevated)]">
        <div className="flex items-center gap-2 border-b border-[color:var(--border)] bg-[color:var(--bg-subtle)] px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[color:var(--text-tertiary)]/40" />
          <span className="h-2.5 w-2.5 rounded-full bg-[color:var(--text-tertiary)]/40" />
          <span className="h-2.5 w-2.5 rounded-full bg-[color:var(--text-tertiary)]/40" />
          <span className="ml-3 font-mono text-[12px] text-[color:var(--text-tertiary)]">
            github.com/MUKE-coder/vibekit
          </span>
        </div>
        <pre className="overflow-x-auto p-5 sm:p-7 font-mono text-[12.5px] leading-[1.7] text-[color:var(--text-primary)]">
          <code>{buildTree(facts)}</code>
        </pre>
      </div>

      <div className="reveal mt-10 rounded-[var(--radius-lg)] border border-[color:var(--border)] bg-[color:var(--bg-subtle)] p-6">
        <div className="text-[11px] font-mono uppercase tracking-wider text-[color:var(--text-tertiary)]">
          What `init` puts in your project
        </div>
        <ul className="mt-4 divide-y divide-[color:var(--border)]">
          {copyFiles.map((c) => (
            <li key={c.file} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <code className="font-mono text-[14px] text-[color:var(--text-primary)]">
                {c.file}
              </code>
              <span className="text-[14px] text-[color:var(--text-secondary)]">
                {c.purpose}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-[13px] text-[color:var(--text-tertiary)]">
          You bring the other four. Claude writes <code className="font-mono">project-description.md</code>, <code className="font-mono">project-phases.md</code>, <code className="font-mono">design-style-guide.md</code> and <code className="font-mono">prompt.md</code> in the planning step, and <code className="font-mono">pnpm run plan:check</code> tells you where they contradict each other before your agent builds on them.
        </p>
      </div>
    </Section>
  );
}
