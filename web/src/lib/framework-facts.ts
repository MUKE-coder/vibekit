import { FACTS } from "./framework-facts.generated";

/**
 * Numbers the site states about the framework, derived from the repo rather
 * than typed into a component.
 *
 * This exists because the site said "150 primitives" and "all sixteen
 * categories" while the registry had grown to 160 across 18. Nothing broke and
 * nothing failed, because a count in JSX is a claim no test can check.
 * Derived, the only way for the site to be wrong is for the registry to be
 * wrong, and `scripts/validate-registry.mjs` already refuses that.
 *
 * `scripts/sync-prompts.mjs` writes framework-facts.generated.ts during predev
 * and prebuild. It is a module rather than a file read at render time on
 * purpose: the first version used node:fs here, and because Footer consumes
 * these and `app/sponsor/page.tsx` is a client component, node:fs ended up in
 * a browser bundle and the build failed. Build-time constants belong in the
 * bundle.
 */
export type FrameworkFacts = {
  /** The published CLI version, from cli/package.json. */
  cliVersion: string;
  /** Installable primitives across every category's registry.json. */
  registryItems: number;
  /** Categories holding a registry.json. */
  registryCategories: number;
  /** Files in references/, the index included, matching how the framework counts them. */
  referenceCount: number;
};

/** Safe in both server and client components: no filesystem, no I/O. */
export function frameworkFacts(): FrameworkFacts {
  return FACTS;
}
