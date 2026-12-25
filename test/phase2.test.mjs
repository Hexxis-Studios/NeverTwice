import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedState } from '../src/seed.mjs';
import { runEvaluation } from '../src/eval.mjs';
import { importMarkdown, mekoSeedBundle } from '../src/service.mjs';
import { createMemory, detectConflicts } from '../src/domain.mjs';

test('evaluation passes retrieval and governance exclusion scenarios', () => {
  const report = runEvaluation(seedState());
  assert.equal(report.scenarios, 76);
  assert.equal(report.passed, 76);
  assert.equal(report.forbiddenRetrievals, 0);
  assert.equal(report.recall, 1);
  assert.equal(report.precision, 1);
});

test('markdown import creates a proposed governed memory', () => {
  const state = seedState();
  const { memory } = importMarkdown(state, `# Never log secrets
Kind: standard
Tags: security, logging

Never write API keys, passwords, or session tokens to logs.`, { agent: 'security-agent' });
  assert.equal(memory.title, 'Never log secrets');
  assert.equal(memory.kind, 'standard');
  assert.equal(memory.status, 'proposed');
  assert.deepEqual(memory.tags, ['security', 'logging']);
});

test('conflict detection flags an opposite balance-cache instruction', () => {
  const state = seedState();
  const candidate = createMemory({
    kind: 'decision',
    status: 'proposed',
    title: 'Cache balances after writes',
    body: 'Cache account balances for five minutes after writes to reduce database load.',
    tags: ['cache', 'balances']
  });
  const conflicts = detectConflicts(candidate, state.memories);
  assert.ok(conflicts.some((conflict) => conflict.memoryId === 'mem_fresh_balances'));
});

test('Meko seed bundle maps memories, conversations, knowledge, and structured records', () => {
  const bundle = mekoSeedBundle(seedState());
  assert.equal(bundle.format, 'nevertwice-meko-seed-v1');
  assert.equal(bundle.memories.length, 6);
  assert.equal(bundle.conversations.length, 2);
  assert.ok(bundle.knowledge.length >= 3);
  assert.equal(bundle.structuredRecords.mistakes.length, 1);
});

test('MCP server lists tools and runs preflight', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nevertwice-mcp-'));
  const child = spawn(process.execPath, ['src/mcp-server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, NEVERTWICE_STATE: join(dir, 'state.json') },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const responses = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    for (const line of chunk.trim().split('\n').filter(Boolean)) responses.push(JSON.parse(line));
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })}\n`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
  child.stdin.write(`${JSON.stringify({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'nevertwice_preflight',
      arguments: { agent: 'mcp-agent', task: 'Retry payment creation after timeouts', tags: ['payments', 'retry'] }
    }
  })}\n`);
  child.stdin.end();
  await new Promise((resolve, reject) => {
    child.on('exit', resolve);
    child.on('error', reject);
  });
  assert.equal(responses[0].result.serverInfo.name, 'nevertwice');
  assert.ok(responses[1].result.tools.some((tool) => tool.name === 'nevertwice_preflight'));
  assert.match(responses[2].result.content[0].text, /mem_retry_mistake/);
});
