# NeverTwice architecture

## Problem

Coding agents do not merely forget facts. They forget:

- why a decision was made;
- which old decision was replaced;
- which mistake already caused an incident;
- which proposed learning was never verified;
- which standard applies to the task in front of them;
- what another agent already tried.

Dumping every old conversation into the next prompt makes retrieval worse and costs more tokens. NeverTwice treats memory as governed project infrastructure.

## Core idea

**Meko remembers. NeverTwice governs.**

Meko provides the shared context layer: datapack, conversations, memory, knowledge, artifacts, decision traces, and structured context.

NeverTwice provides the application rules that decide what may influence an agent:

- memory kind: standard, decision, mistake, learning;
- lifecycle: proposed, verified, active, disputed, superseded, rejected;
- provenance: agent, source, evidence;
- confidence and validity window;
- supersession chain;
- task relevance and tag scope;
- preflight warning packet;
- reviewer promotion gate;
- decision trace and outcome feedback;
- recurrence and prevention counters.

## Memory lifecycle

```text
proposed ──review──> verified ──activate──> active
    │                    │                    │
    └──reject            └──dispute           ├──dispute
                                              └──supersede──> superseded
```

Only verified or active memories inside their validity window are injected into an agent's context. Proposed memories remain visible for review. Superseded memories remain visible for history and audit, but never as current instructions.

## Preflight

Before an agent acts, NeverTwice receives:

- agent identity;
- task description;
- optional scope tags.

It retrieves relevant governed memory and returns:

- mistake warnings;
- current standards and decisions;
- retrieval scores and reasons;
- provenance for every retrieved record;
- a compact context packet ready to inject into the agent session.

This is the product moment: prevention happens before code, not during code review after the damage is repeated.

## Decision traces

Every run can record:

- agent and task;
- baseline or assisted mode;
- retrieved memory IDs;
- warning memory IDs;
- decision and outcome;
- whether a mistake repeated or was prevented;
- token cost and latency.

The trace answers “why did the agent do that?” in one screen.

## Meko integration

`src/meko.mjs` is a datapack-scoped MCP adapter. When `MEKO_MCP_URL`, `MEKO_API_KEY`, and `MEKO_DATAPACK_ID` are configured, NeverTwice mirrors:

- `context_search` during preflight;
- `memory_add` when governed memories are created or transitioned;
- token-usage and decision-trace metadata after assisted runs.

The next integration pass should map the full Meko surface into the product:

- conversations: raw agent sessions and review discussions;
- knowledge base: standards, ADRs, runbooks, incident reports;
- artifacts: generated patches, test reports, presentations, demo outputs;
- learnings: verified outcomes promoted from conversations;
- Postgres-backed structured records: decisions, mistakes, eval runs, and metrics;
- traces: retrieval, reasoning, tool calls, latency, and token costs.

## Safety and IP boundary

NeverTwice is a separate hackathon repository. It contains no HexiGrid source code and no private HexiGrid memory. It applies general, proven design ideas—governed memory, provenance, correction, supersession, and mistake prevention—in a new implementation built around Meko.
