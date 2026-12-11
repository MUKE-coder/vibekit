# VibeKit: Pre-Deploy Code Review Prompt

> **When to use:** Run this prompt in Claude Code as the FINAL task before deploying to production. It performs a senior-level audit covering performance, security, background tasks, and resource usage.

> **How to use:** Open Claude Code in your project root, paste the prompt below, and let it generate the review report. Address every Critical issue before deploying. Address High priority issues within the first week of launch.

---

## The Prompt: copy everything below

```
I need you to perform a comprehensive senior-level code review of my codebase.
Analyze the code thoroughly and identify issues in these critical areas.

## 1. HIGH CPU INTENSIVE TASKS & RESOURCE CONSUMPTION

Identify and flag:
- Synchronous blocking operations in request handlers
- Heavy computational tasks running in main threads
- Inefficient algorithms (O(n²) or worse when O(n log n) is possible)
- Expensive operations inside loops
- Recursive functions without memoization
- String concatenation in tight loops
- Large object serialization/deserialization in hot paths
- Regex operations that could cause catastrophic backtracking
- Missing pagination on large dataset operations
- Unoptimized image/file processing

### JS Bundle & Web Vitals (new):
- Eager imports of `@react-pdf/renderer`, `xlsx`, chart/editor/map libraries (should use `next/dynamic`)
- Missing `<Suspense>` boundaries around data-fetching sections (blocks page render)
- Missing `<ErrorBoundary>` wrappers on major page blocks (one crash kills the whole page)
- Images without `aspect-ratio` or explicit dimensions (causes CLS)
- CSS/JS animations on `top`/`left`/`width`/`height` instead of `transform`/`opacity` (causes layout thrashing)
- Missing `will-change: transform` on heavy animated elements (hero sections, viewport-filling animations)
- Large client component bundles that could be Server Components (check for unnecessary `"use client"`)
- CLS contributors: font swap without `size-adjust`, layout shifts from dynamic ads/content
- LCP contributors: hero image without `priority`, font without `preload: true`, client-side hero content

For each issue found:
- Show the problematic code (file path + line numbers)
- Explain the CPU impact
- Provide optimized alternative with code example
- Estimate performance improvement

## 2. PERFORMANCE BOTTLENECKS

### Database & Query Issues:
- N+1 query problems (missing eager loading, includes, or joins)
- SELECT * instead of specific columns
- Missing database indexes on frequently queried columns
- Queries inside loops
- Lack of query result caching (Redis `getCachedOrFetch` not used on hot API routes)
- Missing connection pooling
- Inefficient ORM usage
- Missing batch operations (bulk inserts/updates)
- Suboptimal transaction boundaries

### Redis Cache Audit:
- Hot API route GET handlers without `getCachedOrFetch()` wrapper
- POST/PATCH/DELETE handlers without `invalidateTag()` call
- Cache keys with no TTL or TTL too long (>5min for data, >1h for reference)
- Cache invalidation missing on related entities (e.g. updating invoice doesn't invalidate dashboard stats)
- Incorrect cache key patterns (missing user ID scope, leaking data across users)
- Over-cached data (sessions, raw file contents, real-time data)
- No cache warming strategy for critical dashboard queries
- Cache stampede risk on high-traffic endpoints (consider `Promise.all` deduplication)

### Logging & Monitoring:
- Excessive logging in production (debug/trace levels)
- Logging inside tight loops
- Synchronous logging blocking operations
- Large object logging without truncation
- Missing log levels configuration
- Unstructured logs that hinder parsing

### Memory Leaks & Inefficiencies:
- Global variables holding large datasets
- Event listeners not being cleaned up
- Circular references
- Large arrays/collections not being cleared
- Streams not being properly closed
- Cache without expiration/size limits

### Network & I/O:
- Missing connection timeouts
- No retry logic with exponential backoff
- Sequential API calls that could be parallel
- Missing response compression
- Unnecessary data transfer
- No request batching where applicable

For each bottleneck:
- Pinpoint exact location in code (file path + line numbers)
- Measure/estimate impact (latency, throughput, memory)
- Provide optimized solution with code
- Suggest monitoring/profiling approach

## 3. BACKGROUND TASKS, CRON JOBS & ASYNC OPERATIONS

Review and optimize:
- Job queues without proper error handling
- Missing job idempotency (jobs that can't safely retry)
- Lack of job timeouts
- No dead letter queues for failed jobs
- Cron jobs without distributed locking (race conditions in multi-instance deployments)
- Background tasks without progress tracking
- Missing graceful shutdown handling
- Inefficient batch processing (not chunking large datasets)
- Jobs running at inappropriate intervals
- Missing job monitoring and alerting
- Cron schedules that overlap or conflict
- Workers without concurrency limits
- Missing job prioritization

For each issue:
- Show problematic implementation
- Explain production risks
- Provide robust alternative
- Recommend job infrastructure (if applicable)

## 4. SECURITY VULNERABILITIES

### Input Validation & Injection:
- SQL injection vulnerabilities
- NoSQL injection possibilities
- Command injection risks
- XSS (Cross-Site Scripting) vulnerabilities
- Path traversal vulnerabilities
- Unvalidated redirects
- Missing input sanitization
- Insufficient data type validation

### Authentication & Authorization:
- Hardcoded credentials or API keys
- Weak password policies
- Missing rate limiting on auth endpoints
- Insecure session management
- Missing CSRF protection
- Inadequate authorization checks
- Privilege escalation possibilities
- Missing multi-factor authentication

### Data Protection:
- Sensitive data in logs
- Unencrypted sensitive data storage
- Insecure crypto usage (weak algorithms, hardcoded keys)
- Missing encryption in transit
- Exposed internal endpoints
- Verbose error messages exposing system info

### Dependencies & Configuration:
- Outdated dependencies with known CVEs
- Missing security headers
- Insecure CORS configuration
- Debug mode enabled in production
- Exposed environment variables
- Missing rate limiting
- Unprotected admin interfaces

### Environment Variables:
Run `node scripts/validate-env-example.mjs --strict` and report what it says. It
catches, among other things, a live secret committed to `.env.example` and a
secret on a `NEXT_PUBLIC_` name, which puts it in the browser bundle. Treat both
as Critical: the key has to be rotated, not just moved.

Then check by hand what it cannot:
- A non-`NEXT_PUBLIC_` variable read from a `"use client"` module. It inlines as
  `undefined` in the client bundle, so the feature silently never runs.
- A variable set in Vercel but absent from `.env.example`, which means the next
  developer's local build is broken and nothing says why.
- A fallback that papers over a missing variable (`process.env.X || "dev-key"`).
  In production that is a real request served with a fake credential. Fail closed
  and throw at startup instead.

### Other:
- Mass assignment vulnerabilities
- Insecure deserialization
- XML external entity (XXE) vulnerabilities
- Server-side request forgery (SSRF)
- Missing security updates

For each vulnerability:
- Classify severity (Critical, High, Medium, Low)
- Show vulnerable code (file path + line numbers)
- Explain exploitation scenario
- Provide secure implementation
- Reference OWASP guidelines if applicable

## 5. COPY INTEGRITY & DESIGN JUDGMENT

### Fabricated Claims (treat as Critical: this is a liability issue, not a style issue):

Scan every user-facing page, landing, pricing, marketing sections, emails, PDF templates, for quantitative or factual claims that were INVENTED rather than supplied by me. Flag each one:
- Conversion or performance metrics ("+47% conversion", "saves 12 hours a week", "3× more bookings")
- Social proof counts ("trusted by 50,000+ teams", "2M invoices processed")
- Benchmarks and comparisons ("10× faster", "99.99% uptime", "sub-50ms")
- Testimonials: invented quotes, names, roles, companies, or avatars
- Customer or partner logos I never named
- Pricing, plan limits, trial lengths, or money-back guarantees I never specified
- Awards, press mentions, funding, or compliance badges (SOC 2, HIPAA, GDPR)

These ship as factual claims by my business on the public web. Unlike a placeholder image, a fabricated statistic looks finished, so nobody catches it. For each one found, report the file path + line number and replace it with a visible placeholder (`—` plus a "metric to confirm" label) or remove the element. Do not substitute a different invented number.

### Default-Nav Prompt (judgment call: flag for a decision, do NOT auto-"fix"):

Look at the `<nav>` on the marketing pages. Does it match the generic AI-default shape: wordmark far left, 4–5 links centered, a single button far right, a hairline bottom border, sticky?

If yes, surface it as a question rather than a defect: *this is the shape every AI-generated site converges on: is it the deliberate choice here, or the default that got left in?* It is a perfectly good nav for many products. The point is that it should be chosen, not inherited. Note any product-specific reason to diverge (a search-first product, an app with a workspace switcher, a brand with a strong logotype that deserves more room).

### Transition & Motion Hygiene:
- Any className containing `transition-all`: replace with an explicit property list (`transition-[transform,border-color,box-shadow]`, `transition-colors`, `transition-opacity`)
- Interactive components missing any of the eight required states: default, hover, focus-visible, active, disabled, loading, error, success
- Missing `overflow-x: clip` on both `html` and `body`
- Grid tracks containing images declared as bare `1fr` instead of `minmax(0, 1fr)`

## OUTPUT FORMAT

Structure your review as:

1. **Executive Summary**: high-level findings count and severity
2. **Critical Issues**: must fix before production
   - Issue description
   - Code location
   - Risk/Impact
   - Fix with code example
3. **High Priority Issues**: significant impact (same format)
4. **Medium Priority Issues**: should address soon (same format)
5. **Recommendations**: best practices and optimizations
6. **Refactored Code Examples**: show before/after for major changes
7. **Performance Metrics**: expected improvements where measurable
8. **Security Checklist**: compliance items to verify

## CONTEXT

- Tech stack: Next.js 16, TypeScript, Prisma v7, Neon Postgres, Better Auth, React Query, Upstash Redis, Framer Motion, Tailwind v4, shadcn/ui
- Deployment: Vercel + Cloudflare DNS
- Read project-description.md for the app's specific scope, integrations, and expected load
- Read project-phases.md to understand what's been built

Be thorough, specific, and provide actionable fixes with file paths, line numbers, and full code examples.

After the review, write the findings to `pre-deploy-review-report.md` at the project root so I can address them iteratively.
```

---

## After the Review

1. Read `pre-deploy-review-report.md` carefully.
2. Address every **Critical** issue before deploying. No exceptions.
3. Address every **High Priority** issue within the first week of launch.
4. Schedule **Medium Priority** issues for the next iteration.
5. Re-run this prompt after each major feature addition or before each public release.

> Honest-copy and default-nav review checks adapted from [Hallmark](https://github.com/nutlope/hallmark) (MIT © 2026 Hallmark contributors).

---

*Part of the VibeKit Framework: github.com/MUKE-coder/vibekit*
