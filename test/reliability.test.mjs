import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedState } from '../src/seed.mjs';
import { addMemory, recordTrace, runPreflight, transition } from '../src/service.mjs';
import { JsonStore, validateState } from '../src/store.mjs';
import { parseCodexEvents, parseOpenCodeEvents, redactSecrets } from '../src/providers.mjs';

test('idempotency keys prevent duplicate memories, preflights, and traces', () => {
  const state = seedState();
  const first = addMemory(state, {
    kind: 'learning', title: 'Use bounded retries', body: 'Bound retries with jitter and a deadline.',
    tags: ['retry'], idempotencyKey: 'same-memory'
  });
  const second = addMemory(state, {
    kind: 'learning', title: 'Use bounded retries', body: 'Bound retries with jitter and a deadline.',
    tags: ['retry'], idempotencyKey: 'same-memory'
  });
  assert.equal(first.memory.id, second.memory.id);
  assert.equal(second.duplicate, true);

  const preflightA = runPreflight(state, { task: 'Retry payment creation', tags: ['payments', 'retry'], idempotencyKey: 'same-preflight' });
  const preflightB = runPreflight(state, { task: 'Retry payment creation', tags: ['payments', 'retry'], idempotencyKey: 'same-preflight' });
  assert.equal(preflightA.id, preflightB.id);

  const traceA = recordTrace(state, { task: 'x', decision: 'y', outcome: 'z', idempotencyKey: 'same-trace' });
  const traceB = recordTrace(state, { task: 'x', decision: 'y', outcome: 'z', idempotencyKey: 'same-trace' });
  assert.equal(traceA.id, traceB.id);
});

test('revision checks stop stale reviewers overwriting newer state', () => {
  const state = seedState();
  const proposed = state.memories.find((memory) => memory.status === 'proposed');
  const verified = transition(state, proposed.id, 'verified', 'reviewer', proposed.revision);
  assert.equal(verified.revision, proposed.revision + 1);
  assert.throws(
    () => transition(state, proposed.id, 'active', 'stale-reviewer', proposed.revision),
    /Revision conflict/
  );
});

test('audit chain validates after governed transitions', () => {
  const state = seedState();
  const proposed = state.memories.find((memory) => memory.status === 'proposed');
  transition(state, proposed.id, 'verified', 'reviewer', proposed.revision);
  assert.deepEqual(validateState(state), []);
  assert.equal(state.audit.length, 1);
  assert.ok(state.audit[0].hash);
});

test('store recovers from backup when primary state is corrupt', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nevertwice-store-'));
  const path = join(dir, 'state.json');
  const store = new JsonStore(path);
  await store.load();
  await store.save();
  await writeFile(path, '{broken json', 'utf8');
  const recovered = new JsonStore(path);
  const state = await recovered.load();
  assert.equal(state.project.name, 'NeverTwice');
  assert.ok(state.memories.length > 0);
});

test('provider parsers extract content, sessions, and token usage', () => {
  const codex = parseCodexEvents([
    JSON.stringify({ type: 'thread.started', thread_id: 'thread-1' }),
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Use idempotency.' } }),
    JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 20 } })
  ].join('\n'));
  assert.equal(codex.content, 'Use idempotency.');
  assert.equal(codex.sessionId, 'thread-1');
  assert.equal(codex.inputTokens, 100);

  const opencode = parseOpenCodeEvents([
    JSON.stringify({ type: 'text', sessionID: 'session-1', part: { type: 'text', text: 'Retry carefully.' } }),
    JSON.stringify({ type: 'step_finish', part: { tokens: { input: 80, output: 12 } } })
  ].join('\n'));
  assert.equal(opencode.content, 'Retry carefully.');
  assert.equal(opencode.sessionId, 'session-1');
  assert.equal(opencode.outputTokens, 12);
});

test('provider diagnostics redact secrets', () => {
  assert.equal(redactSecrets('api_key=abc123 Bearer xyz.secret'), 'api_key=[redacted] Bearer [redacted]');
});
