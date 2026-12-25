#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JsonStore } from './store.mjs';
import { MekoAdapter } from './meko.mjs';
import {
  addMemory,
  mekoSeedBundle,
  publicState,
  recordTrace,
  runPreflight,
  transition
} from './service.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const store = new JsonStore(process.env.NEVERTWICE_STATE ?? join(root, 'data', 'state.json'));
const meko = new MekoAdapter();

const tools = [
  {
    name: 'nevertwice_preflight',
    description: 'Retrieve governed project memory and mistake warnings before a coding agent acts.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string' },
        task: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } }
      },
      required: ['task']
    }
  },
  {
    name: 'nevertwice_propose_memory',
    description: 'Propose a standard, decision, mistake, or learning for reviewer verification.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['standard', 'decision', 'mistake', 'learning'] },
        title: { type: 'string' },
        body: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        agent: { type: 'string' },
        source: { type: 'string' },
        evidence: { type: 'string' }
      },
      required: ['title', 'body']
    }
  },
  {
    name: 'nevertwice_record_trace',
    description: 'Record what an agent retrieved, decided, and produced.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string' },
        task: { type: 'string' },
        decision: { type: 'string' },
        outcome: { type: 'string' },
        retrievedMemoryIds: { type: 'array', items: { type: 'string' } },
        warningMemoryIds: { type: 'array', items: { type: 'string' } },
        preventedMistake: { type: 'boolean' },
        repeatedMistake: { type: 'boolean' },
        tokens: { type: 'number' },
        latencyMs: { type: 'number' }
      },
      required: ['task', 'decision', 'outcome']
    }
  },
  {
    name: 'nevertwice_review_memory',
    description: 'Verify, activate, dispute, or reject a governed memory.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        status: { type: 'string', enum: ['verified', 'active', 'disputed', 'rejected'] },
        actor: { type: 'string' }
      },
      required: ['id', 'status']
    }
  },
  {
    name: 'nevertwice_status',
    description: 'Return project metrics, memories, traces, and Meko adapter status.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'nevertwice_meko_seed',
    description: 'Export the datapack seed bundle for Meko conversations, memories, knowledge, artifacts, and structured records.',
    inputSchema: { type: 'object', properties: {} }
  }
];

async function callTool(name, args = {}) {
  const state = await store.load();
  let result;
  if (name === 'nevertwice_preflight') {
    result = runPreflight(state, args);
    await store.save();
    await meko.searchContext(args.task).catch(() => null);
  } else if (name === 'nevertwice_propose_memory') {
    result = addMemory(state, { ...args, status: 'proposed' });
    await store.save();
    await meko.addMemory(result.memory).catch(() => null);
  } else if (name === 'nevertwice_record_trace') {
    result = recordTrace(state, args);
    await store.save();
    await meko.recordTrace(result).catch(() => null);
  } else if (name === 'nevertwice_review_memory') {
    result = transition(state, args.id, args.status, args.actor ?? 'mcp-reviewer');
    await store.save();
    await meko.addMemory(result).catch(() => null);
  } else if (name === 'nevertwice_status') {
    result = publicState(state, meko.status());
  } else if (name === 'nevertwice_meko_seed') {
    result = mekoSeedBundle(state);
  } else {
    throw new Error(`Unknown tool: ${name}`);
  }
  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    structuredContent: result
  };
}

function send(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of lines) {
  if (!line.trim()) continue;
  let request;
  try {
    request = JSON.parse(line);
    if (request.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: request.id,
        result: {
          protocolVersion: request.params?.protocolVersion ?? '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'nevertwice', version: '0.2.0' }
        }
      });
    } else if (request.method === 'notifications/initialized') {
      // No response for notifications.
    } else if (request.method === 'ping') {
      send({ jsonrpc: '2.0', id: request.id, result: {} });
    } else if (request.method === 'tools/list') {
      send({ jsonrpc: '2.0', id: request.id, result: { tools } });
    } else if (request.method === 'tools/call') {
      const result = await callTool(request.params.name, request.params.arguments ?? {});
      send({ jsonrpc: '2.0', id: request.id, result });
    } else if (request.id !== undefined) {
      send({
        jsonrpc: '2.0',
        id: request.id,
        error: { code: -32601, message: `Method not found: ${request.method}` }
      });
    }
  } catch (error) {
    send({
      jsonrpc: '2.0',
      id: request?.id ?? null,
      error: { code: -32603, message: error.message }
    });
  }
}
