# Design and reliability audit

Daymien authorized a read-only review of HexiGrid source on December 24, 2026 so NeverTwice could learn from proven patterns without copying HexiGrid code, UI assets, or private memory into the hackathon submission.

## UI patterns to apply

- App shell first, landing page second: persistent sidebar, workspace identity, primary navigation, main content, inspector/detail surfaces.
- Familiar product areas: overview, active work, agents/connections, memory, review, traces/activity, evaluation, settings.
- Dense but readable panels: health rows, status badges, recent activity, shortcuts, tables/lists, filters, search.
- State is always visible: connected, degraded, proposed, active, disputed, superseded, prevented, repeated.
- Mobile keeps the same product model with compact navigation instead of a separate marketing page.
- Every important action has a receipt: preflight, review transition, trace, provider run, evaluation.

## Memory reliability patterns to apply

- Hybrid retrieval discipline: lexical relevance first, scope/tag gates, validity windows, confidence, recency, and bounded context budgets.
- Proposed memory is quarantined until review.
- Superseded and disputed records remain auditable but are not injected as current truth.
- Duplicate and conflict suggestions are surfaced before promotion.
- Idempotency keys prevent duplicate proposals/traces from retries.
- Revisions and audit events make state transitions inspectable.
- Mistake warnings are bounded, scoped, and evidence-backed.
- Retrieval quality is measured with recall, precision, forbidden retrievals, latency, and context size, not a handful of happy-path demos.

## Provider connection patterns to apply

- Detect installed CLI, version, authentication state, and available model separately.
- Spawn provider CLIs without a shell, with stdin prompts, timeouts, output caps, and structured JSON parsing.
- Distinguish authentication failure, quota/rate limit, timeout, unavailable model, and ordinary provider failure.
- Never switch to a paid model silently.
- Keep provider credentials in the provider's own store; NeverTwice records only status and run receipts.
- Codex route: ChatGPT login status plus `codex exec --json --sandbox read-only --skip-git-repo-check`.
- OpenCode route: auth inventory plus `opencode run --model ... --format json`, with free contributor model preferred for Serenity's route.

## Boundary

NeverTwice remains a separate implementation. The audit informs product structure and reliability requirements; it does not import HexiGrid source or private data.
