# The UI skill registry

Around 180 design skills exist across seven packs. This file is the index, so
no VibeKit file has to carry their content and no agent has to guess a name.

**Read it as a lookup, not as reading.** Find the row for the job in front of
you, invoke that skill, and come back.

Three rules govern everything here:

1. **These are other people's skills**, with their own opinions and their own
   release cycle. Point at them, never summarise them: a copy here would be a
   second version with no way to tell which is current.
2. **Where one disagrees with `design-style-guide.md`, the project wins.** The
   style guide is generated for this project and is the authority on its look.
3. **Take the structure, leave the brand.** This matters most for the 87 brand
   systems below. Borrow density, restraint and spacing. Never borrow a known
   product's colours, fonts or chrome to look established: that is the
   marketing equivalent of faking a logo, and `anti-ai-slop-checklist.md`
   flags it.

## Installing them

VibeKit's own `npx vibekit-framework init` installs `ui-ux-pro-max-skill` and
the Playwright MCP only (see `agent-tooling.md`). The rest are separate packs,
installed once per machine and then available to every project:

```bash
npx skills add emilkowalski/skills                  # design engineering judgement
npx skills add jakubkrehel/skills                   # the seven craft dimensions
npx skills add Jakubantalik/transitions.dev         # named CSS transitions
npx skills add Jakubantalik/Libraries.dev           # effects and component libraries
npx skills add benjitaylor/skills --skill stageshow # faux product UI and demos
npx skills add https://github.com/Leonxlnx/taste-skill --skill design-taste-frontend
npx skills add ihlamury/design-skills               # 87 brand systems, plus the craft set
```

All of them work with Claude Code, Cursor, Codex, Copilot and Gemini CLI. If a
skill named below is not installed, say so rather than guessing at its
behaviour, and either install it or do the job from
`design-style-guide.md` and `design-system-guide.md` directly.

## The first three to reach for

Most jobs are one of these, and they are the ones worth knowing by name.

| Skill | What it is | When |
|---|---|---|
| `design-taste-frontend` | The anti-slop builder, with `figma.com` and `x.ai` as the stated bar. Nine house rules and a finish gate that renders the page in a real browser at 1440, 1024, 768 and 390 before it will call the work done | Building or rescuing a landing page, a marketing site, a product page. The single strongest thing in the set |
| `better-interface` | One ranked report across accessibility, layout, writing, typography, colour, polish and motion | Reviewing a screen or a whole flow, when you want one list rather than seven |
| `emil-design-eng` | Design-engineering judgement on the invisible details: press and hover states, popover origin, tooltip timing, transitions versus keyframes, drag | Polishing a component, when no narrower skill fits |

**`design-taste-frontend` installs a `Stop` hook.** It runs on every agent stop
and does nothing unless the project has a `.taste-skill/build.json`, so it is
inert in a project that never used it. Worth knowing before it surprises you.

## Deciding how it should look, before anything is built

This step comes first. A project where every screen was designed on its own
reads as assembled, however good each screen is.

| The job | Skill |
|---|---|
| Pick a direction: styles, palettes, font pairings, product patterns | `ui-ux-pro-max` |
| Token architecture for a design system | `ui-ux-pro-max:design-system` |
| Brand voice and naming | `ui-ux-pro-max:brand` |
| Build a page to a taste standard and have it checked in a browser | `design-taste-frontend` |
| Aesthetic direction when the job is deciding how it should feel | `frontend-design` |
| Constraints pulled from one company's real interface | `dribbble-ui-skills`, then the brand list below |
| Harvest visual references in bulk | `dribbble-reference-harvester` |
| Rebuild a screen from a screenshot, pixel accurate | `redesign-from-image` (VibeKit's own, in `.claude/commands/`) |
| Name a look you can see but cannot describe | `animation-vocabulary` |

## Building the surface

| The job | Skill |
|---|---|
| Build from a Figma file or a design image using the project's own tokens | `build-design` |
| A faux product shot, or an animated demo with a cursor, for a hero or feature card | `stageshow` |
| Effects: glowing borders, AI thinking states, voice visualisers, gooey blobs | `libraries-dev` |
| Make a UI look like an agent is generating it | `transitions-ui-generation` |
| Charts, dashboards, stat tiles, any data visualisation | `dataviz` |
| Slides or a deck | `ui-ux-pro-max:slides` |
| A marketing banner | `ui-ux-pro-max:banner-design` |

## The seven craft dimensions

Each is one dimension done properly, and each will also review what exists. Use
the narrow one when you know what is wrong; use `better-interface` when you do
not.

| Dimension | Skill |
|---|---|
| Type scale, spacing, font features, wrapping, truncation, punctuation | `better-typography` |
| Palettes, semantic token names, format conversion, measured contrast | `better-colors` |
| Grouping, alignment, reading order, responsive structure, room for translation | `better-layout` |
| Radii, optical alignment, shadows, icon states | `better-ui` |
| Labels, errors, empty states, confirmations, voice | `better-writing`, `design:ux-copy` |
| Keyboard and focus, ARIA, accessible names, zoom, WCAG 2.2 | `better-accessibility`, `design:accessibility-review` |
| What should animate, with exact values | `better-motion` |

## Motion, in the order the decisions actually come

VibeKit's rule is Framer Motion by default, GSAP only for advanced marketing
scroll work. `master_prompt.md` holds the timings. These skills decide the
rest.

| The job | Skill |
|---|---|
| Build one animation from scratch, deciding in the right order | `animate` |
| Coordinate several things moving together: stagger, crossfade, hero entrance | `choreograph` |
| Ready-made CSS transitions for about 40 named patterns | `transitions-dev` |
| Tune what already animates against a motion-token scale | `transitions-polish` |
| Drag, swipe, sheets, pull-to-refresh, hold-to-confirm | `gestures` |
| It is janky, choppy, drops frames | `animation-performance` |
| Find places that should animate, and reject the ones that should not | `find-animation-opportunities` |
| Too much motion; make it feel faster by subtracting | `remove-animations` |
| Audit a whole codebase's motion and plan the fixes | `improve-animations` |
| Timelines and scroll-driven sequences | `gsap-core` |
| React Native and Expo motion, gestures, haptics | `animate-expo` |

## Making it survive contact with reality

| The job | Skill |
|---|---|
| Feed a component worst-case data and report everything that broke | `break-ui` |
| Find and fix every layout shift, with before and after | `fix-layout-shift` |
| Make a web app feel installed rather than browsed on a phone | `mobile-native` |
| Review built UI against the interface guidelines | `web-design-guidelines` |
| A real WCAG pass on a running page | `design:accessibility-review` |
| Drive a browser: click, fill, screenshot | `agent-browser`, or the Playwright MCP that `init` installs |
| Toasts, specifically | `ask-sonner` |
| Apple's physical motion and materials, for the web | `apple-design` |
| Structured critique of a screen | `design:design-critique` |
| Hand a design off to another developer | `design:design-handoff` |

## Next.js and React, which are not design but decide whether it ships

| The job | Skill |
|---|---|
| File conventions, RSC boundaries, async APIs, metadata, route handlers | `next-best-practices` |
| React and Next performance patterns from Vercel Engineering | `vercel-react-best-practices` |

## The 87 brand systems

One skill per company, each a set of hard constraints pulled from that
company's real interface: spacing, radii, type, colour, density. A **lookup**,
not eighty-seven decisions. Invoke as `<name>-ui-skills`, for example
`linear-ui-skills`.

**Dark mode** (26), the shelf for an operator tool or a developer product:

`ashby` `codeium` `convex` `descript` `framer` `ghost` `github` `gumroad`
`hugging-face` `launchdarkly` `linear` `liveblocks` `matter` `n26` `neon`
`obsidian` `plaid` `planetscale` `posthog` `railway` `resend` `rippling`
`robinhood` `spotify` `supabase` `webflow`

**Light mode** (61):

`airbnb` `airtable` `amplitude` `anthropic` `apple` `arc` `awwwards` `bear`
`beehiiv` `brex` `cal` `clerk` `coda` `convertkit` `copy-ai` `craft` `deel`
`discord` `dribbble` `figma` `front` `gusto` `intercom` `jasper` `lattice`
`lemonsqueezy` `loom` `loops` `mailchimp` `mem` `mercury` `miro` `mixpanel`
`mobbin` `monzo` `notion` `openai` `paddle` `pinterest` `pitch` `ramp`
`raycast` `readwise` `replit` `retool` `segment` `shopify` `shortcut` `slack`
`stripe` `substack` `superhuman` `things` `ticktick` `tldraw` `todoist`
`upstash` `vercel` `warp` `weights-biases` `wise`

### Which one, for which VibeKit surface

Not a rule, a starting point, and the reason each is here:

| Surface | Start from | Why |
|---|---|---|
| An internal tool or admin, dark | `linear` `vercel` `railway` `planetscale` | Dense operator tools that stay calm at high row counts |
| A customer dashboard | `stripe` `mercury` `ramp` `retool` | Figures and tables that read as trustworthy |
| A landing page | `figma` `vercel` `stripe` `openai` | Restraint, and a product shot carrying the page |
| Auth screens | `clerk` `stripe` `notion` | A single centred card, done to death and done well |
| A command palette or keyboard-first surface | `raycast` `arc` `superhuman` | Fast, nothing decorative |
| Pricing and billing | `stripe` `paddle` `lemonsqueezy` | Three tiers without looking like three tiers |
| Something with real craft to steal | `apple` `things` `craft` `bear` | Optical alignment and typographic care |
| A deliberately showy marketing page | `awwwards` | Only when the brief asks for it |

## What is not a design skill

Installed by the same packs, listed so nobody hunts for them: the `yt-*`,
`seo*` and `write-swift` families, `find-skills` and `token-diet`.
Ignore them here.
