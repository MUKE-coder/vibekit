"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useRef } from "react";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

/**
 * `auto` means `init --agent <this>` writes its rules file for you, so the
 * rules load every session without anybody pasting anything.
 *
 * The list had drifted away from what the CLI supports: Codex, Gemini CLI,
 * OpenCode, Junie and T3 Code were all missing, which are precisely the ones
 * where setup is a single command. The copy underneath still described
 * dropping files in by hand as though that were the only route.
 */
type Agent = { name: string; mark: string; tagline: string; auto?: boolean };

const agents: Agent[] = [
  { name: "Claude Code", mark: "✱", tagline: "Anthropic CLI", auto: true },
  { name: "Cursor", mark: "▸", tagline: "AI-first IDE", auto: true },
  { name: "Codex CLI", mark: "◈", tagline: "OpenAI CLI", auto: true },
  { name: "Gemini CLI", mark: "◆", tagline: "Google CLI", auto: true },
  { name: "T3 Code", mark: "⬢", tagline: "Multi-model panel", auto: true },
  { name: "OpenCode", mark: "◉", tagline: "OSS terminal agent", auto: true },
  { name: "Windsurf", mark: "◐", tagline: "Codeium IDE", auto: true },
  { name: "Cline", mark: "◇", tagline: "VS Code agent", auto: true },
  { name: "Aider", mark: "▪", tagline: "Terminal pair", auto: true },
  { name: "Continue", mark: "▷", tagline: "OSS extension", auto: true },
  { name: "Cody", mark: "○", tagline: "Sourcegraph", auto: true },
  { name: "Junie", mark: "◘", tagline: "JetBrains agent", auto: true },
  { name: "Kiro Code", mark: "▣", tagline: "Spec-driven IDE" },
  { name: "Antigravity", mark: "▲", tagline: "Multi-agent IDE" },
  { name: "v0", mark: "/", tagline: "Vercel UI gen" },
  { name: "Lovable", mark: "♥", tagline: "Visual builder" },
];

const autoCount = agents.filter((a) => a.auto).length;

export function AgentsStrip() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: root.current,
          start: "top 80%",
          toggleActions: "play none none none",
        },
        defaults: { ease: "power3.out" },
      });

      tl.from(".agents-eyebrow", { y: 14, opacity: 0, duration: 0.5 })
        .from(".agents-headline", { y: 18, opacity: 0, duration: 0.6 }, "-=0.3")
        .from(".agents-sub", { y: 14, opacity: 0, duration: 0.5 }, "-=0.4")
        .from(".agent-cell", {
          y: 16,
          opacity: 0,
          stagger: 0.04,
          duration: 0.45,
          ease: "power2.out",
        }, "-=0.3");
    },
    { scope: root }
  );

  return (
    <section
      ref={root}
      id="agents"
      className="relative isolate overflow-hidden border-y border-[color:var(--border)] bg-[color:var(--bg-subtle)] py-20 sm:py-28"
    >
      {/* Faded grid background */}
      <div className="pointer-events-none absolute inset-0 grid-pattern opacity-50" aria-hidden />
      {/* Soft accent bloom */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-64"
        aria-hidden
        style={{
          background:
            "radial-gradient(ellipse 50% 100% at 50% 0%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 80%)",
        }}
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        {/* Header */}
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="agents-headline font-display text-[clamp(2rem,4.5vw,3rem)] leading-[1.1] tracking-tight text-[color:var(--text-primary)]">
            Works with any agent that <em className="not-italic text-[color:var(--accent)]">reads files</em>.
          </h2>
          <p className="agents-sub mt-5 text-[16px] leading-relaxed text-[color:var(--text-secondary)]">
            For <strong className="font-medium text-[color:var(--text-primary)]">{autoCount}</strong> of them, <code className="font-mono text-[14px]">npx vibekit-framework init</code> writes the rules file itself, so they load every session with nothing to paste. For anything else, the 4 generated files plus the master prompt are plain markdown: drop them into whatever context format it reads. The framework moves with you.
          </p>
        </div>

        {/* Agent grid - single column on phones, 2 cols on small, then 3, 4 */}
        <div className="mt-12 sm:mt-14 grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-px overflow-hidden rounded-md border border-[color:var(--border)] bg-[color:var(--border)]">
          {agents.map((a) => (
            <div
              key={a.name}
              className="agent-cell group relative flex items-center gap-3 sm:gap-4 bg-[color:var(--bg-elevated)] p-4 sm:p-5 transition-colors hover:bg-[color:var(--bg-subtle)]"
            >
              {/* Mark badge */}
              <span
                className="grid h-10 w-10 sm:h-12 sm:w-12 shrink-0 place-items-center rounded-md border border-[color:var(--border)] bg-[color:var(--bg-subtle)] font-mono text-[16px] sm:text-[20px] text-[color:var(--text-secondary)] transition-colors group-hover:border-[color:var(--accent)] group-hover:text-[color:var(--accent)]"
                aria-hidden
              >
                {a.mark}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[12px] sm:text-[13px] font-medium uppercase tracking-tight text-[color:var(--text-primary)] truncate">
                    {a.name}
                  </span>
                  {/* Not colour alone: the word says it too, so the
                      distinction survives a greyscale print and a reader who
                      cannot tell the accent from the border. */}
                  {a.auto ? (
                    <span className="shrink-0 rounded-[var(--radius-full)] border border-[color:var(--accent)]/40 px-1.5 py-px font-mono text-[9px] uppercase tracking-wider text-[color:var(--accent)]">
                      init
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 text-[11px] sm:text-[11.5px] text-[color:var(--text-tertiary)] truncate">
                  {a.tagline}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Footnote */}
        <p className="mt-8 text-center font-mono text-[11px] uppercase tracking-wider text-[color:var(--text-tertiary)]">
          <span className="text-[color:var(--accent)]">init</span> marks the ones set up by one command
        </p>
      </div>
    </section>
  );
}
