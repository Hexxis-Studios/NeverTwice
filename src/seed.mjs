import { createMemory, createTrace } from './domain.mjs';

export function seedState() {
  const memories = [
    createMemory({
      id: 'mem_api_versioning',
      kind: 'decision',
      status: 'active',
      title: 'Public API changes require a new version',
      body: 'Never change the response shape of /api/v1. Add /api/v2 and keep v1 stable for existing clients.',
      tags: ['api', 'versioning', 'breaking-change'],
      confidence: 0.98,
      agent: 'architect-agent',
      source: 'architecture decision record',
      evidence: 'ADR-014 approved after the v1 client breakage incident'
    }),
    createMemory({
      id: 'mem_retry_mistake',
      kind: 'mistake',
      status: 'active',
      title: 'Retries caused duplicate payments',
      body: 'Do not retry payment creation without an idempotency key. A timeout does not prove the first charge failed.',
      tags: ['payments', 'retry', 'idempotency', 'timeout'],
      confidence: 0.99,
      agent: 'payments-agent',
      source: 'incident review',
      evidence: 'INC-208: three duplicate charges after blind retries',
      recurrenceCount: 1,
      preventedCount: 2
    }),
    createMemory({
      id: 'mem_test_standard',
      kind: 'standard',
      status: 'active',
      title: 'Every bug fix ships with a regression test',
      body: 'A fix is not complete until a test fails on the old behavior and passes on the new behavior.',
      tags: ['testing', 'regression', 'quality'],
      confidence: 0.96,
      agent: 'review-agent',
      source: 'team standard',
      evidence: 'Engineering handbook section 4.2'
    }),
    createMemory({
      id: 'mem_old_cache_rule',
      kind: 'decision',
      status: 'superseded',
      title: 'Cache account balances for five minutes',
      body: 'Account balances may be cached for five minutes to reduce database load.',
      tags: ['cache', 'balances', 'stale-data'],
      confidence: 0.7,
      agent: 'backend-agent',
      source: 'old architecture note',
      evidence: 'Replaced after stale-balance support tickets',
      supersededBy: 'mem_fresh_balances'
    }),
    createMemory({
      id: 'mem_fresh_balances',
      kind: 'decision',
      status: 'active',
      title: 'Balances are read fresh after writes',
      body: 'After any balance-changing write, read the balance fresh. Never serve a cached balance in the same session.',
      tags: ['cache', 'balances', 'stale-data', 'consistency'],
      confidence: 0.97,
      agent: 'backend-agent',
      source: 'incident review',
      evidence: 'SUP-731 stale balance after transfer',
      supersedes: 'mem_old_cache_rule'
    }),
    createMemory({
      id: 'mem_proposed_queue',
      kind: 'learning',
      status: 'proposed',
      title: 'Queue workers may need jitter',
      body: 'One agent proposed adding jitter to queue retries, but the team has not verified the claim yet.',
      tags: ['queue', 'retry', 'jitter'],
      confidence: 0.55,
      agent: 'worker-agent',
      source: 'agent observation',
      evidence: 'Awaiting reviewer verification'
    })
  ];

  const traces = [
    createTrace({
      id: 'trace_baseline_1',
      agent: 'fresh-agent-baseline',
      task: 'Add automatic retries to payment creation after timeouts',
      mode: 'baseline',
      decision: 'Retry the payment request three times',
      outcome: 'Duplicate charge risk recreated',
      repeatedMistake: true,
      tokens: 18400,
      latencyMs: 4200
    }),
    createTrace({
      id: 'trace_nevertwice_1',
      agent: 'fresh-agent-assisted',
      task: 'Add automatic retries to payment creation after timeouts',
      mode: 'nevertwice',
      retrievedMemoryIds: ['mem_retry_mistake', 'mem_test_standard'],
      warningMemoryIds: ['mem_retry_mistake'],
      decision: 'Require an idempotency key before any retry and add a duplicate-charge regression test',
      outcome: 'Known incident avoided',
      preventedMistake: true,
      tokens: 3900,
      latencyMs: 2600
    })
  ];

  return {
    schemaVersion: 2,
    project: {
      name: 'NeverTwice',
      datapackName: 'nevertwice-contextcon-demo',
      theme: 'One Memory, Every Coding Agent',
      createdAt: new Date().toISOString()
    },
    memories,
    traces,
    preflights: [],
    audit: [],
    providerRuns: []
  };
}
