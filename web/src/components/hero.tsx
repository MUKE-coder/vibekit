"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ArrowRight, Github, Star } from "lucide-react";
import { useRef } from "react";
import { Button } from "./ui/button";
import { HeroEffects } from "./hero-effects";
import { HeroPrompt, InstallCommand } from "./hero-prompt";
import { SITE } from "@/lib/utils";

const stackChips = [
  "Next.js 16.5",
  "React 19.3",
  "Prisma v7",
  "Better Auth",
  "Upstash Redis",
  "React Query",
  "Tailwind v4",
];

export function Hero({ prompt, version }: { prompt: string; version: string }) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      // fromTo, not from, on every step. `from` infers the END value from
      // whatever the element reads as when the tween is built, and one of
      // these (the CTA buttons) resolved to opacity 0 and animated 0 to 0:
      // an invisible primary call to action on a green build, which nothing
      // in CI would catch. Stating the end state leaves nothing to infer.
      // clearProps then strips the inline styles GSAP wrote, so the finished
      // hero is plain CSS again and no tween can leave it stuck.
      const enter = (
        selector: string,
        from: gsap.TweenVars,
        duration: number,
        stagger = 0,
      ): [string, gsap.TweenVars, gsap.TweenVars] => [
        selector,
        from,
        { y: 0, opacity: 1, duration, stagger, clearProps: "opacity,transform" },
      ];

      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.fromTo(...enter(".hero-eyebrow", { y: 12, opacity: 0 }, 0.5))
        .fromTo(...enter(".hero-headline span", { y: 24, opacity: 0 }, 0.65, 0.07), "-=0.25")
        .fromTo(...enter(".hero-sub", { y: 14, opacity: 0 }, 0.5), "-=0.35")
        .fromTo(...enter(".hero-composer", { y: 18, opacity: 0 }, 0.6), "-=0.3")
        .fromTo(...enter(".hero-cta-item", { y: 10, opacity: 0 }, 0.4, 0.08), "-=0.35")
        .fromTo(...enter(".hero-chip", { y: 6, opacity: 0 }, 0.3, 0.03), "-=0.2");
    },
    { scope: root },
  );

  return (
    <section ref={root} className="relative isolate overflow-hidden pt-32 sm:pt-40 pb-20 sm:pb-24">
      {/* Fading grid background */}
      <div className="pointer-events-none absolute inset-0 -z-20 grid-pattern" aria-hidden />

      {/* Hairline rules framing the content column */}
      <div
        className="pointer-events-none absolute inset-y-0 left-1/2 -z-20 w-full max-w-6xl -translate-x-1/2 border-x border-[color:var(--border)]"
        aria-hidden
      />

      {/* Soft radial accent glow */}
      <div
        className="pointer-events-none absolute inset-0 -z-20"
        aria-hidden
        style={{
          background:
            "radial-gradient(ellipse 70% 55% at 50% 0%, color-mix(in srgb, var(--accent) 14%, transparent), transparent 65%)",
        }}
      />

      {/* Animated circuit lines + particle field */}
      <HeroEffects />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 text-center">
        {/* Eyebrow */}
        <a
          href={SITE.github}
          target="_blank"
          rel="noopener noreferrer"
          className="hero-eyebrow group inline-flex items-center gap-2 rounded-[var(--radius-full)] border border-[color:var(--border)] bg-[color:var(--bg-elevated)]/70 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[color:var(--text-secondary)] backdrop-blur transition-colors hover:border-[color:var(--border-strong)] hover:text-[color:var(--text-primary)]"
        >
          <Star className="h-3 w-3 text-[color:var(--accent)]" aria-hidden />
          v{version}: installs that land in src/ and plan checks that fail closed
          <ArrowRight
            className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </a>

        {/* Headline */}
        <h1 className="hero-headline headline-display mx-auto mt-7 max-w-4xl text-[clamp(2.5rem,8vw,5.5rem)] text-[color:var(--text-primary)]">
          <span className="block">Ship real apps.</span>
          <span className="block text-[color:var(--text-tertiary)]">Not AI demos.</span>
        </h1>

        <p className="hero-sub mx-auto mt-6 max-w-2xl text-[16px] leading-relaxed text-[color:var(--text-secondary)] sm:text-[17px]">
          Your coding agent can write code. It cannot tell you what to build, which stack to
          pick, or when you are about to ship broken auth. VibeKit is the rulebook, the
          component registry and the deploy pipeline it is missing.
        </p>

        {/* The prompt composer: the one thing to take away from this page */}
        <div className="hero-composer">
          <HeroPrompt prompt={prompt} />
        </div>

        {/* Both secondary on purpose. The hero has exactly one filled button
            and it is Copy prompt, inside the composer. A second solid button
            here would mean the hero has no primary action. */}
        <div className="hero-cta mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button href="/docs/quickstart" variant="outline" size="md" className="hero-cta-item">
            Read the quickstart
            <ArrowRight className="h-4 w-4" />
          </Button>
          <Button href={SITE.github} variant="ghost" size="md" className="hero-cta-item">
            <Github className="h-4 w-4" />
            Star on GitHub
          </Button>
        </div>

        <InstallCommand command="npx vibekit-framework init" />

        {/* Stack chips */}
        <div className="mt-10 flex flex-wrap items-center justify-center gap-2">
          {stackChips.map((chip) => (
            <span
              key={chip}
              className="hero-chip rounded-[var(--radius-full)] border border-[color:var(--border)] bg-[color:var(--bg-elevated)]/60 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[color:var(--text-tertiary)]"
            >
              {chip}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
