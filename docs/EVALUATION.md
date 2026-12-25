# NeverTwice retrieval evaluation

Generated: 2026-12-25T01:17:29.944Z

## Methodology

Deterministic adversarial retrieval evaluation across 12 domains. Each domain has an active guardrail, an unverified proposed shortcut, and a superseded old rule. Six task phrasings per domain plus near-miss and no-match cases measure recall, precision, forbidden retrieval, context size, and local latency. Live model token savings are measured separately in provider runs.

## Summary

- Corpus memories: **36**
- Scenarios: **76**
- Passed: **76**
- Pass rate: **100%**
- Precision: **1**
- Recall: **1**
- F1: **1**
- False positives: **0**
- Forbidden proposed/superseded retrievals: **0**
- Average context reduction versus full-ledger dump: **94.3%**
- Average local preflight latency: **0.422 ms**
- p95 local preflight latency: **0.915 ms**

## Failures

| Scenario | Expected | Retrieved | Forbidden retrieved |
| --- | --- | --- | --- |
| none | — | — | — |

## Interpretation

The suite is designed to fail if NeverTwice injects unverified or superseded instructions, misses an active guardrail, or pulls a near-miss memory from another domain. Passing it does not replace live two-agent measurement; provider runs record actual decisions, outcomes, latency, and token usage separately.
