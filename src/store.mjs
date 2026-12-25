import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { seedState } from './seed.mjs';
import { contentDigest, createMemory } from './domain.mjs';

export function migrateState(input) {
  const seed = seedState();
  const state = {
    ...seed,
    ...input,
    schemaVersion: 2,
    project: { ...seed.project, ...(input?.project ?? {}) },
    memories: Array.isArray(input?.memories) ? input.memories.map((memory) => createMemory(memory)) : seed.memories,
    traces: Array.isArray(input?.traces) ? input.traces : [],
    preflights: Array.isArray(input?.preflights) ? input.preflights : [],
    audit: Array.isArray(input?.audit) ? input.audit : [],
    providerRuns: Array.isArray(input?.providerRuns) ? input.providerRuns : []
  };
  return state;
}

export function validateState(state) {
  const errors = [];
  if (!state || typeof state !== 'object') errors.push('state must be an object');
  for (const key of ['memories', 'traces', 'preflights', 'audit', 'providerRuns']) {
    if (!Array.isArray(state?.[key])) errors.push(`${key} must be an array`);
  }
  const ids = new Set();
  for (const memory of state?.memories ?? []) {
    if (!memory.id || ids.has(memory.id)) errors.push(`duplicate or missing memory id: ${memory.id ?? 'missing'}`);
    ids.add(memory.id);
    if (!memory.title || !memory.body) errors.push(`memory ${memory.id} is missing title/body`);
  }
  let previousHash = null;
  for (const event of state?.audit ?? []) {
    if ((event.previousHash ?? null) !== previousHash) errors.push(`audit chain break at ${event.id}`);
    const { hash, ...unsigned } = event;
    if (hash !== contentDigest(unsigned)) errors.push(`audit hash mismatch at ${event.id}`);
    previousHash = hash;
  }
  return errors;
}

export class JsonStore {
  constructor(path) {
    this.path = path;
    this.backupPath = `${path}.bak`;
    this.state = null;
    this.writeQueue = Promise.resolve();
  }

  async load() {
    if (this.state) return this.state;
    try {
      this.state = migrateState(JSON.parse(await readFile(this.path, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') {
        this.state = seedState();
        await this.save();
        return this.state;
      }
      try {
        this.state = migrateState(JSON.parse(await readFile(this.backupPath, 'utf8')));
        await this.save();
        return this.state;
      } catch {
        throw new Error(`NeverTwice state is unreadable and backup recovery failed: ${error.message}`);
      }
    }
    const errors = validateState(this.state);
    if (errors.length) throw new Error(`NeverTwice state validation failed: ${errors.join('; ')}`);
    return this.state;
  }

  async save() {
    const errors = validateState(this.state);
    if (errors.length) throw new Error(`Refusing to save invalid NeverTwice state: ${errors.join('; ')}`);
    const snapshot = JSON.stringify(this.state, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      await mkdir(dirname(this.path), { recursive: true });
      const tempPath = `${this.path}.tmp`;
      await writeFile(tempPath, `${snapshot}\n`, 'utf8');
      try { await copyFile(this.path, this.backupPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      await rename(tempPath, this.path);
    });
    await this.writeQueue;
    return this.state;
  }

  async reset() {
    this.state = seedState();
    await this.save();
    return this.state;
  }
}
