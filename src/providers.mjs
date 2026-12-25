import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MAX_OUTPUT = 2_000_000;

export function redactSecrets(value = '') {
  return String(value)
    .replace(/(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*\S+/gi, '$1=[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer [redacted]');
}

export function runProcess(command, args, { cwd, input = '', timeoutMs = 180000, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      finish(reject, Object.assign(new Error(`${command} timed out after ${timeoutMs} ms.`), { code: 'PROVIDER_TIMEOUT', stdout, stderr }));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.length > MAX_OUTPUT) {
        child.kill('SIGTERM');
        finish(reject, Object.assign(new Error(`${command} output exceeded the safe limit.`), { code: 'PROVIDER_OUTPUT_LIMIT' }));
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (stderr.length > MAX_OUTPUT) stderr = stderr.slice(-MAX_OUTPUT);
    });
    child.on('error', (error) => finish(reject, error));
    child.on('close', (code) => finish(resolve, { code, stdout, stderr: redactSecrets(stderr) }));
    child.stdin.end(input);
  });
}

async function executable(path) {
  try {
    await access(path, constants.X_OK);
    return path;
  } catch {
    return null;
  }
}

export async function resolveProviderCommands(env = process.env) {
  const codexCandidates = [env.CODEX_CLI, '/usr/bin/codex', '/opt/hatch-image/bin/codex', 'codex'].filter(Boolean);
  const openCodeCandidates = [env.OPENCODE_CLI, join(homedir(), '.opencode/bin/opencode'), 'opencode'].filter(Boolean);
  let codex = null;
  let opencode = null;
  for (const candidate of codexCandidates) {
    if (candidate.includes('/')) {
      codex = await executable(candidate);
      if (codex) break;
    } else codex = candidate;
  }
  for (const candidate of openCodeCandidates) {
    if (candidate.includes('/')) {
      opencode = await executable(candidate);
      if (opencode) break;
    } else opencode = candidate;
  }
  return { codex, opencode };
}

function classifyProviderError(text = '') {
  if (/not signed in|not logged in|authentication|unauthorized|invalid credential/i.test(text)) return 'auth';
  if (/rate limit|quota|usage limit|too many requests/i.test(text)) return 'quota';
  if (/model.*(not found|unavailable|not supported)|unknown model/i.test(text)) return 'model';
  if (/timed out|timeout/i.test(text)) return 'timeout';
  return 'provider';
}

export async function providerStatus(env = process.env) {
  const commands = await resolveProviderCommands(env);
  const status = {
    codex: { id: 'codex', label: 'Codex · ChatGPT', command: commands.codex, installed: false, authenticated: false, authMethod: null, version: null, model: 'gpt-6-luna', reasoningEffort: 'max' },
    opencode: { id: 'opencode', label: 'OpenCode', command: commands.opencode, installed: false, authenticated: false, authMethod: null, version: null, model: 'opencode/big-pickle' },
    meko: { id: 'meko', label: 'Meko datapack', configured: Boolean(env.MEKO_MCP_URL && env.MEKO_API_KEY && env.MEKO_DATAPACK_ID) }
  };
  if (commands.codex) {
    try {
      const version = await runProcess(commands.codex, ['--version'], { timeoutMs: 10000, env });
      status.codex.installed = version.code === 0;
      status.codex.version = version.stdout.trim().split('\n')[0] || null;
      const login = await runProcess(commands.codex, ['login', 'status'], { timeoutMs: 10000, env });
      const text = `${login.stdout}\n${login.stderr}`;
      status.codex.authenticated = /logged in/i.test(text);
      status.codex.authMethod = /chatgpt/i.test(text) ? 'ChatGPT' : status.codex.authenticated ? 'Codex login' : null;
    } catch (error) {
      status.codex.error = redactSecrets(error.message);
    }
  }
  if (commands.opencode) {
    try {
      const version = await runProcess(commands.opencode, ['--version'], { timeoutMs: 10000, env });
      status.opencode.installed = version.code === 0;
      status.opencode.version = version.stdout.trim().split('\n')[0] || null;
      const auth = await runProcess(commands.opencode, ['auth', 'list'], { timeoutMs: 10000, env });
      const text = `${auth.stdout}\n${auth.stderr}`;
      status.opencode.credentialPresent = /credentials|opencode zen|api/i.test(text) && !/0 credentials|no credentials/i.test(text);
      status.opencode.authenticated = false;
      status.opencode.authMethod = /opencode zen/i.test(text) ? 'OpenCode Zen credential present' : status.opencode.credentialPresent ? 'OpenCode credential present' : null;
    } catch (error) {
      status.opencode.error = redactSecrets(error.message);
    }
  }
  return status;
}

export function parseCodexEvents(raw) {
  const events = raw.split('\n').filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  const messages = events
    .filter((event) => event.type === 'item.completed' && event.item?.type === 'agent_message')
    .map((event) => event.item.text)
    .filter(Boolean);
  const usage = [...events].reverse().find((event) => event.usage)?.usage ?? {};
  const error = events.find((event) => event.type === 'error' || event.type === 'turn.failed');
  return {
    content: messages.join('\n').trim(),
    sessionId: events.find((event) => event.thread_id)?.thread_id ?? null,
    inputTokens: usage.input_tokens ?? null,
    outputTokens: usage.output_tokens ?? null,
    error: error?.message ?? error?.error?.message ?? null,
    events: events.length
  };
}

export function parseOpenCodeEvents(raw) {
  const events = raw.split('\n').filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  const texts = [];
  let inputTokens = null;
  let outputTokens = null;
  let error = null;
  for (const event of events) {
    const part = event.part ?? event;
    if (part.type === 'text' && part.text) texts.push(part.text);
    if (event.type === 'text' && event.text) texts.push(event.text);
    const tokens = part.tokens ?? event.tokens ?? event.usage;
    if (tokens) {
      inputTokens = tokens.input ?? tokens.input_tokens ?? inputTokens;
      outputTokens = tokens.output ?? tokens.output_tokens ?? outputTokens;
    }
    if (event.type === 'error' || part.type === 'error') {
      error = event.error?.data?.message ?? event.error?.message ?? part.error?.data?.message ?? part.error?.message ?? event.message ?? 'OpenCode returned an error.';
    }
  }
  return {
    content: [...new Set(texts)].join('\n').trim(),
    sessionId: events.find((event) => event.sessionID || event.sessionId)?.sessionID ?? events.find((event) => event.sessionId)?.sessionId ?? null,
    inputTokens,
    outputTokens,
    error,
    events: events.length
  };
}

export async function runProvider(provider, prompt, { cwd, model, timeoutMs = 180000, env = process.env } = {}) {
  const commands = await resolveProviderCommands(env);
  const started = performance.now();
  if (provider === 'codex') {
    if (!commands.codex) throw new Error('Codex CLI is not installed.');
    const selectedModel = model ?? 'gpt-6-luna';
    const args = ['exec', '--json', '--sandbox', 'read-only', '--skip-git-repo-check', '--model', selectedModel, '-c', 'model_reasoning_effort="max"', '-'];
    const result = await runProcess(commands.codex, args, { cwd, input: prompt, timeoutMs, env });
    const parsed = parseCodexEvents(result.stdout);
    if (result.code !== 0 || parsed.error || !parsed.content) {
      const message = redactSecrets(parsed.error ?? result.stderr ?? 'Codex returned no content.');
      throw Object.assign(new Error(message), { code: classifyProviderError(message), parsed });
    }
    return { provider, model: selectedModel, ...parsed, latencyMs: Math.round(performance.now() - started) };
  }
  if (provider === 'opencode') {
    if (!commands.opencode) throw new Error('OpenCode CLI is not installed.');
    const selectedModel = model ?? 'opencode/big-pickle';
    const args = ['run', '--model', selectedModel, '--format', 'json', prompt];
    const result = await runProcess(commands.opencode, args, { cwd, input: '', timeoutMs, env });
    const parsed = parseOpenCodeEvents(result.stdout);
    if (result.code !== 0 || parsed.error || !parsed.content) {
      const message = redactSecrets(parsed.error ?? result.stderr ?? result.stdout ?? 'OpenCode returned no content.');
      throw Object.assign(new Error(message.slice(0, 1000)), { code: classifyProviderError(message), parsed });
    }
    return { provider, model: selectedModel, ...parsed, latencyMs: Math.round(performance.now() - started) };
  }
  throw new Error(`Unknown provider: ${provider}`);
}
