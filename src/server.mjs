import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPreflight, createTrace, summarizeMetrics } from './domain.mjs';
import { JsonStore } from './store.mjs';
import { MekoAdapter } from './meko.mjs';
import {
  addMemory,
  importMarkdown,
  mekoSeedBundle,
  publicState,
  recordTrace,
  runPreflight,
  supersede,
  transition
} from './service.mjs';
import { runEvaluation } from './eval.mjs';
import { providerStatus } from './providers.mjs';
import { runTwoAgentHarness } from './harness.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const publicDir = join(root, 'public');
const store = new JsonStore(join(root, 'data', 'state.json'));
const meko = new MekoAdapter();
const port = Number(process.env.PORT ?? 4177);

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

async function readJson(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 1_000_000) throw new Error('Request body exceeds the 1 MB limit.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload, null, 2));
}

async function mirror(operation) {
  try {
    return await operation();
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

async function handleApi(request, response, url) {
  const state = await store.load();

  if (request.method === 'GET' && url.pathname === '/api/state') {
    return sendJson(response, 200, publicState(state, meko.status()));
  }

  if (request.method === 'GET' && url.pathname === '/api/eval') {
    return sendJson(response, 200, runEvaluation(state));
  }

  if (request.method === 'GET' && url.pathname === '/api/meko-seed') {
    return sendJson(response, 200, mekoSeedBundle(state));
  }

  if (request.method === 'GET' && url.pathname === '/api/connections') {
    return sendJson(response, 200, await providerStatus());
  }

  if (request.method === 'POST' && url.pathname === '/api/harness/two-agent') {
    const body = await readJson(request);
    const run = await runTwoAgentHarness(state, {
      cwd: root,
      baselineProvider: body.baselineProvider ?? 'opencode',
      assistedProvider: body.assistedProvider ?? 'codex'
    });
    await store.save();
    return sendJson(response, 200, { run });
  }

  if (request.method === 'POST' && url.pathname === '/api/preflight') {
    const body = await readJson(request);
    const preflight = runPreflight(state, body);
    await store.save();
    const mekoSearch = await mirror(() => meko.searchContext(body.task ?? ''));
    return sendJson(response, 200, { preflight, mekoSearch });
  }

  if (request.method === 'POST' && url.pathname === '/api/memories') {
    const body = await readJson(request);
    const { memory, conflicts } = addMemory(state, body);
    await store.save();
    const mekoMirror = await mirror(() => meko.addMemory(memory));
    return sendJson(response, 201, { memory, conflicts, mekoMirror });
  }

  if (request.method === 'POST' && url.pathname === '/api/import-markdown') {
    const body = await readJson(request);
    const { memory, conflicts } = importMarkdown(state, body.markdown ?? '', body);
    await store.save();
    const mekoMirror = await mirror(() => meko.addMemory(memory));
    return sendJson(response, 201, { memory, conflicts, mekoMirror });
  }

  const transitionMatch = url.pathname.match(/^\/api\/memories\/([^/]+)\/transition$/);
  if (request.method === 'POST' && transitionMatch) {
    const body = await readJson(request);
    try {
      const memory = transition(state, transitionMatch[1], body.status, body.actor, body.expectedRevision ?? null);
      await store.save();
      const mekoMirror = await mirror(() => meko.addMemory(memory));
      return sendJson(response, 200, { memory, mekoMirror });
    } catch (error) {
      return sendJson(response, 404, { error: error.message });
    }
  }

  const supersedeMatch = url.pathname.match(/^\/api\/memories\/([^/]+)\/supersede$/);
  if (request.method === 'POST' && supersedeMatch) {
    const body = await readJson(request);
    try {
      const { superseded, replacement } = supersede(state, supersedeMatch[1], body, body.actor);
      await store.save();
      const mekoMirror = await mirror(() => meko.addMemory(replacement));
      return sendJson(response, 201, { superseded, replacement, mekoMirror });
    } catch (error) {
      return sendJson(response, 404, { error: error.message });
    }
  }

  if (request.method === 'POST' && url.pathname === '/api/traces') {
    const body = await readJson(request);
    const trace = recordTrace(state, body);
    await store.save();
    const mekoMirror = await mirror(() => meko.recordTrace(trace));
    return sendJson(response, 201, { trace, mekoMirror });
  }

  if (request.method === 'POST' && url.pathname === '/api/demo/run') {
    const task = 'Add automatic retries to payment creation after timeouts';
    const baseline = createTrace({
      agent: 'Agent B · no shared memory',
      task,
      mode: 'baseline',
      decision: 'Retry the payment request three times',
      outcome: 'The known duplicate-charge mistake is repeated',
      repeatedMistake: true,
      tokens: 18400,
      latencyMs: 4200
    });
    const preflight = buildPreflight(state.memories, {
      agent: 'Agent B · NeverTwice + Meko',
      task,
      tags: ['payments', 'retry', 'idempotency']
    });
    const assisted = createTrace({
      agent: 'Agent B · NeverTwice + Meko',
      task,
      mode: 'nevertwice',
      retrievedMemoryIds: preflight.retrieved.map((item) => item.id),
      warningMemoryIds: preflight.warnings.map((item) => item.memoryId),
      decision: 'Require an idempotency key before retrying and add a regression test',
      outcome: 'The known incident is prevented before code is written',
      preventedMistake: preflight.warnings.length > 0,
      tokens: 3900,
      latencyMs: 2600
    });
    state.preflights.push(preflight);
    state.traces.push(baseline, assisted);
    const mistake = state.memories.find((memory) => memory.id === 'mem_retry_mistake');
    if (mistake && assisted.preventedMistake) mistake.preventedCount += 1;
    await store.save();
    const mekoMirror = await mirror(() => meko.recordTrace(assisted));
    return sendJson(response, 200, {
      baseline,
      preflight,
      assisted,
      metrics: summarizeMetrics(state.traces, state.memories),
      mekoMirror
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/reset') {
    const reset = await store.reset();
    return sendJson(response, 200, { ok: true, project: reset.project });
  }

  return sendJson(response, 404, { error: 'API route not found.' });
}

async function serveStatic(response, url) {
  const requested = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const safePath = normalize(requested).replace(/^(\.\.[/\\])+/, '');
  const filePath = join(publicDir, safePath);
  try {
    const content = await readFile(filePath);
    response.writeHead(200, { 'content-type': mimeTypes[extname(filePath)] ?? 'application/octet-stream' });
    response.end(content);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Not found');
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(request, response, url);
    else await serveStatic(response, url);
  } catch (error) {
    sendJson(response, 500, { error: error.message });
  }
});

server.listen(port, () => {
  console.log(`NeverTwice running at http://localhost:${port}`);
  console.log(`Meko mode: ${meko.status().mode}`);
});
