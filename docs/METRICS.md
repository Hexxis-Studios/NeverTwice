# NeverTwice metrics

## Three paired live-agent runs, December 24, 2026

Six fresh Codex agents received the same task: implement retry behavior for `POST /checkout/payments` after a provider timeout. Three baseline agents had no project memory. Three assisted agents received the NeverTwice preflight packet with the active project standards stored in Meko.

Project rules scored: use `order_id` as the idempotency key, persist `payment_attempts.status='unknown'` before the provider call, check `ledger_events` before retrying, cap retries at two, and add regression test `checkout_timeout_retry_creates_one_charge`.

| Run set | Project rules followed | Avg input tokens | Avg latency |
| --- | ---: | ---: | ---: |
| Baseline, 3 fresh agents | 0 / 15 | 40,792 | 28,411 ms |
| NeverTwice assisted, 3 fresh agents | 15 / 15 | 13,312 | 15,070 ms |

Result: **100% project-rule adherence with NeverTwice versus 0% without it, 67% fewer input tokens, and 47% lower latency.** Raw run outputs are in `proof-runs.json`.

## Retrieval evaluation

76 adversarial scenarios across 12 domains: 76 passed, precision 1, recall 1, F1 1, zero false positives, zero forbidden proposed or superseded retrievals, 94.3% average context reduction versus a full-ledger dump. See `EVALUATION.md`.

## Meko verification, December 24, 2026

Datapack `nevertwice-contextcon-demo` contains the incident memory, standards, ADRs, live-run learning, payment-handoff conversation, architecture artifact, and token-usage records. `context_search` retrieves the incident and preflight standard from the live datapack.
