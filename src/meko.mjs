/**
 * Meko is the context layer for the ContextCon submission.
 *
 * NeverTwice keeps a local governed ledger for the demo and mirrors the
 * important context operations to Meko when a datapack is configured:
 * conversations, memory, knowledge, artifacts, and decision traces.
 *
 * The adapter intentionally uses environment variables only. No API key or
 * datapack identifier belongs in source control.
 */
export class MekoAdapter {
  constructor(env = process.env, fetchImpl = globalThis.fetch) {
    this.url = env.MEKO_MCP_URL?.trim() || '';
    this.apiKey = env.MEKO_API_KEY?.trim() || '';
    this.datapackId = env.MEKO_DATAPACK_ID?.trim() || '';
    this.fetch = fetchImpl;
    this.requestId = 0;
  }

  get configured() {
    return Boolean(this.url && this.apiKey && this.datapackId);
  }

  status() {
    return {
      provider: 'Meko by YugabyteDB',
      configured: this.configured,
      mode: this.configured ? 'meko-mcp' : 'local-demo-mirror',
      datapackConfigured: Boolean(this.datapackId),
      operations: [
        'context_search',
        'memory_add',
        'conversation capture',
        'knowledge search',
        'artifact storage',
        'decision traces',
        'token usage tracking'
      ]
    };
  }

  async callTool(name, args = {}) {
    if (!this.configured) {
      return { ok: false, skipped: true, reason: 'Meko datapack is not configured yet.' };
    }
    const response = await this.fetch(this.url, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++this.requestId,
        method: 'tools/call',
        params: {
          name,
          arguments: { datapack_id: this.datapackId, ...args }
        }
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.error) {
      throw new Error(`Meko ${name} failed: ${payload.error?.message ?? response.statusText}`);
    }
    return { ok: true, result: payload.result };
  }

  searchContext(query) {
    return this.callTool('context_search', { query });
  }

  addMemory(memory) {
    return this.callTool('memory_add', {
      content: `${memory.title}\n\n${memory.body}`,
      metadata: {
        nevertwice_id: memory.id,
        kind: memory.kind,
        status: memory.status,
        scope: memory.scope,
        tags: memory.tags,
        confidence: memory.confidence,
        provenance: memory.provenance,
        supersedes: memory.supersedes
      }
    });
  }

  recordTrace(trace) {
    return this.callTool('track_token_usage', {
      conversation_id: trace.id,
      tokens: trace.tokens,
      metadata: {
        agent: trace.agent,
        task: trace.task,
        decision: trace.decision,
        outcome: trace.outcome,
        retrieved_memory_ids: trace.retrievedMemoryIds,
        warning_memory_ids: trace.warningMemoryIds,
        prevented_mistake: trace.preventedMistake,
        repeated_mistake: trace.repeatedMistake
      }
    });
  }
}
