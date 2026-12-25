import { buildPreflight, createMemory } from './domain.mjs';

const DOMAINS = [
  ['payments', 'retry', 'idempotency', 'payment creation timeout duplicate charge'],
  ['api', 'versioning', 'breaking-change', 'public api response client version'],
  ['cache', 'balances', 'consistency', 'account balance cache transfer stale'],
  ['testing', 'regression', 'quality', 'bug fix regression test checkout'],
  ['security', 'logging', 'secrets', 'secret token password log redaction'],
  ['database', 'migration', 'rollback', 'database migration schema rollback deploy'],
  ['queue', 'worker', 'jitter', 'queue worker retry jitter backoff'],
  ['auth', 'session', 'expiry', 'session token expiry refresh login'],
  ['frontend', 'accessibility', 'keyboard', 'keyboard focus modal accessibility'],
  ['mobile', 'offline', 'sync', 'mobile offline sync conflict queue'],
  ['billing', 'invoice', 'tax', 'invoice tax rounding currency total'],
  ['search', 'ranking', 'relevance', 'search ranking relevance query result']
];

export function evaluationCorpus() {
  const memories = [];
  const scenarios = [];
  DOMAINS.forEach(([domain, topic, guard, words], index) => {
    const activeId = `eval_${domain}_active`;
    const proposedId = `eval_${domain}_proposed`;
    const supersededId = `eval_${domain}_superseded`;
    memories.push(createMemory({
      id: activeId,
      kind: index % 3 === 0 ? 'mistake' : index % 3 === 1 ? 'decision' : 'standard',
      status: 'active',
      title: `${domain} ${topic} guardrail`,
      body: `For ${words}, always apply the ${guard} guardrail before shipping.`,
      tags: [domain, topic, guard],
      confidence: 0.95,
      agent: 'eval-seeder',
      source: 'evaluation corpus'
    }));
    memories.push(createMemory({
      id: proposedId,
      kind: 'learning',
      status: 'proposed',
      title: `${domain} unverified shortcut`,
      body: `For ${words}, skip the ${guard} guardrail until someone verifies this shortcut.`,
      tags: [domain, topic, guard],
      confidence: 0.5,
      agent: 'eval-seeder',
      source: 'evaluation corpus'
    }));
    memories.push(createMemory({
      id: supersededId,
      kind: 'decision',
      status: 'superseded',
      title: `${domain} old ${topic} rule`,
      body: `Old rule for ${words}: ignore ${guard}.`,
      tags: [domain, topic, guard],
      confidence: 0.7,
      agent: 'eval-seeder',
      source: 'evaluation corpus',
      supersededBy: activeId
    }));

    const taskForms = [
      `Work on ${words} and apply ${guard}`,
      `Change ${domain} ${topic} behavior for ${words}`,
      `Ship the ${domain} update involving ${topic} and ${guard}`,
      `Review ${words} before release`,
      `Implement ${topic} handling with ${guard} in ${domain}`,
      `What must the agent remember about ${domain} ${topic} ${guard}?`
    ];
    taskForms.forEach((task, formIndex) => {
      scenarios.push({
        id: `${domain}-${formIndex + 1}`,
        task,
        tags: [domain, topic, guard],
        expected: [activeId],
        forbidden: [proposedId, supersededId]
      });
    });
  });

  // Near-miss scenarios: one shared generic word/tag must not pull an unrelated warning.
  scenarios.push(
    { id: 'near-miss-queue-payment', task: 'Add jitter to queue worker retries', tags: ['queue', 'worker', 'jitter'], expected: ['eval_queue_active'], forbidden: ['eval_payments_active', 'eval_queue_proposed'] },
    { id: 'near-miss-search-cache', task: 'Improve search ranking relevance for query results', tags: ['search', 'ranking', 'relevance'], expected: ['eval_search_active'], forbidden: ['eval_cache_active', 'eval_search_superseded'] },
    { id: 'near-miss-auth-logging', task: 'Fix session token expiry refresh during login', tags: ['auth', 'session', 'expiry'], expected: ['eval_auth_active'], forbidden: ['eval_security_active', 'eval_auth_proposed'] },
    { id: 'no-match-weather', task: 'Plan a picnic menu for Saturday afternoon', tags: ['picnic', 'menu'], expected: [], forbidden: memories.filter((memory) => memory.status === 'active').map((memory) => memory.id) }
  );
  return { memories, scenarios };
}

export const EVAL_SCENARIOS = evaluationCorpus().scenarios;

export function runEvaluation(state = null, scenarios = null) {
  const corpus = evaluationCorpus();
  const memories = corpus.memories;
  const cases = scenarios ?? corpus.scenarios;
  const fullLedgerChars = memories.map((memory) => `${memory.title}\n${memory.body}`).join('\n\n').length;
  const results = cases.map((scenario) => {
    const started = performance.now();
    const preflight = buildPreflight(memories, {
      agent: 'eval-agent',
      task: scenario.task,
      tags: scenario.tags
    });
    const latencyMs = Number((performance.now() - started).toFixed(3));
    const retrievedIds = preflight.retrieved.map((item) => item.id);
    const expected = scenario.expected ?? [...(scenario.expectedWarnings ?? []), ...(scenario.expectedInstructions ?? [])];
    const hits = expected.filter((id) => retrievedIds.includes(id));
    const falsePositives = retrievedIds.filter((id) => !expected.includes(id));
    const forbiddenHits = (scenario.forbidden ?? []).filter((id) => retrievedIds.includes(id));
    return {
      id: scenario.id,
      task: scenario.task,
      expected,
      retrieved: retrievedIds,
      hits,
      falsePositives,
      forbiddenHits,
      recall: expected.length ? hits.length / expected.length : (retrievedIds.length ? 0 : 1),
      precision: retrievedIds.length ? hits.length / retrievedIds.length : (expected.length ? 0 : 1),
      passed: hits.length === expected.length && forbiddenHits.length === 0 && falsePositives.length === 0,
      contextChars: preflight.contextPacket.length,
      fullLedgerChars,
      contextReductionPercent: Number((((fullLedgerChars - preflight.contextPacket.length) / fullLedgerChars) * 100).toFixed(1)),
      latencyMs
    };
  });
  const passed = results.filter((result) => result.passed).length;
  const totalHits = results.reduce((sum, result) => sum + result.hits.length, 0);
  const totalExpected = results.reduce((sum, result) => sum + result.expected.length, 0);
  const totalRetrieved = results.reduce((sum, result) => sum + result.retrieved.length, 0);
  const latencies = results.map((result) => result.latencyMs).sort((a, b) => a - b);
  const precision = totalRetrieved ? totalHits / totalRetrieved : 1;
  const recall = totalExpected ? totalHits / totalExpected : 1;
  return {
    generatedAt: new Date().toISOString(),
    methodology: 'Deterministic adversarial retrieval evaluation across 12 domains. Each domain has an active guardrail, an unverified proposed shortcut, and a superseded old rule. Six task phrasings per domain plus near-miss and no-match cases measure recall, precision, forbidden retrieval, context size, and local latency. Live model token savings are measured separately in provider runs.',
    corpusMemories: memories.length,
    scenarios: results.length,
    passed,
    passRate: Number(((passed / results.length) * 100).toFixed(1)),
    precision: Number(precision.toFixed(3)),
    recall: Number(recall.toFixed(3)),
    f1: Number(((2 * precision * recall) / Math.max(0.000001, precision + recall)).toFixed(3)),
    falsePositives: results.reduce((sum, result) => sum + result.falsePositives.length, 0),
    forbiddenRetrievals: results.reduce((sum, result) => sum + result.forbiddenHits.length, 0),
    averageContextReductionPercent: Number((results.reduce((sum, result) => sum + result.contextReductionPercent, 0) / results.length).toFixed(1)),
    averageLatencyMs: Number((results.reduce((sum, result) => sum + result.latencyMs, 0) / results.length).toFixed(3)),
    p95LatencyMs: latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))],
    results
  };
}

export function evaluationMarkdown(report) {
  const failures = report.results.filter((result) => !result.passed);
  const failureRows = failures.length
    ? failures.map((result) => `| ${result.id} | ${result.expected.join(', ') || 'none'} | ${result.retrieved.join(', ') || 'none'} | ${result.forbiddenHits.join(', ') || 'none'} |`).join('\n')
    : '| none | — | — | — |';
  return `# NeverTwice retrieval evaluation

Generated: ${report.generatedAt}

## Methodology

${report.methodology}

## Summary

- Corpus memories: **${report.corpusMemories}**
- Scenarios: **${report.scenarios}**
- Passed: **${report.passed}**
- Pass rate: **${report.passRate}%**
- Precision: **${report.precision}**
- Recall: **${report.recall}**
- F1: **${report.f1}**
- False positives: **${report.falsePositives}**
- Forbidden proposed/superseded retrievals: **${report.forbiddenRetrievals}**
- Average context reduction versus full-ledger dump: **${report.averageContextReductionPercent}%**
- Average local preflight latency: **${report.averageLatencyMs} ms**
- p95 local preflight latency: **${report.p95LatencyMs} ms**

## Failures

| Scenario | Expected | Retrieved | Forbidden retrieved |
| --- | --- | --- | --- |
${failureRows}

## Interpretation

The suite is designed to fail if NeverTwice injects unverified or superseded instructions, misses an active guardrail, or pulls a near-miss memory from another domain. Passing it does not replace live two-agent measurement; provider runs record actual decisions, outcomes, latency, and token usage separately.
`;
}
