"use client";

import { ArrowUpRight, Check, Copy } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { track } from "zenith-analytics/client";
import { writeClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

/**
 * The hero's prompt composer.
 *
 * The one thing a visitor has to walk away with is the planning prompt, in
 * their clipboard, with their own idea already inside it. Everything here
 * serves that: the textarea is their idea, Copy takes the full planning prompt
 * with the idea appended, and the destination chips only change where the
 * secondary link sends them. The prompt itself is identical everywhere, so
 * nothing here pretends to tailor it.
 */

type Destination = {
  key: string;
  label: string;
  href: string;
};

const DESTINATIONS: Destination[] = [
  { key: "claude", label: "Claude", href: "https://claude.ai/new" },
  { key: "chatgpt", label: "ChatGPT", href: "https://chatgpt.com/" },
  { key: "gemini", label: "Gemini", href: "https://gemini.google.com/app" },
];

// Labelled, because "Example 1" tells nobody what they are about to paste in.
const EXAMPLES = [
  {
    label: "Clinic booking",
    text: "A booking app for a dental clinic with staff schedules, SMS reminders and online payment",
  },
  {
    label: "Freelance invoicing",
    text: "An invoicing tool for freelancers: clients, recurring invoices, Stripe checkout and PDF export",
  },
  {
    label: "Course platform",
    text: "A course platform where tutors upload lessons and students pay monthly to watch them",
  },
];

export function HeroPrompt({ prompt }: { prompt: string }) {
  const [idea, setIdea] = useState("");
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [destination, setDestination] = useState<Destination>(DESTINATIONS[0]);

  const lineCount = useMemo(() => prompt.split("\n").length, [prompt]);

  const compose = () => {
    const mine = idea.trim();
    if (!mine) return prompt;
    return `${prompt}\n\n---\n\n## My App Idea\n\n${mine}\n`;
  };

  const handleCopy = async () => {
    const text = compose();
    const ok = await writeClipboard(text);
    if (!ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
    // Fires only after the clipboard write succeeded, and track() never
    // throws, so analytics cannot break the one action this hero exists for.
    track("hero_prompt_copy");
  };

  return (
    <div className="mx-auto mt-10 w-full max-w-3xl text-left">
      <div className="overflow-hidden rounded-[var(--radius-xl)] border border-[color:var(--border)] bg-[color:var(--bg-elevated)] shadow-[var(--shadow-lg)]">
        {/* Header strip: says what the clipboard will actually receive */}
        <div className="flex items-center justify-between gap-3 border-b border-[color:var(--border)] bg-[color:var(--bg-subtle)] px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--accent)]"
              aria-hidden
            />
            <span className="truncate font-mono text-[11px] uppercase tracking-wider text-[color:var(--text-secondary)]">
              VibeKit planning prompt
            </span>
          </div>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--text-tertiary)]">
            {lineCount} lines
          </span>
        </div>

        {/* The idea */}
        <div className="px-4 pt-4 sm:px-5 sm:pt-5">
          <label htmlFor="hero-idea" className="sr-only">
            Describe the app you want to build
          </label>
          <textarea
            id="hero-idea"
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            rows={3}
            onKeyDown={(e) => {
              // Shaped like a chat input, so it submits like one.
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleCopy();
              }
            }}
            placeholder="Describe the app you want to build. Who is it for, and what does it do?"
            className="w-full resize-none bg-transparent font-sans text-[15px] leading-relaxed text-[color:var(--text-primary)] outline-none placeholder:text-[color:var(--text-tertiary)] sm:text-base"
          />
        </div>

        {/* Starters: a blank box is the thing that stops people */}
        <div className="flex flex-wrap items-center gap-1.5 px-4 pb-4 pt-2 sm:px-5">
          <span className="mr-0.5 font-mono text-[10.5px] uppercase tracking-wider text-[color:var(--text-tertiary)]">
            Try
          </span>
          {EXAMPLES.map((example) => (
            <button
              key={example.label}
              type="button"
              title={example.text}
              onClick={() => setIdea(example.text)}
              className="inline-flex min-h-11 items-center rounded-[var(--radius-full)] border border-[color:var(--border)] px-3 font-mono text-[10.5px] uppercase tracking-wider text-[color:var(--text-tertiary)] transition-colors hover:border-[color:var(--border-strong)] hover:text-[color:var(--text-primary)] active:scale-[0.97] sm:min-h-8 sm:px-2.5"
            >
              {example.label}
            </button>
          ))}
        </div>

        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-t border-[color:var(--border)] bg-[color:var(--bg-subtle)] px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <div
            className="flex items-center gap-0.5 self-start rounded-[var(--radius-full)] border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-0.5"
            role="group"
            aria-label="Where you will paste the prompt"
          >
            {DESTINATIONS.map((d) => {
              const active = d.key === destination.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDestination(d)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-[var(--radius-full)] px-3 font-mono text-[11px] uppercase tracking-wider transition active:scale-[0.97] sm:min-h-8",
                    active
                      ? "bg-[color:var(--text-primary)] text-[color:var(--text-inverse)]"
                      : "text-[color:var(--text-tertiary)] hover:text-[color:var(--text-primary)]",
                  )}
                >
                  {d.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <a
              href={destination.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center gap-1.5 rounded-[var(--radius-full)] border border-[color:var(--border-strong)] px-4 text-[13px] font-medium text-[color:var(--text-primary)] transition hover:bg-[color:var(--bg-muted)] active:scale-[0.98]"
            >
              Open {destination.label}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={handleCopy}
              // The one filled button in the hero, and the only saturated thing on it.
              // active:scale lands inside 100ms whatever the clipboard does.
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[var(--radius-full)] bg-[color:var(--accent)] px-5 text-[13px] font-semibold text-[color:var(--accent-fg)] transition hover:brightness-110 active:scale-[0.98] active:brightness-95 sm:flex-none"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Copy prompt
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <p
        aria-live="polite"
        className={cn(
          "mt-3 px-1 text-center text-[13px] leading-relaxed",
          failed ? "text-[color:var(--text-secondary)]" : "text-[color:var(--text-tertiary)]",
        )}
      >
        {failed ? (
          <>
            This browser blocked the clipboard. Grab the prompt from the{" "}
            <Link
              href="/docs/quickstart"
              className="text-[color:var(--accent)] underline underline-offset-4"
            >
              quickstart
            </Link>{" "}
            instead.
          </>
        ) : copied ? (
          `Pasted into ${destination.label}, it interviews you and writes your four project files.`
        ) : (
          "Copies the full planning prompt with your idea added to the end. Free, no account."
        )}
      </p>
    </div>
  );
}

/**
 * The second half of the hero's story: once the four files exist, one command
 * installs the rules, the references and the project scripts. Kept slim on
 * purpose. The composer above is what the eye should land on.
 */
export function InstallCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const handleCopy = async () => {
    const ok = await writeClipboard(command);
    if (!ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
    track("install_copy");
  };

  return (
    <div className="mx-auto mt-10 flex max-w-xl flex-col items-center gap-2 sm:flex-row sm:gap-3">
      <span className="shrink-0 font-mono text-[11px] uppercase tracking-wider text-[color:var(--text-tertiary)]">
        Then, in your project
      </span>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={`Copy ${command}`}
        className="group flex min-h-11 w-full min-w-0 items-center gap-3 rounded-[var(--radius-full)] border border-[color:var(--border)] bg-[color:var(--bg-elevated)] py-2 pl-4 pr-2 text-left transition hover:border-[color:var(--border-strong)] active:scale-[0.99]"
      >
        <span className="shrink-0 font-mono text-[13px] text-[color:var(--text-tertiary)]" aria-hidden>
          $
        </span>
        <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-[color:var(--text-primary)]">
          {command}
        </code>
        <span
          className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-full)] bg-[color:var(--bg-subtle)] px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-wider text-[color:var(--text-secondary)]"
          aria-hidden
        >
          {failed ? (
            "Blocked"
          ) : copied ? (
            <>
              <Check className="h-3 w-3 text-[color:var(--accent)]" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </span>
      </button>
    </div>
  );
}
