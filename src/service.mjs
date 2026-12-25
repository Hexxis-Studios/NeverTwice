import { randomUUID } from 'node:crypto';
import {
  buildPreflight,
  contentDigest,
  createMemory,
  createTrace,
  detectConflicts,
  summarizeMetrics,
  supersedeMemory,
  transitionMemory
} from './domain.mjs';

export function appendAudit(state, type, actor, subjectId, detail = {}) {
  state.audit ??= [];
  const previous = state.audit.at(-1);
  const event = {
    id: `audit_${randomUUID().slice(0, 8)}`,
    type,
    actor: String(actor ?? 'system'),
    subjectId,
    detail,
    previousHash: previous?.hash ?? null,
    createdAt: new Date().toISOString()
  };
  event.hash = contentDigest(event);
  state.audit.push(event);
  return event;
}

export function publicState(state, mekoStatus) {
  return {
    project: state.project,
    meko: mekoStatus,
    metrics: summarizeMetrics(state.traces, state.memories),
    memories: state.memories.map((memory) => ({
      ...memory,
      conflicts: detectConflicts(memory, state.memories)
    })),
    traces: [...state.traces].reverse(),
    preflights: [...state.preflights].reverse().slice(0, 10),
    audit: [...(state.audit ?? [])].reverse().slice(0, 50),
    providerRuns: [...(state.providerRuns ?? [])].reverse().slice(0, 20)
  };
}

export function runPreflight(state, input) {
  if (input.idempotencyKey) {
    const existing = state.preflights.find((item) => item.idempotencyKey === input.idempotencyKey);
    if (existing) return existing;
  }
  const preflight = buildPreflight(state.memories, input);
  state.preflights.push(preflight);
  appendAudit(state, 'preflight', input.agent, preflight.id, {
    retrieved: preflight.retrieved.map((item) => item.id),
    warnings: preflight.warnings.map((item) => item.memoryId)
  });
  return preflight;
}

export function addMemory(state, input) {
  if (input.idempotencyKey) {
    const existing = state.memories.find((memory) => memory.idempotencyKey === input.idempotencyKey);
    if (existing) return { memory: existing, conflicts: detectConflicts(existing, state.memories), duplicate: true };
  }
  const memory = createMemory(input);
  const duplicate = state.memories.find((item) => item.digest === memory.digest && item.status !== 'rejected');
  if (duplicate) return { memory: duplicate, conflicts: detectConflicts(duplicate, state.memories), duplicate: true };
  const conflicts = detectConflicts(memory, state.memories);
  state.memories.push(memory);
  appendAudit(state, 'memory.create', memory.provenance.agent, memory.id, { kind: memory.kind, status: memory.status, conflicts: conflicts.map((item) => item.memoryId) });
  return { memory, conflicts, duplicate: false };
}

export function transition(state, id, status, actor, expectedRevision = null) {
  const index = state.memories.findIndex((memory) => memory.id === id);
  if (index < 0) throw new Error('Memory not found.');
  const before = state.memories[index].status;
  state.memories[index] = transitionMemory(state.memories[index], status, actor, expectedRevision);
  appendAudit(state, 'memory.transition', actor, id, { from: before, to: status, revision: state.memories[index].revision });
  return state.memories[index];
}

export function supersede(state, id, input, actor) {
  const index = state.memories.findIndex((memory) => memory.id === id);
  if (index < 0) throw new Error('Memory not found.');
  const result = supersedeMemory(state.memories[index], input, actor);
  state.memories[index] = result.superseded;
  state.memories.push(result.replacement);
  appendAudit(state, 'memory.supersede', actor, id, { replacementId: result.replacement.id });
  return result;
}

export function recordTrace(state, input) {
  if (input.idempotencyKey) {
    const existing = state.traces.find((trace) => trace.idempotencyKey === input.idempotencyKey);
    if (existing) return existing;
  }
  const trace = createTrace(input);
  state.traces.push(trace);
  for (const memoryId of trace.warningMemoryIds) {
    const memory = state.memories.find((item) => item.id === memoryId);
    if (memory && trace.preventedMistake) memory.preventedCount += 1;
    if (memory && trace.repeatedMistake) memory.recurrenceCount += 1;
  }
  appendAudit(state, 'trace.record', trace.agent, trace.id, { mode: trace.mode, preventedMistake: trace.preventedMistake, repeatedMistake: trace.repeatedMistake });
  return trace;
}

export function parseMarkdownMemory(markdown, defaults = {}) {
  const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? defaults.title ?? 'Imported memory';
  const tagsLine = markdown.match(/^Tags:\s*(.+)$/im)?.[1] ?? '';
  const kindLine = markdown.match(/^Kind:\s*(\w+)$/im)?.[1]?.toLowerCase();
  const body = markdown
    .replace(/^#\s+.+$/m, '')
    .replace(/^Tags:\s*.+$/im, '')
    .replace(/^Kind:\s*.+$/im, '')
    .trim();
  return createMemory({
    ...defaults,
    title,
    body,
    kind: kindLine ?? defaults.kind ?? 'standard',
    status: defaults.status ?? 'proposed',
    tags: tagsLine.split(',').map((tag) => tag.trim()).filter(Boolean),
    source: defaults.source ?? 'markdown import'
  });
}

export function importMarkdown(state, markdown, defaults = {}) {
  const parsed = parseMarkdownMemory(markdown, defaults);
  return addMemory(state, parsed);
}

export function mekoSeedBundle(state) {
  return {
    format: 'nevertwice-meko-seed-v1',
    generatedAt: new Date().toISOString(),
    project: state.project,
    datapack: {
      name: state.project.datapackName,
      theme: state.project.theme,
      description: 'Governed shared memory for coding agents: standards, decisions, mistakes, learnings, artifacts, and decision traces.'
    },
    conversations: state.traces.map((trace) => ({
      id: trace.id,
      agent: trace.agent,
      task: trace.task,
      decision: trace.decision,
      outcome: trace.outcome,
      metadata: {
        mode: trace.mode,
        retrievedMemoryIds: trace.retrievedMemoryIds,
        warningMemoryIds: trace.warningMemoryIds,
        preventedMistake: trace.preventedMistake,
        repeatedMistake: trace.repeatedMistake,
        tokens: trace.tokens,
        latencyMs: trace.latencyMs
      }
    })),
    memories: state.memories.map((memory) => ({
      id: memory.id,
      content: `${memory.title}\n\n${memory.body}`,
      metadata: {
        kind: memory.kind,
        status: memory.status,
        scope: memory.scope,
        tags: memory.tags,
        confidence: memory.confidence,
        provenance: memory.provenance,
        validFrom: memory.validFrom,
        validUntil: memory.validUntil,
        supersedes: memory.supersedes,
        supersededBy: memory.supersededBy,
        recurrenceCount: memory.recurrenceCount,
        preventedCount: memory.preventedCount
      }
    })),
    knowledge: state.memories
      .filter((memory) => ['standard', 'decision'].includes(memory.kind))
      .map((memory) => ({
        id: `knowledge_${memory.id}`,
        title: memory.title,
        content: memory.body,
        status: memory.status,
        tags: memory.tags,
        provenance: memory.provenance
      })),
    artifacts: [
      { type: 'architecture', path: 'docs/ARCHITECTURE.md' },
      { type: 'demo-script', path: 'docs/DEMO_SCRIPT.md' },
      { type: 'evaluation-report', path: 'docs/EVALUATION.md' }
    ],
    structuredRecords: {
      decisions: state.memories.filter((memory) => memory.kind === 'decision'),
      mistakes: state.memories.filter((memory) => memory.kind === 'mistake'),
      traces: state.traces
    }
  };
}
