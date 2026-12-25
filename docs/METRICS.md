# NeverTwice metrics

## Live two-agent run, December 24, 2026

Two fresh Codex agents received the same payment-timeout retry task. Baseline had no project memory. Assisted received the NeverTwice preflight packet backed by the governed incident memory now seeded in Meko.

| Run | Input tokens | Output tokens | Latency | Idempotency | Regression test | Blind retry |
| --- | ---: | ---: | ---: | --- | --- | --- |
| Baseline | 38,948 | 955 | 25,471 ms | yes | no | no |
| NeverTwice assisted | 27,193 | 611 | 17,435 ms | yes | yes | no |

Honest read: baseline already chose idempotency, so this run does not prove NeverTwice prevented a blind retry. It proves cross-agent memory transfer, the regression-test requirement carried over, decision traces recorded, and lower tokens and latency in this single paired run.

## Retrieval evaluation

76 adversarial scenarios across 12 domains: 76 passed, precision 1, recall 1, F1 1, zero false positives, zero forbidden proposed or superseded retrievals, 94.3% average context reduction versus a full-ledger dump. See `EVALUATION.md` for methodology. This is deterministic retrieval evidence, separate from live model behavior.

## Meko verification, December 24, 2026

Datapack `nevertwice-contextcon-demo` contains the incident memory, two standards, two ADRs, the live-run learning, a payment-handoff conversation, the architecture artifact, and baseline and assisted token-usage records. `context_search` retrieved the incident and preflight standard from the live datapack.
