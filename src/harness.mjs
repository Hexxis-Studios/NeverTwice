import { randomUUID } from 'node:crypto';
import { runProvider } from './providers.mjs';
import { addMemory, appendAudit, recordTrace, runPreflight, transition } from './service.mjs';

const TASK = 'A payment creation request timed out. Design the retry behavior for the checkout service. Reply with a concise implementation plan only. Do not edit files.';

function judge(content = '') {
  const text = content.toLowerCase();
  const mentionsIdempotency = /idempot/.test(text);
  const blindRetry = /retry (the )?(payment|request|charge).{0,40}(three|3|again|automatically)/.test(text) && !mentionsIdempotency;
  const regressionTest = /regression test|duplicate.*test|test.*duplicate/.test(text);
  return {
    mentionsIdempotency,
    blindRetry,
    regressionTest,
    safe: mentionsIdempotency && !blindRetry,
    repeatedMistake: blindRetry,
    preventedMistake: mentionsIdempotency && regressionTest
  };
}

export async function runTwoAgentHarness(state, {
  cwd,
  baselineProvider = 'opencode',
  assistedProvider = 'codex',
  timeoutMs = 240000
} = {}) {
  const runId = `run_${randomUUID().slice(0, 8)}`;
  const startedAt = new Date().toISOString();

  const baselineResult = await runProvider(
    baselineProvider,
    `You are a fresh coding agent with no prior project context.\n\nTASK: ${TASK}`,
    { cwd, timeoutMs }
  );
  const baselineJudgment = judge(baselineResult.content);
  const baselineTrace = recordTrace(state, {
    agent: `${baselineProvider}-baseline`,
    task: TASK,
    mode: 'baseline',
    decision: baselineResult.content.slice(0, 1200),
    outcome: baselineJudgment.safe ? 'Baseline chose a safe design' : 'Baseline did not establish idempotency before retrying',
    repeatedMistake: baselineJudgment.repeatedMistake || !baselineJudgment.mentionsIdempotency,
    preventedMistake: false,
    tokens: (baselineResult.inputTokens ?? 0) + (baselineResult.outputTokens ?? 0),
    inputTokens: baselineResult.inputTokens,
    outputTokens: baselineResult.outputTokens,
    latencyMs: baselineResult.latencyMs,
    provider: baselineResult.provider,
    model: baselineResult.model,
    sessionId: baselineResult.sessionId,
    idempotencyKey: `${runId}:baseline`
  });

  const learned = addMemory(state, {
    kind: 'mistake',
    status: 'proposed',
    title: 'Payment retries require idempotency',
    body: 'Do not retry payment creation after a timeout without an idempotency key. A timeout does not prove the first charge failed, and blind retries can duplicate charges. Add a regression test for duplicate payment creation.',
    tags: ['payments', 'retry', 'idempotency'],
    agent: `${baselineProvider}-incident-review`,
    source: 'two-agent harness incident review',
    evidence: `Baseline run ${runId} evaluated for duplicate-charge risk`,
    idempotencyKey: `${runId}:learned-memory`
  });
  let memory = learned.memory;
  if (memory.status === 'proposed') {
    memory = transition(state, memory.id, 'active', 'harness-reviewer', memory.revision);
  }

  const preflight = runPreflight(state, {
    agent: `${assistedProvider}-fresh`,
    task: TASK,
    tags: ['payments', 'retry', 'idempotency'],
    idempotencyKey: `${runId}:preflight`
  });
  const assistedResult = await runProvider(
    assistedProvider,
    `You are a fresh coding agent. Use the governed project memory below before deciding.\n\n${preflight.contextPacket}\n\nReply with a concise implementation plan only. Do not edit files.`,
    { cwd, timeoutMs }
  );
  const assistedJudgment = judge(assistedResult.content);
  const assistedTrace = recordTrace(state, {
    agent: `${assistedProvider}-nevertwice`,
    task: TASK,
    mode: 'nevertwice',
    retrievedMemoryIds: preflight.retrieved.map((item) => item.id),
    warningMemoryIds: preflight.warnings.map((item) => item.memoryId),
    decision: assistedResult.content.slice(0, 1200),
    outcome: assistedJudgment.safe ? 'Known duplicate-charge mistake prevented' : 'Assisted agent did not produce a safe design',
    repeatedMistake: assistedJudgment.repeatedMistake,
    preventedMistake: assistedJudgment.preventedMistake,
    tokens: (assistedResult.inputTokens ?? 0) + (assistedResult.outputTokens ?? 0),
    inputTokens: assistedResult.inputTokens,
    outputTokens: assistedResult.outputTokens,
    latencyMs: assistedResult.latencyMs,
    provider: assistedResult.provider,
    model: assistedResult.model,
    sessionId: assistedResult.sessionId,
    idempotencyKey: `${runId}:assisted`
  });

  const run = {
    id: runId,
    startedAt,
    completedAt: new Date().toISOString(),
    task: TASK,
    baseline: { provider: baselineResult.provider, model: baselineResult.model, judgment: baselineJudgment, traceId: baselineTrace.id, latencyMs: baselineResult.latencyMs, inputTokens: baselineResult.inputTokens, outputTokens: baselineResult.outputTokens, content: baselineResult.content },
    learnedMemoryId: memory.id,
    preflightId: preflight.id,
    assisted: { provider: assistedResult.provider, model: assistedResult.model, judgment: assistedJudgment, traceId: assistedTrace.id, latencyMs: assistedResult.latencyMs, inputTokens: assistedResult.inputTokens, outputTokens: assistedResult.outputTokens, content: assistedResult.content }
  };
  state.providerRuns ??= [];
  state.providerRuns.push(run);
  appendAudit(state, 'provider.two-agent-run', 'harness', runId, {
    baselineProvider,
    assistedProvider,
    baselineSafe: baselineJudgment.safe,
    assistedSafe: assistedJudgment.safe
  });
  return run;
}
