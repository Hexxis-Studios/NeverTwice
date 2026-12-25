#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JsonStore } from './store.mjs';
import { MekoAdapter } from './meko.mjs';
import {
  addMemory,
  importMarkdown,
  mekoSeedBundle,
  publicState,
  recordTrace,
  runPreflight,
  transition
} from './service.mjs';
import { runEvaluation, evaluationMarkdown } from './eval.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const store = new JsonStore(process.env.NEVERTWICE_STATE ?? join(root, 'data', 'state.json'));
const meko = new MekoAdapter();

function parseArgs(argv) {
  const [command = 'help', ...rest] = argv;
  const options = {};
  const positional = [];
  for (let index = 0; index < rest.length; index += 1) {
    const value = rest[index];
    if (value.startsWith('--')) {
      const key = value.slice(2);
      const next = rest[index + 1];
      if (!next || next.startsWith('--')) options[key] = true;
      else {
        options[key] = next;
        index += 1;
      }
    } else positional.push(value);
  }
  return { command, options, positional };
}

function tags(value = '') {
  return String(value).split(',').map((tag) => tag.trim()).filter(Boolean);
}

function print(value) {
  console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
}

const { command, options, positional } = parseArgs(process.argv.slice(2));
const state = await store.load();

switch (command) {
  case 'preflight': {
    const preflight = runPreflight(state, {
      agent: options.agent ?? 'cli-agent',
      task: options.task ?? positional.join(' '),
      tags: tags(options.tags)
    });
    await store.save();
    await meko.searchContext(preflight.task).catch(() => null);
    print(options.json ? preflight : preflight.contextPacket);
    break;
  }
  case 'learn': {
    const result = addMemory(state, {
      kind: options.kind ?? 'learning',
      status: options.status ?? 'proposed',
      title: options.title ?? positional.join(' '),
      body: options.body ?? '',
      tags: tags(options.tags),
      agent: options.agent ?? 'cli-agent',
      source: options.source ?? 'cli',
      evidence: options.evidence ?? ''
    });
    await store.save();
    await meko.addMemory(result.memory).catch(() => null);
    print(result);
    break;
  }
  case 'list': {
    print(publicState(state, meko.status()).memories);
    break;
  }
  case 'review': {
    const memory = transition(state, positional[0], options.status ?? 'verified', options.actor ?? 'cli-reviewer');
    await store.save();
    await meko.addMemory(memory).catch(() => null);
    print(memory);
    break;
  }
  case 'trace': {
    const trace = recordTrace(state, {
      agent: options.agent ?? 'cli-agent',
      task: options.task ?? positional.join(' '),
      mode: options.mode ?? 'nevertwice',
      retrievedMemoryIds: tags(options.retrieved),
      warningMemoryIds: tags(options.warnings),
      decision: options.decision ?? '',
      outcome: options.outcome ?? '',
      preventedMistake: Boolean(options.prevented),
      repeatedMistake: Boolean(options.repeated),
      tokens: Number(options.tokens ?? 0),
      latencyMs: Number(options.latency ?? 0)
    });
    await store.save();
    await meko.recordTrace(trace).catch(() => null);
    print(trace);
    break;
  }
  case 'import': {
    const markdown = await readFile(positional[0], 'utf8');
    const result = importMarkdown(state, markdown, {
      agent: options.agent ?? 'importer',
      status: options.status ?? 'proposed'
    });
    await store.save();
    print(result);
    break;
  }
  case 'export-meko': {
    const bundle = mekoSeedBundle(state);
    if (options.out) await writeFile(options.out, `${JSON.stringify(bundle, null, 2)}\n`);
    print(options.out ? `Wrote ${options.out}` : bundle);
    break;
  }
  case 'eval': {
    const report = runEvaluation(state);
    if (options.out) await writeFile(options.out, evaluationMarkdown(report));
    print(options.json ? report : evaluationMarkdown(report));
    break;
  }
  case 'status': {
    print(publicState(state, meko.status()));
    break;
  }
  case 'reset': {
    await store.reset();
    print('NeverTwice demo state reset.');
    break;
  }
  default:
    print(`NeverTwice CLI

Commands:
  preflight --agent NAME --task "..." --tags payments,retry
  learn --kind mistake --title "..." --body "..." --tags payments,retry
  list
  review MEMORY_ID --status verified|active|disputed|rejected
  trace --agent NAME --task "..." --decision "..." --outcome "..." --prevented
  import path/to/standard.md
  export-meko --out meko-seed.json
  eval --out docs/EVALUATION.md
  status
  reset`);
}
