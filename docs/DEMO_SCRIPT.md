# NeverTwice demo script

Target length: under five minutes.

## 0:00–0:35 — The problem

“Every coding agent starts from zero. The standards are in one rules file, the architecture decision is in an old chat, and the incident that already hurt production is in somebody else's session. So the next agent repeats it.”

Show the NeverTwice hero and the payment retry task.

## 0:35–1:20 — Agent A learns the hard way

Show the incident memory:

- Agent A added blind payment retries.
- A timeout did not mean the charge failed.
- Three duplicate charges followed.
- The incident became a governed mistake memory with provenance and evidence.

## 1:20–2:10 — Baseline Agent B repeats it

Run the baseline side of the demo.

Agent B starts fresh, receives “add automatic retries to payment creation after timeouts,” and decides to retry three times. The known incident is recreated.

## 2:10–3:20 — NeverTwice preflight

Run the assisted side.

Before Agent B writes code, NeverTwice searches the Meko datapack, retrieves the duplicate-payment warning and regression-test standard, and injects a compact context packet.

Agent B changes its decision:

> Require an idempotency key before retrying and add a regression test.

## 3:20–4:05 — Governance

Show the memory ledger:

- proposed learning not injected until verified;
- superseded cache rule preserved for history but excluded from current truth;
- active replacement read fresh after writes;
- provenance, confidence, and prevention counters on every record.

## 4:05–4:40 — Trace and metrics

Show the decision trace:

- task;
- retrieved memories;
- warning;
- decision;
- outcome;
- tokens and latency.

Show baseline versus assisted metrics: repeated mistakes, prevented mistakes, and token reduction.

## 4:40–5:00 — Close

“Meko gives every agent the same memory. NeverTwice makes that memory trustworthy enough to act on. One agent learns. Every agent benefits. No mistake happens twice.”
