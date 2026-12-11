import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Footer } from "@/components/footer";
import { GuideDownload } from "@/components/guide-download";
import { Nav } from "@/components/nav";
import { Section } from "@/components/section";
import { frameworkFacts } from "@/lib/framework-facts";
import { SITE } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Documentation - VibeKit framework guides",
  description:
    "Documentation for the VibeKit framework: getting started, the master prompt, the JB + VibeKit component registry, deployment, troubleshooting, and the pre-deploy review.",
  alternates: { canonical: "/docs" },
  openGraph: { url: `${SITE.url}/docs`, images: ["/og.png"] },
};

const guides = [
  {
    slug: "what-is-vibekit",
    title: "What is VibeKit?",
    blurb: "An overview of the framework: what problem it solves, how it works, and who it's for.",
  },
  {
    slug: "quickstart",
    title: "Quickstart",
    blurb: "From a blank Claude conversation to a deployed Next.js app - step by step.",
  },
];

/**
 * Built from the facts rather than written out, because the two primitive
 * counts here were stale: the page said 150 across sixteen categories while
 * the registry held 160 across 18.
 */
const buildExternalGuides = ({
  registryItems,
  registryCategories,
}: {
  registryItems: number;
  registryCategories: number;
}) => [
  { name: "Master prompt", href: `${SITE.github}/blob/main/master_prompt.md`, blurb: "The coding constitution Claude Code follows on every build." },
  { name: "JB + VibeKit components", href: `${SITE.github}/blob/main/jb-components.md`, blurb: "The component registry reference - when to install which component." },
  { name: "Design style guide", href: `${SITE.github}/blob/main/design-style-guide.md`, blurb: "Tailwind v4 tokens + visual rules customized per project." },
  { name: "Database guide", href: `${SITE.github}/blob/main/database-guide.md`, blurb: "Neon + Prisma v7: schema, migrations, query patterns." },
  { name: "Deployment", href: `${SITE.github}/blob/main/deployment.md`, blurb: "Vercel + Cloudflare DNS + SSL + email domain verification." },
  { name: "Environment variables", href: `${SITE.github}/blob/main/environment-variables.md`, blurb: "Step-by-step setup for every secret per integration." },
  { name: "Monetization", href: `${SITE.github}/blob/main/monetization-guide.md`, blurb: "Stripe, webhooks, feature gating, billing pages." },
  { name: "DGateway (Mobile Money)", href: `${SITE.github}/blob/main/dgateway-guide.md`, blurb: "Mobile money + card checkout for African markets - gotchas and patterns baked in." },
  { name: "Multi-tenant / RBAC", href: `${SITE.github}/blob/main/multi-tenant.md`, blurb: "Orgs, memberships, role-based access, scoped queries, custom subdomains." },
  { name: "Audit log (hash-chained)", href: `${SITE.github}/blob/main/audit-log.md`, blurb: "Tamper-evident audit log pattern for SOC2 / compliance." },
  { name: "AI & RAG", href: `${SITE.github}/blob/main/ai-guide.md`, blurb: "Vercel AI SDK + pgvector in Neon + Upstash rate-limit + credit packs." },
  { name: "Agent tooling", href: `${SITE.github}/blob/main/agent-tooling.md`, blurb: "ui-ux-pro-max-skill + Playwright MCP - installs that compound VibeKit's value." },
  { name: `VibeKit Primitives (${registryItems})`, href: `${SITE.github}/blob/main/vibekit-primitives.md`, blurb: `Library of hooks, helpers and single-file components across ${registryCategories} categories, each installable with one shadcn command. Six older feature units live on the JB legacy registry instead.` },
  { name: "Primitives discovery index", href: `${SITE.github}/blob/main/registry/INDEX.md`, blurb: `Flat searchable index of all ${registryItems} primitives with TRIGGER phrases. Agents grep this file before writing from scratch. Wired into the SKILL.md + AGENTS.md rules, and reachable via /vibekit-find.` },
  { name: "Demo / smoke-test app", href: `${SITE.github}/tree/main/demo`, blurb: "A real Next.js app that installs and exercises every primitive. Every release passes through this before tagging - catches install-time + render bugs the registry never sees on its own." },
  { name: "Pre-deploy review", href: `${SITE.github}/blob/main/pre-deploy-review.md`, blurb: "Senior-level security + performance audit prompt to run before going live." },
  { name: "Pre-design review", href: `${SITE.github}/blob/main/pre-design-review.md`, blurb: "Design audit prompt - compares the built UI against your style guide + universal design principles. Uses Playwright MCP to review the rendered pages." },
  { name: "Prompt engineering", href: `${SITE.github}/blob/main/prompt-engineering.md`, blurb: "5-part formula, token economy, rescue system." },
  { name: "Troubleshooting", href: `${SITE.github}/blob/main/troubleshooting.md`, blurb: "Symptoms → fixes when AI gets stuck." },
];

/**
 * The on-demand references. These ship into every project and the site had
 * never named one of them, which made the most useful half of the framework
 * invisible to anybody who had not read the repo.
 *
 * They are deliberately not loaded on every turn: the agent reads the one the
 * work calls for, which is why they are listed separately from the guides
 * above rather than mixed in with them.
 */
const references = [
  { file: "README.md", blurb: "The index: which reference to read when. The agent checks this before loading any of the others." },
  { file: "ux-laws.md", blurb: "The nine UX laws as rules you can check: one filled button per screen, 44px targets, feedback inside 100ms, and the last screen of every flow." },
  { file: "nextjs-16.md", blurb: "The stable Next.js 16 feature set, and the experimental ones to refuse. A release blog post is marketing, not a stability statement." },
  { file: "local-first.md", blurb: "Building before you have any credentials, with DATA_MODE=local, plus the single-owner PIN gate for an app whose only user is you." },
  { file: "crud-path.md", blurb: "One entity through every layer: schema, shared Zod, paginated handler, cached GET, React Query hooks, an optimistic edit, and the eight list states." },
  { file: "verification.md", blurb: "A thing is done when it has been run. The contract for reporting a phase complete." },
  { file: "review-evidence.md", blurb: "Every review finding traces back to something you actually ran." },
  { file: "token-efficiency.md", blurb: "How not to burn tokens on a long build, with the settings that enforce it." },
  { file: "registry-laws.md", blurb: "Catching what the typecheck cannot see: effect cleanup, dependency arrays, render loops." },
  { file: "ui-skill-registry.md", blurb: "Index to the installed design skills, so the agent knows which one applies." },
  { file: "git-workflow.md", blurb: "One commit per phase, and what never gets committed." },
  { file: "design-journal.md", blurb: "How a correction you make becomes a rule the agent keeps." },
  { file: "framework-feedback.md", blurb: "Filing registry gaps while you work, instead of hand-writing around them." },
];

/**
 * Refuses to ship a list that disagrees with the folder it describes.
 *
 * The heading states a count read from references/ and the grid below renders
 * this array, so adding a reference to the repo without adding it here would
 * show "13" above twelve cards. That is the same class of silent drift as the
 * stale primitive counts, and this is the cheap way to make it loud.
 */
function assertReferencesListed(expected: number) {
  if (process.env.NODE_ENV === "production" && references.length !== expected) {
    throw new Error(
      `docs/page.tsx: references/ holds ${expected} files but this page lists ` +
        `${references.length}. Add the missing one to the references array, or ` +
        `remove the one that is gone.`,
    );
  }
}

export default function DocsHub() {
  const facts = frameworkFacts();
  const externalGuides = buildExternalGuides(facts);
  assertReferencesListed(facts.referenceCount);

  return (
    <>
      <Nav />
      <main className="pt-28">
        <Section
          eyebrow="DOCUMENTATION"
          title={<>Everything you need to ship.</>}
          description="The framework lives in two places: this site (which you can read straight through), and the GitHub repo (which contains the actual prompts and reference guides Claude Code uses)."
          containerClassName="max-w-5xl"
        >
          <GuideDownload variant="inline" className="reveal mb-8" />

          <div className="grid gap-3 sm:grid-cols-2">
            {guides.map((g) => (
              <Link
                key={g.slug}
                href={`/docs/${g.slug}`}
                className="group flex flex-col rounded-md border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-6 transition hover:-translate-y-0.5 hover:border-[color:var(--border-strong)]"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--text-tertiary)]">
                    Guide
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-[color:var(--text-tertiary)] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[color:var(--text-primary)]" />
                </div>
                <h2 className="mt-3 font-mono text-[18px] uppercase tracking-tight text-[color:var(--text-primary)]">
                  {g.title}
                </h2>
                <p className="mt-2 text-[14px] leading-relaxed text-[color:var(--text-secondary)]">
                  {g.blurb}
                </p>
              </Link>
            ))}
          </div>

          <div className="reveal mt-16">
            <h2 className="font-mono text-[11px] uppercase tracking-wider text-[color:var(--text-tertiary)]">
              Reference (on GitHub)
            </h2>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {externalGuides.map((g) => (
                <a
                  key={g.name}
                  href={g.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-start gap-4 rounded-md border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-4 transition-colors hover:border-[color:var(--border-strong)]"
                >
                  <div className="flex-1">
                    <div className="font-mono text-[13px] uppercase text-[color:var(--text-primary)]">
                      {g.name}
                    </div>
                    <p className="mt-1 text-[13px] leading-relaxed text-[color:var(--text-secondary)]">
                      {g.blurb}
                    </p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[color:var(--text-tertiary)] transition-colors group-hover:text-[color:var(--text-primary)]" />
                </a>
              ))}
            </div>
          </div>

          <div className="reveal mt-16">
            <h2 className="font-mono text-[11px] uppercase tracking-wider text-[color:var(--text-tertiary)]">
              On-demand references ({references.length})
            </h2>
            <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-[color:var(--text-secondary)]">
              Installed into your project by <code className="font-mono text-[13px]">init</code> and read only when the work calls for one, so they cost nothing on the turns that do not need them.
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {references.map((r) => (
                <a
                  key={r.file}
                  href={`${SITE.github}/blob/main/references/${r.file}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-start gap-4 rounded-md border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-4 transition-colors hover:border-[color:var(--border-strong)]"
                >
                  <div className="flex-1">
                    <div className="font-mono text-[13px] text-[color:var(--text-primary)]">
                      {r.file}
                    </div>
                    <p className="mt-1 text-[13px] leading-relaxed text-[color:var(--text-secondary)]">
                      {r.blurb}
                    </p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[color:var(--text-tertiary)] transition-colors group-hover:text-[color:var(--text-primary)]" />
                </a>
              ))}
            </div>
          </div>
        </Section>
      </main>
      <Footer />
    </>
  );
}
