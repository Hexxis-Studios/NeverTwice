import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPreflight,
  createMemory,
  isMemoryUsable,
  supersedeMemory,
  transitionMemory
} from '../src/domain.mjs';
import { seedState } from '../src/seed.mjs';
import { MekoAdapter } from '../src/meko.mjs';

test('preflight warns a fresh agent about a known payment retry mistake', () => {
  const state = seedState();
  const preflight = buildPreflight(state.memories, {
    agent: 'fresh-agent',
    task: 'Add automatic retries to payment creation after timeouts',
    tags: ['payments', 'retry']
  });
  assert.equal(preflight.warnings[0].memoryId, 'mem_retry_mistake');
  assert.match(preflight.contextPacket, /idempotency key/);
});

test('proposed and superseded memories are not injected as current truth', () => {
  const state = seedState();
  const proposed = state.memories.find((memory) => memory.id === 'mem_proposed_queue');
  const superseded = state.memories.find((memory) => memory.id === 'mem_old_cache_rule');
  assert.equal(isMemoryUsable(proposed), false);
  assert.equal(isMemoryUsable(superseded), false);
});

test('reviewer can verify a proposed learning before agents use it', () => {
  const proposed = createMemory({ title: 'Use jitter', body: 'Add jitter to retries.', status: 'proposed' });
  const verified = transitionMemory(proposed, 'verified', 'review-agent');
  assert.equal(isMemoryUsable(verified), true);
  assert.match(verified.provenance.evidence, /verified by review-agent/);
});

test('supersession preserves history and activates the replacement', () => {
  const oldMemory = createMemory({
    id: 'old',
    kind: 'decision',
    status: 'active',
    title: 'Cache balances',
    body: 'Cache balances for five minutes.'
  });
  const { superseded, replacement } = supersedeMemory(oldMemory, {
    title: 'Read balances fresh',
    body: 'Read balances fresh after writes.'
  });
  assert.equal(superseded.status, 'superseded');
  assert.equal(superseded.supersededBy, replacement.id);
  assert.equal(replacement.supersedes, 'old');
  assert.equal(isMemoryUsable(replacement), true);
});

test('Meko adapter stays in local demo mode without credentials', async () => {
  const adapter = new MekoAdapter({});
  assert.equal(adapter.configured, false);
  assert.equal(adapter.status().mode, 'local-demo-mirror');
  const result = await adapter.searchContext('payment retries');
  assert.equal(result.skipped, true);
});

test('Meko adapter sends datapack-scoped MCP tool calls when configured', async () => {
  let request;
  const adapter = new MekoAdapter({
    MEKO_MCP_URL: 'https://example.invalid/mcp',
    MEKO_API_KEY: 'test-key',
    MEKO_DATAPACK_ID: 'datapack-123'
  }, async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return {
      ok: true,
      statusText: 'OK',
      json: async () => ({ result: { content: [] } })
    };
  });
  const result = await adapter.searchContext('payment retries');
  assert.equal(result.ok, true);
  assert.equal(request.body.method, 'tools/call');
  assert.equal(request.body.params.name, 'context_search');
  assert.equal(request.body.params.arguments.datapack_id, 'datapack-123');
});
