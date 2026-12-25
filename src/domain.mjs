import { createHash, randomUUID } from 'node:crypto';

export const MEMORY_KINDS = ['standard', 'decision', 'mistake', 'learning'];
export const MEMORY_STATUSES = ['proposed', 'verified', 'active', 'disputed', 'superseded', 'rejected'];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'then', 'than', 'after', 'before',
  'agent', 'agents', 'task', 'code', 'project', 'using', 'use', 'make', 'add', 'fix'
]);

export function nowIso() {
  return new Date().toISOString();
}

const SYNONYMS = new Map(Object.entries({
  retries: 'retry', retrying: 'retry', retried: 'retry',
  payments: 'payment', charges: 'charge', charged: 'charge',
  balances: 'balance', cached: 'cache', caching: 'cache',
  clients: 'client', responses: 'response', versions: 'version',
  tests: 'test', testing: 'test', failures: 'failure', failed: 'failure',
  secrets: 'secret', tokens: 'token', logs: 'log', logging: 'log',
  migrations: 'migration', databases: 'database', queues: 'queue',
  workers: 'worker', timeouts: 'timeout', duplicates: 'duplicate',
  permissions: 'permission', users: 'user', sessions: 'session'
}));

export function stem(word) {
  const normalized = SYNONYMS.get(word) ?? word;
  if (normalized.length > 5 && normalized.endsWith('ies')) return `${normalized.slice(0, -3)}y`;
  if (normalized.length > 5 && normalized.endsWith('ing')) return normalized.slice(0, -3);
  if (normalized.length > 4 && normalized.endsWith('ed')) return normalized.slice(0, -2);
  if (normalized.length > 4 && normalized.endsWith('es')) return normalized.slice(0, -2);
  if (normalized.length > 3 && normalized.endsWith('s')) return normalized.slice(0, -1);
  return normalized;
}

export function tokenize(value = '') {
  return [...new Set(String(value).toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,}/g) ?? [])]
    .filter((word) => !STOP_WORDS.has(word))
    .map(stem);
}

export function contentDigest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function createMemory(input = {}) {
  const kind = MEMORY_KINDS.includes(input.kind) ? input.kind : 'learning';
  const status = MEMORY_STATUSES.includes(input.status) ? input.status : 'proposed';
  const createdAt = input.createdAt ?? nowIso();
  const title = String(input.title ?? 'Untitled memory').trim().slice(0, 240);
  const body = String(input.body ?? '').trim().slice(0, 8000);
  if (!title) throw new Error('Memory title is required.');
  if (!body) throw new Error('Memory body is required.');
  const memory = {
    id: input.id ?? `mem_${randomUUID().slice(0, 8)}`,
    kind,
    status,
    title,
    body,
    scope: String(input.scope ?? 'project').trim().slice(0, 120) || 'project',
    tags: [...new Set((input.tags ?? []).map((tag) => String(tag).toLowerCase().trim().slice(0, 64)).filter(Boolean))].slice(0, 24),
    confidence: clamp01(input.confidence ?? (status === 'active' ? 0.9 : 0.65)),
    provenance: {
      agent: String(input.provenance?.agent ?? input.agent ?? 'unknown-agent'),
      source: String(input.provenance?.source ?? input.source ?? 'manual'),
      evidence: String(input.provenance?.evidence ?? input.evidence ?? '')
    },
    validFrom: input.validFrom ?? createdAt,
    validUntil: input.validUntil ?? null,
    supersedes: input.supersedes ?? null,
    supersededBy: input.supersededBy ?? null,
    recurrenceCount: Number(input.recurrenceCount ?? 0),
    preventedCount: Number(input.preventedCount ?? 0),
    revision: Number(input.revision ?? 1),
    idempotencyKey: input.idempotencyKey ? String(input.idempotencyKey).slice(0, 160) : null,
    createdAt,
    updatedAt: input.updatedAt ?? createdAt
  };
  memory.digest = contentDigest({
    kind: memory.kind,
    title: memory.title,
    body: memory.body,
    scope: memory.scope,
    tags: memory.tags,
    supersedes: memory.supersedes
  });
  return memory;
}

export function isMemoryUsable(memory, at = new Date()) {
  if (!['verified', 'active'].includes(memory.status)) return false;
  if (memory.validFrom && new Date(memory.validFrom) > at) return false;
  if (memory.validUntil && new Date(memory.validUntil) <= at) return false;
  return true;
}

export function corpusStats(memories = []) {
  const documents = memories.map((memory) => tokenize(`${memory.title} ${memory.title} ${memory.body} ${memory.tags.join(' ')}`));
  const documentFrequency = new Map();
  for (const words of documents) {
    for (const word of new Set(words)) documentFrequency.set(word, (documentFrequency.get(word) ?? 0) + 1);
  }
  return {
    documentCount: Math.max(1, documents.length),
    averageLength: documents.length
      ? documents.reduce((sum, words) => sum + words.length, 0) / documents.length
      : 1,
    documentFrequency
  };
}

export function scoreMemory(memory, task, tags = [], stats = null) {
  const taskWords = [...new Set(tokenize(task))];
  const titleWords = tokenize(memory.title);
  const bodyWords = tokenize(memory.body);
  const memoryWords = [...titleWords, ...titleWords, ...bodyWords, ...memory.tags.flatMap((tag) => tokenize(tag))];
  const frequencies = new Map();
  for (const word of memoryWords) frequencies.set(word, (frequencies.get(word) ?? 0) + 1);
  const requestedTags = new Set(tags.map((tag) => String(tag).toLowerCase()));
  let score = 0;
  let lexicalMatches = 0;
  const reasons = [];
  const k1 = 1.4;
  const b = 0.72;
  const averageLength = stats?.averageLength ?? Math.max(1, memoryWords.length);
  const documentCount = stats?.documentCount ?? 1;

  for (const word of taskWords) {
    const frequency = frequencies.get(word) ?? 0;
    if (!frequency) continue;
    const df = stats?.documentFrequency.get(word) ?? 1;
    const idf = Math.log(1 + ((documentCount - df + 0.5) / (df + 0.5)));
    const denominator = frequency + k1 * (1 - b + b * (memoryWords.length / averageLength));
    score += idf * ((frequency * (k1 + 1)) / denominator) * 4;
    lexicalMatches += 1;
    reasons.push(`matches “${word}”`);
  }
  let tagMatches = 0;
  for (const tag of memory.tags) {
    if (requestedTags.has(tag)) {
      score += 5;
      tagMatches += 1;
      reasons.push(`tag: ${tag}`);
    }
  }
  if (memory.kind === 'mistake') score += 2.5;
  if (memory.kind === 'decision') score += 1.8;
  if (memory.kind === 'standard') score += 1.2;
  score += memory.confidence * 2;
  score += Math.min(memory.preventedCount, 5) * 0.35;
  const ageDays = Math.max(0, (Date.now() - new Date(memory.updatedAt ?? memory.createdAt).getTime()) / 86400000);
  score += Math.max(0, 1 - ageDays / 365);
  return { score: Number(score.toFixed(3)), lexicalMatches, tagMatches, reasons: [...new Set(reasons)].slice(0, 6) };
}

export function retrieveContext(memories, { task, tags = [], limit = 6, maxChars = 6000, scope = null } = {}) {
  const eligible = memories.filter((memory) => isMemoryUsable(memory) && (!scope || memory.scope === scope || memory.scope === 'project'));
  const stats = corpusStats(eligible);
  const ranked = eligible
    .map((memory) => ({ memory, ...scoreMemory(memory, task, tags, stats) }))
    .filter((result) => result.lexicalMatches > 0 && result.score >= 5 && (result.tagMatches >= 2 || result.lexicalMatches >= 3))
    .sort((a, b) => b.score - a.score || b.memory.confidence - a.memory.confidence);
  const selected = [];
  const seenDigests = new Set();
  let chars = 0;
  for (const result of ranked) {
    if (selected.length >= limit) break;
    if (result.memory.digest && seenDigests.has(result.memory.digest)) continue;
    const size = result.memory.title.length + result.memory.body.length;
    if (selected.length && chars + size > maxChars) continue;
    selected.push(result);
    chars += size;
    if (result.memory.digest) seenDigests.add(result.memory.digest);
  }
  return selected;
}

export function buildPreflight(memories, { agent = 'unknown-agent', task = '', tags = [], scope = null, maxChars = 6000, idempotencyKey = null } = {}) {
  if (!String(task).trim()) throw new Error('Preflight task is required.');
  const retrieved = retrieveContext(memories, { task, tags, scope, maxChars });
  const warnings = retrieved
    .filter(({ memory }) => memory.kind === 'mistake')
    .map(({ memory, score, reasons }) => ({
      memoryId: memory.id,
      title: memory.title,
      warning: memory.body,
      score,
      reasons
    }));
  const instructions = retrieved
    .filter(({ memory }) => memory.kind !== 'mistake')
    .map(({ memory, score, reasons }) => ({
      memoryId: memory.id,
      kind: memory.kind,
      title: memory.title,
      instruction: memory.body,
      score,
      reasons
    }));

  return {
    id: `pre_${randomUUID().slice(0, 8)}`,
    agent,
    task,
    tags,
    scope,
    idempotencyKey,
    retrieved: retrieved.map(({ memory, score, reasons }) => ({
      id: memory.id,
      kind: memory.kind,
      status: memory.status,
      title: memory.title,
      score,
      reasons,
      provenance: memory.provenance
    })),
    warnings,
    instructions,
    contextPacket: renderContextPacket({ task, warnings, instructions }),
    createdAt: nowIso()
  };
}

export function renderContextPacket({ task, warnings, instructions }) {
  const lines = [`TASK: ${task}`, '', 'NEVERTWICE PREFLIGHT'];
  if (warnings.length) {
    lines.push('', 'DO NOT REPEAT:');
    for (const warning of warnings) lines.push(`- ${warning.title}: ${warning.warning}`);
  }
  if (instructions.length) {
    lines.push('', 'CURRENT PROJECT MEMORY:');
    for (const instruction of instructions) lines.push(`- [${instruction.kind}] ${instruction.title}: ${instruction.instruction}`);
  }
  if (!warnings.length && !instructions.length) lines.push('', 'No verified project memory matched this task.');
  return lines.join('\n');
}

export function transitionMemory(memory, status, actor = 'reviewer', expectedRevision = null) {
  if (!MEMORY_STATUSES.includes(status)) throw new Error(`Unknown memory status: ${status}`);
  if (expectedRevision !== null && Number(expectedRevision) !== Number(memory.revision ?? 1)) {
    throw new Error(`Revision conflict for ${memory.id}: expected ${expectedRevision}, current ${memory.revision ?? 1}.`);
  }
  return {
    ...memory,
    status,
    revision: Number(memory.revision ?? 1) + 1,
    confidence: status === 'active' ? Math.max(memory.confidence, 0.9) : memory.confidence,
    provenance: {
      ...memory.provenance,
      evidence: [memory.provenance.evidence, `${status} by ${actor} at ${nowIso()}`].filter(Boolean).join(' · ')
    },
    updatedAt: nowIso()
  };
}

export function supersedeMemory(oldMemory, replacementInput, actor = 'reviewer') {
  const replacement = createMemory({
    ...replacementInput,
    status: replacementInput.status ?? 'active',
    supersedes: oldMemory.id,
    provenance: {
      agent: replacementInput.agent ?? actor,
      source: replacementInput.source ?? 'supersession',
      evidence: replacementInput.evidence ?? `Supersedes ${oldMemory.id}`
    }
  });
  const superseded = {
    ...transitionMemory(oldMemory, 'superseded', actor),
    supersededBy: replacement.id,
    validUntil: replacement.validFrom
  };
  return { superseded, replacement };
}

export function createTrace(input = {}) {
  return {
    id: input.id ?? `trace_${randomUUID().slice(0, 8)}`,
    agent: String(input.agent ?? 'unknown-agent'),
    task: String(input.task ?? ''),
    mode: input.mode ?? 'nevertwice',
    retrievedMemoryIds: input.retrievedMemoryIds ?? [],
    warningMemoryIds: input.warningMemoryIds ?? [],
    decision: String(input.decision ?? ''),
    outcome: String(input.outcome ?? ''),
    repeatedMistake: Boolean(input.repeatedMistake),
    preventedMistake: Boolean(input.preventedMistake),
    tokens: Number(input.tokens ?? 0),
    inputTokens: input.inputTokens === undefined ? null : Number(input.inputTokens),
    outputTokens: input.outputTokens === undefined ? null : Number(input.outputTokens),
    latencyMs: Number(input.latencyMs ?? 0),
    provider: input.provider ?? null,
    model: input.model ?? null,
    sessionId: input.sessionId ?? null,
    idempotencyKey: input.idempotencyKey ? String(input.idempotencyKey).slice(0, 160) : null,
    createdAt: input.createdAt ?? nowIso()
  };
}

export function summarizeMetrics(traces = [], memories = []) {
  const baseline = traces.filter((trace) => trace.mode === 'baseline');
  const assisted = traces.filter((trace) => trace.mode === 'nevertwice');
  const sum = (items, key) => items.reduce((total, item) => total + Number(item[key] ?? 0), 0);
  const baselineTokens = sum(baseline, 'tokens');
  const assistedTokens = sum(assisted, 'tokens');
  return {
    memories: memories.length,
    activeMemories: memories.filter((memory) => memory.status === 'active').length,
    mistakesRemembered: memories.filter((memory) => memory.kind === 'mistake' && isMemoryUsable(memory)).length,
    traces: traces.length,
    baselineRuns: baseline.length,
    assistedRuns: assisted.length,
    baselineRepeatedMistakes: baseline.filter((trace) => trace.repeatedMistake).length,
    assistedRepeatedMistakes: assisted.filter((trace) => trace.repeatedMistake).length,
    preventedMistakes: assisted.filter((trace) => trace.preventedMistake).length,
    baselineTokens,
    assistedTokens,
    tokenReductionPercent: baselineTokens > 0
      ? Number((((baselineTokens - assistedTokens) / baselineTokens) * 100).toFixed(1))
      : 0
  };
}

const NEGATIONS = ['never', 'not', 'no', 'avoid', 'without', 'stop', 'reject', 'forbid'];
const OPPOSITE_PAIRS = [
  ['cache', 'fresh'],
  ['retry', 'idempotency'],
  ['allow', 'deny'],
  ['enable', 'disable'],
  ['always', 'never'],
  ['required', 'optional']
];

export function detectConflicts(candidate, memories = []) {
  if (['superseded', 'rejected'].includes(candidate.status)) return [];
  const candidateWords = new Set(tokenize(`${candidate.title} ${candidate.body}`));
  const candidateTags = new Set(candidate.tags ?? []);
  const candidateNegated = NEGATIONS.some((word) => candidateWords.has(word));
  return memories
    .filter((memory) => memory.id !== candidate.id && ['verified', 'active', 'proposed'].includes(memory.status))
    .map((memory) => {
      const words = new Set(tokenize(`${memory.title} ${memory.body}`));
      const sharedWords = [...candidateWords].filter((word) => words.has(word));
      const sharedTags = (memory.tags ?? []).filter((tag) => candidateTags.has(tag));
      const memoryNegated = NEGATIONS.some((word) => words.has(word));
      const opposite = OPPOSITE_PAIRS.some(([a, b]) =>
        (candidateWords.has(a) && words.has(b)) || (candidateWords.has(b) && words.has(a))
      );
      const overlap = sharedWords.length + sharedTags.length * 2;
      const polarityConflict = candidateNegated !== memoryNegated;
      if (sharedTags.length < 2 || overlap < 5 || (!polarityConflict && !opposite)) return null;
      return {
        memoryId: memory.id,
        title: memory.title,
        status: memory.status,
        sharedTags,
        sharedWords: sharedWords.slice(0, 8),
        reason: opposite ? 'opposite instruction terms' : 'negation polarity differs',
        severity: memory.status === 'active' ? 'review-required' : 'possible'
      };
    })
    .filter(Boolean)
    .slice(0, 5);
}

function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0.5;
  return Math.min(1, Math.max(0, number));
}
