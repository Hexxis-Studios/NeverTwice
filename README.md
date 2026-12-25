# NeverTwice

**One memory, every coding agent.**

NeverTwice is a governed shared-memory and mistake-prevention layer for coding agents. It was built new for **ContextCon: Remember Everything**, with **Meko by YugabyteDB** as the context layer.

Most coding agents start every session from zero. Standards live in drifting rules files, architecture decisions disappear into old chats, and a fresh agent can repeat an incident another agent already caused and fixed.

NeverTwice changes the order of work:

1. An agent learns a decision, standard, or mistake.
2. The learning enters a governed memory ledger with provenance, confidence, validity, and lifecycle status.
3. A reviewer verifies or supersedes it.
4. The next agent runs **preflight** before acting.
5. NeverTwice retrieves the relevant current memory from the Meko datapack and warns the agent about known mistakes.
6. The agent leaves a decision trace showing what it retrieved, what it decided, and what happened.

## Demo story

Agent A previously added blind payment retries and caused duplicate charges. The incident became an active mistake memory:

> Do not retry payment creation without an idempotency key. A timeout does not prove the first charge failed.

Agent B starts fresh and receives the same task. Without shared memory, it retries three times and repeats the incident. With NeverTwice + Meko, preflight retrieves the warning before code is written. Agent B requires an idempotency key, adds a regression test, and records a trace explaining the decision.

## What is implemented

- Governed memory records: standards, decisions, mistakes, and learnings
- Lifecycle states: proposed, verified, active, disputed, superseded, rejected
- Provenance, confidence, validity windows, and supersession history
- Mistake ledger with recurrence and prevention counters
- Relevance-ranked preflight context packets
- Proposed and superseded memories excluded from current-truth injection
- Decision traces with retrieved memory, warnings, outcome, latency, and token cost
- Baseline versus assisted metrics
- Familiar app workspace with sidebar navigation, overview health, run lab, memory browser/inspector, review queue, decision traces, connections, and evaluation
- Real Codex and OpenCode provider detection and read-only two-agent harness
- BM25-style retrieval with stemming, scope/tag gates, context budgets, dedupe, and validity checks
- Idempotency keys, revision conflicts, hash-chained audit events, state validation, backup recovery, provider timeouts/output caps, and secret redaction
- Agent-facing CLI for preflight, learning, review, traces, import, evaluation, and Meko seed export
- NeverTwice MCP server with preflight, propose-memory, record-trace, review, status, and seed-export tools
- Markdown import for standards, decisions, and incident notes
- Conflict detection for proposed memories that contradict active instructions
- Review actions in the dashboard
- Deterministic retrieval evaluation with governance-exclusion checks
- Meko seed bundle mapping conversations, memories, knowledge, artifacts, and structured records
- Meko MCP adapter for datapack-scoped `context_search`, `memory_add`, and token-usage trace mirroring
- Local demo mirror when Meko credentials are not configured
- Zero runtime dependencies; Node.js 20+ only

## Run locally

```bash
npm test
npm start
```

Open <http://localhost:4177>.

Run the terminal preflight demo:

```bash
npm run demo
```

Use the agent CLI:

```bash
npm run cli -- preflight \
  --agent codex \
  --task "Add automatic retries to payment creation after timeouts" \
  --tags payments,retry,idempotency

npm run cli -- learn \
  --kind mistake \
  --title "Retries caused duplicate payments" \
  --body "Do not retry payment creation without an idempotency key." \
  --tags payments,retry,idempotency

npm run eval
npm run cli -- export-meko --out meko-seed.json
```

Run NeverTwice as an MCP server for a coding agent:

```bash
npm run mcp
```

Tools exposed: `nevertwice_preflight`, `nevertwice_propose_memory`, `nevertwice_record_trace`, `nevertwice_review_memory`, `nevertwice_status`, and `nevertwice_meko_seed`.

## Connect Meko

Create a Meko account and project datapack for the hackathon, then set:

```bash
MEKO_MCP_URL="https://your-meko-mcp-endpoint"
MEKO_API_KEY="your-api-key"
MEKO_DATAPACK_ID="your-datapack-id"
npm start
```

Never commit the API key or datapack credentials. `.env.example` documents the expected variables without values.

When configured, NeverTwice mirrors context operations to Meko. The local ledger remains the governance and demo layer; Meko is the shared context engine behind it.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/state` | Project, Meko status, metrics, memories, traces |
| `POST` | `/api/preflight` | Build a context packet for an agent task |
| `POST` | `/api/memories` | Propose or create a governed memory |
| `POST` | `/api/memories/:id/transition` | Verify, activate, dispute, reject, or supersede status |
| `POST` | `/api/memories/:id/supersede` | Replace a memory while preserving history |
| `POST` | `/api/traces` | Record an agent decision trace |
| `POST` | `/api/demo/run` | Run baseline versus NeverTwice demo |
| `POST` | `/api/import-markdown` | Import a standard, decision, or incident note |
| `GET` | `/api/eval` | Run deterministic retrieval evaluation |
| `GET` | `/api/meko-seed` | Export the Meko datapack seed bundle |
| `POST` | `/api/reset` | Reset seeded demo data |

Example preflight:

```bash
curl -X POST http://localhost:4177/api/preflight \
  -H 'content-type: application/json' \
  -d '{
    "agent": "fresh-coding-agent",
    "task": "Add automatic retries to payment creation after timeouts",
    "tags": ["payments", "retry", "idempotency"]
  }'
```

## Architecture

```text
Coding agents
  Codex · Claude Code · OpenCode · Cursor · any MCP client
        │
        ▼
NeverTwice
  preflight · governance · mistake ledger · review gate · traces · metrics
        │
        ▼
Meko datapack
  conversations · memory · knowledge · artifacts · decision traces
        │
        ▼
YugabyteDB context infrastructure
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md), and [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md).

## ContextCon theme

**Theme 1: One Memory, Every Coding Agent**

NeverTwice addresses the brief by codifying project standards and decisions in one datapack, connecting multiple coding agents to the same context, showing a lesson learned by one agent being followed by another, and measuring repeated mistakes and token use before and after.

## Status

This repository is the new hackathon build. It does not contain HexiGrid code or private HexiGrid memory. The design applies proven ideas about governed memory, provenance, correction, and mistake prevention in a separate, focused product built around Meko.
