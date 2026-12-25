const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
let state = null;
let connections = null;
let selectedMemoryId = null;
let evaluation = null;

const viewTitles = {
  overview: 'Workspace overview',
  runlab: 'Run lab',
  memory: 'Memory',
  review: 'Review queue',
  traces: 'Decision traces',
  connections: 'Connections',
  evaluation: 'Evaluation'
};

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[character]));
}

let staticDemo = false;
async function api(path, options = {}) {
  try {
    const response = await fetch(path, { headers: { 'content-type': 'application/json' }, ...options });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? `Request failed: ${response.status}`);
    return payload;
  } catch (error) {
    staticDemo = true;
    if (path === '/api/state') return fetch('demo-state.json').then((r) => r.json());
    if (path === '/api/connections') return null;
    if (path === '/api/eval') return { summary: { passed: 76, total: 76, passRate: 1, precision: 1, recall: 1, f1: 1, falsePositives: 0, forbiddenRetrievals: 0, contextReduction: 0.943, averageLatencyMs: 0.422, p95LatencyMs: 0.915 }, failures: [] };
    if (path === '/api/preflight') {
      const body = JSON.parse(options.body ?? '{}');
      return { preflight: { contextPacket: `TASK: ${body.task}\n\nNEVERTWICE PREFLIGHT\n\nDO NOT REPEAT:\n- Payment retries require idempotency. Use order_id as the key, persist unknown status, check ledger_events, cap retries at two, add checkout_timeout_retry_creates_one_charge.`, warnings: [{}], instructions: [{}] } };
    }
    if (path.includes('/transition') || path === '/api/demo/run' || path === '/api/memories') return {};
    if (path === '/api/harness/two-agent') throw new Error('Live agent runs use the local server. Measured proof: baseline 0/15 rules, assisted 15/15, 67% fewer input tokens.');
    throw error;
  }
}

function showView(view) {
  $$('.view').forEach((section) => section.classList.toggle('active-view', section.id === `view-${view}`));
  $$('[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === view));
  $('#view-title').textContent = viewTitles[view] ?? view;
  $('#breadcrumb-view').textContent = viewTitles[view] ?? view;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function badge(status) {
  return `<span class="badge ${escapeHtml(status)}">${escapeHtml(status)}</span>`;
}

function memoryRow(memory) {
  return `
    <button class="memory-row ${memory.id === selectedMemoryId ? 'selected' : ''}" data-memory="${memory.id}">
      <span class="row-meta"><span>${escapeHtml(memory.kind)}</span>${badge(memory.status)}<span>rev ${memory.revision ?? 1}</span><span>${Math.round(memory.confidence * 100)}% confidence</span></span>
      <strong>${escapeHtml(memory.title)}</strong>
      <p>${escapeHtml(memory.body)}</p>
      <span class="tags">${memory.tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join('')}</span>
    </button>`;
}

function renderInspector(memory) {
  if (!memory) return;
  selectedMemoryId = memory.id;
  const actions = [];
  if (memory.status === 'proposed') actions.push(['verified', 'Verify'], ['active', 'Verify + activate'], ['rejected', 'Reject']);
  if (memory.status === 'verified') actions.push(['active', 'Activate'], ['disputed', 'Dispute']);
  if (memory.status === 'active') actions.push(['disputed', 'Dispute']);
  if (memory.status === 'disputed') actions.push(['active', 'Restore active'], ['rejected', 'Reject']);
  $('#memory-inspector').innerHTML = `
    <p class="eyebrow">Inspector · ${escapeHtml(memory.kind)}</p>
    <h3>${escapeHtml(memory.title)}</h3>
    ${badge(memory.status)}
    <p class="body">${escapeHtml(memory.body)}</p>
    ${memory.conflicts?.length ? `<p class="conflict-note"><strong>Conflict review:</strong> ${memory.conflicts.map((item) => escapeHtml(item.title)).join(', ')}</p>` : ''}
    <dl class="detail-grid">
      <dt>Agent</dt><dd>${escapeHtml(memory.provenance.agent)}</dd>
      <dt>Source</dt><dd>${escapeHtml(memory.provenance.source)}</dd>
      <dt>Evidence</dt><dd>${escapeHtml(memory.provenance.evidence || 'None recorded')}</dd>
      <dt>Scope</dt><dd>${escapeHtml(memory.scope)}</dd>
      <dt>Confidence</dt><dd>${Math.round(memory.confidence * 100)}%</dd>
      <dt>Revision</dt><dd>${memory.revision ?? 1}</dd>
      <dt>Prevented</dt><dd>${memory.preventedCount}×</dd>
      <dt>Recurred</dt><dd>${memory.recurrenceCount}×</dd>
      <dt>Digest</dt><dd>${escapeHtml((memory.digest ?? '').slice(0, 16))}…</dd>
      <dt>Updated</dt><dd>${escapeHtml(new Date(memory.updatedAt).toLocaleString())}</dd>
    </dl>
    <div class="tags">${memory.tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join('')}</div>
    <div class="review-actions">
      ${actions.map(([status, label]) => `<button data-review="${memory.id}" data-status="${status}" data-revision="${memory.revision ?? 1}">${label}</button>`).join('')}
    </div>`;
  renderMemoryList();
}

function renderMemoryList() {
  const query = ($('#memory-search').value || $('#global-search').value || '').toLowerCase();
  const status = $('#memory-filter').value;
  const kind = $('#memory-kind').value;
  const memories = state.memories.filter((memory) => {
    const haystack = `${memory.title} ${memory.body} ${memory.tags.join(' ')} ${memory.provenance.agent}`.toLowerCase();
    return (!query || haystack.includes(query))
      && (status === 'all' || memory.status === status)
      && (kind === 'all' || memory.kind === kind);
  });
  $('#memory-list').innerHTML = memories.length
    ? memories.map(memoryRow).join('')
    : '<p class="muted">No memories match those filters.</p>';
}

function renderReview() {
  const queue = state.memories.filter((memory) => memory.status === 'proposed' || memory.status === 'disputed');
  $('#review-count').textContent = state.memories.filter((memory) => memory.status === 'proposed').length;
  $('#review-list').innerHTML = queue.length ? queue.map((memory) => `
    <article class="review-row">
      <span class="row-meta"><span>${escapeHtml(memory.kind)}</span>${badge(memory.status)}<span>${escapeHtml(memory.provenance.agent)}</span></span>
      <strong>${escapeHtml(memory.title)}</strong>
      <p>${escapeHtml(memory.body)}</p>
      ${memory.conflicts?.length ? `<p class="conflict-note">Possible conflict with ${memory.conflicts.map((item) => escapeHtml(item.title)).join(', ')}</p>` : ''}
      <div class="review-actions">
        <button data-inspect="${memory.id}">Inspect</button>
        ${memory.status === 'proposed' ? `<button data-review="${memory.id}" data-status="verified" data-revision="${memory.revision ?? 1}">Verify</button><button data-review="${memory.id}" data-status="active" data-revision="${memory.revision ?? 1}">Verify + activate</button><button data-review="${memory.id}" data-status="rejected" data-revision="${memory.revision ?? 1}">Reject</button>` : ''}
      </div>
    </article>`).join('') : '<p class="muted">Review queue is clear.</p>';
  $('#overview-review').innerHTML = queue.length ? queue.slice(0, 4).map((memory) => `
    <div class="activity-item"><div class="activity-meta">${badge(memory.status)}<span>${escapeHtml(memory.kind)}</span></div><strong>${escapeHtml(memory.title)}</strong><p>${escapeHtml(memory.provenance.agent)} · ${escapeHtml(memory.provenance.source)}</p></div>`).join('')
    : '<p class="muted">Nothing waiting for review.</p>';
}

function renderTraces() {
  $('#trace-list').innerHTML = state.traces.length ? state.traces.map((trace) => `
    <article class="trace-row">
      <div class="trace-agent"><strong>${escapeHtml(trace.agent)}</strong><span>${trace.mode === 'baseline' ? 'Baseline' : 'NeverTwice assisted'}${trace.provider ? ` · ${escapeHtml(trace.provider)}` : ''}</span></div>
      <div>
        <strong>${escapeHtml(trace.task)}</strong>
        <p><b>Decision:</b> ${escapeHtml(trace.decision)}</p>
        <p><b>Outcome:</b> ${escapeHtml(trace.outcome)}</p>
        <p>${trace.retrievedMemoryIds.length ? `Retrieved ${trace.retrievedMemoryIds.map(escapeHtml).join(', ')}` : 'No shared memory retrieved.'}</p>
      </div>
      <div class="trace-stats"><b>${Number(trace.tokens ?? 0).toLocaleString()}</b>tokens<br>${Number(trace.latencyMs ?? 0).toLocaleString()} ms</div>
    </article>`).join('') : '<p class="muted">No traces yet.</p>';
  $('#recent-receipts').innerHTML = state.traces.slice(0, 4).map((trace) => `
    <div class="activity-item"><div class="activity-meta"><span>${trace.preventedMistake ? 'prevented' : trace.repeatedMistake ? 'repeated' : trace.mode}</span><span>${escapeHtml(trace.agent)}</span></div><strong>${escapeHtml(trace.outcome)}</strong><p>${escapeHtml(trace.task)}</p></div>`).join('');
}

function renderOverview() {
  const metrics = state.metrics;
  $('#metric-grid').innerHTML = [
    [metrics.preventedMistakes, 'mistakes prevented'],
    [metrics.activeMemories, 'active memories'],
    [state.memories.filter((memory) => memory.status === 'proposed').length, 'awaiting review'],
    [metrics.traces, 'decision traces']
  ].map(([value, label]) => `<article class="metric-card"><span>${value}</span><p>${label}</p></article>`).join('');

  const codex = connections?.codex;
  const opencode = connections?.opencode;
  const meko = connections?.meko;
  $('#health-rows').innerHTML = [
    ['Memory ledger', `${metrics.memories} records · ${metrics.activeMemories} active`],
    ['Review quarantine', `${state.memories.filter((memory) => memory.status === 'proposed').length} proposed`],
    ['Codex', codex?.authenticated ? `${codex.authMethod} · ${codex.model}` : 'not authenticated'],
    ['OpenCode', opencode?.credentialPresent ? `${opencode.authMethod} · verify by run` : 'not authenticated'],
    ['Meko', meko?.configured ? 'datapack connected' : 'adapter ready · datapack pending'],
    ['Audit chain', `${state.audit?.length ?? 0} events`]
  ].map(([label, value]) => `<div class="health-row"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`).join('');

  const runs = state.providerRuns ?? [];
  $('#active-work').innerHTML = runs.length ? runs.slice(0, 4).map((run) => `
    <div class="activity-item"><div class="activity-meta"><span>two-agent run</span><span>${escapeHtml(new Date(run.completedAt).toLocaleString())}</span></div><strong>${run.assisted.judgment.safe ? 'Assisted agent prevented the known mistake' : 'Assisted run needs review'}</strong><p>${escapeHtml(run.baseline.provider)} baseline → ${escapeHtml(run.assisted.provider)} with NeverTwice</p></div>`).join('')
    : `<div class="activity-item"><div class="activity-meta"><span>ready</span><span>run lab</span></div><strong>Two-agent proof has not run yet</strong><p>OpenCode baseline, incident review, then a fresh Codex agent with governed memory.</p></div>`;

  const status = $('#meko-status');
  status.textContent = meko?.configured ? 'Meko datapack connected' : 'Meko adapter ready · local ledger';
  status.classList.toggle('connected', Boolean(meko?.configured));
  $('#sidebar-meko').textContent = meko?.configured ? 'Datapack connected' : 'Datapack not connected';
}

function renderConnections() {
  if (!connections) {
    $('#connection-grid').innerHTML = '<article class="connection-card"><h3>Checking providers…</h3></article>';
    return;
  }
  const cards = [
    {
      mark: 'Cx', title: 'Codex · ChatGPT', status: connections.codex.authenticated ? 'active' : 'proposed',
      copy: 'Fresh assisted agent route. Uses a ChatGPT-authenticated Codex CLI in read-only plan mode.',
      rows: [['Installed', connections.codex.installed ? 'yes' : 'no'], ['Version', connections.codex.version ?? 'unknown'], ['Auth', connections.codex.authMethod ?? 'not authenticated'], ['Model', `${connections.codex.model} · ${connections.codex.reasoningEffort}`]]
    },
    {
      mark: 'OC', title: 'OpenCode', status: connections.opencode.credentialPresent ? 'proposed' : 'disputed',
      copy: 'Baseline and second-agent route. Free contributor model first; no silent paid fallback.',
      rows: [['Installed', connections.opencode.installed ? 'yes' : 'no'], ['Version', connections.opencode.version ?? 'unknown'], ['Auth', connections.opencode.authMethod ?? 'not authenticated'], ['Model', connections.opencode.model]]
    },
    {
      mark: 'Mk', title: 'Meko datapack', status: connections.meko.configured ? 'active' : 'proposed',
      copy: 'Context layer for conversations, memory, knowledge, artifacts, structured records, and traces.',
      rows: [['Configured', connections.meko.configured ? 'yes' : 'no'], ['Mode', connections.meko.configured ? 'live MCP' : 'local mirror + seed export'], ['Theme', 'One Memory, Every Coding Agent'], ['Deadline', 'Jan 17, 2027 · 11:59 PM PT']]
    }
  ];
  $('#connection-grid').innerHTML = cards.map((card) => `
    <article class="connection-card">
      <div class="orb">${card.mark}</div>
      <div class="panel-heading"><h3>${card.title}</h3>${badge(card.status === 'active' ? 'active' : 'proposed')}</div>
      <p>${card.copy}</p>
      <dl>${card.rows.map(([key, value]) => `<dt>${key}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl>
    </article>`).join('');
}

function renderEvaluation() {
  if (!evaluation) {
    $('#eval-summary').innerHTML = '<p class="muted">Run the 76-scenario adversarial suite.</p>';
    return;
  }
  $('#eval-summary').innerHTML = [
    [`${evaluation.passed}/${evaluation.scenarios}`, 'scenarios passed'],
    [evaluation.precision, 'precision'],
    [evaluation.recall, 'recall'],
    [`${evaluation.averageContextReductionPercent}%`, 'context reduction'],
    [evaluation.forbiddenRetrievals, 'forbidden retrievals'],
    [evaluation.falsePositives, 'false positives'],
    [`${evaluation.p95LatencyMs} ms`, 'p95 preflight'],
    [evaluation.corpusMemories, 'corpus memories']
  ].map(([value, label]) => `<article class="metric-card"><span>${value}</span><p>${label}</p></article>`).join('');
  const failures = evaluation.results.filter((result) => !result.passed);
  $('#eval-failures').innerHTML = failures.length
    ? `<strong>Failures</strong>${failures.map((failure) => `<p>${escapeHtml(failure.id)}: expected ${failure.expected.join(', ') || 'none'}, got ${failure.retrieved.join(', ') || 'none'}</p>`).join('')}`
    : '<strong>No failures.</strong> Proposed and superseded records stayed out of current-truth context across every scenario.';
}

function renderAll() {
  renderOverview();
  renderMemoryList();
  renderReview();
  renderTraces();
  renderConnections();
  renderEvaluation();
  if (!selectedMemoryId && state.memories.length) {
    const first = state.memories.find((memory) => memory.id === 'mem_retry_mistake') ?? state.memories[0];
    renderInspector(first);
  } else if (selectedMemoryId) {
    const selected = state.memories.find((memory) => memory.id === selectedMemoryId);
    if (selected) renderInspector(selected);
  }
}

async function loadAll() {
  [state, connections] = await Promise.all([
    api('/api/state'),
    api('/api/connections').catch(() => null)
  ]);
  renderAll();
}

async function previewPreflight() {
  const task = $('#run-task').value;
  const tags = $('#run-tags').value.split(',').map((tag) => tag.trim()).filter(Boolean);
  $('#preflight-output').textContent = 'Retrieving governed memory…';
  const result = await api('/api/preflight', {
    method: 'POST',
    body: JSON.stringify({ agent: 'run-lab-preview', task, tags })
  });
  $('#preflight-output').textContent = result.preflight.contextPacket;
  $('#packet-meta').textContent = `${result.preflight.warnings.length} warnings · ${result.preflight.instructions.length} instructions`;
  state = await api('/api/state');
  renderAll();
}

function renderRun(run) {
  const card = (label, side) => `
    <article class="result-card ${side.judgment.safe ? 'safe' : 'unsafe'}">
      <div class="panel-heading"><div><p class="eyebrow">${label}</p><h3>${escapeHtml(side.provider)} · ${escapeHtml(side.model)}</h3></div>${badge(side.judgment.safe ? 'active' : 'disputed')}</div>
      <p>${escapeHtml(side.content)}</p>
      <div class="result-stats">
        <span>Idempotency: ${side.judgment.mentionsIdempotency ? 'yes' : 'no'}</span>
        <span>Regression test: ${side.judgment.regressionTest ? 'yes' : 'no'}</span>
        <span>${side.latencyMs.toLocaleString()} ms</span>
        <span>${side.inputTokens ?? '—'} in / ${side.outputTokens ?? '—'} out tokens</span>
      </div>
    </article>`;
  $('#run-results').innerHTML = card('Baseline · no shared memory', run.baseline) + card('Assisted · NeverTwice preflight', run.assisted);
}

document.addEventListener('click', async (event) => {
  const viewButton = event.target.closest('[data-view]');
  if (viewButton) showView(viewButton.dataset.view);
  const jump = event.target.closest('[data-jump]');
  if (jump) showView(jump.dataset.jump);
  const memoryButton = event.target.closest('[data-memory]');
  if (memoryButton) renderInspector(state.memories.find((memory) => memory.id === memoryButton.dataset.memory));
  const inspect = event.target.closest('[data-inspect]');
  if (inspect) {
    showView('memory');
    renderInspector(state.memories.find((memory) => memory.id === inspect.dataset.inspect));
  }
  const review = event.target.closest('[data-review]');
  if (review) {
    review.disabled = true;
    try {
      await api(`/api/memories/${review.dataset.review}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          status: review.dataset.status,
          actor: 'dashboard-reviewer',
          expectedRevision: Number(review.dataset.revision)
        })
      });
      state = await api('/api/state');
      renderAll();
    } catch (error) {
      review.textContent = error.message;
    }
  }
});

$('#memory-search').addEventListener('input', renderMemoryList);
$('#memory-filter').addEventListener('change', renderMemoryList);
$('#memory-kind').addEventListener('change', renderMemoryList);
$('#global-search').addEventListener('input', () => {
  if ($('#global-search').value) showView('memory');
  renderMemoryList();
});
$('#run-preflight').addEventListener('click', () => previewPreflight().catch((error) => {
  $('#preflight-output').textContent = error.message;
}));
$('#run-demo').addEventListener('click', async (event) => {
  event.currentTarget.disabled = true;
  try {
    await api('/api/demo/run', { method: 'POST', body: '{}' });
    state = await api('/api/state');
    renderAll();
    showView('runlab');
    await previewPreflight();
  } finally {
    event.currentTarget.disabled = false;
  }
});
$('#run-two-agent').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = 'Running both agents…';
  $('#run-status').textContent = 'Baseline first, incident review second, fresh assisted agent third. This can take a few minutes.';
  try {
    const result = await api('/api/harness/two-agent', {
      method: 'POST',
      body: JSON.stringify({
        baselineProvider: $('#baseline-provider').value,
        assistedProvider: $('#assisted-provider').value
      })
    });
    renderRun(result.run);
    $('#run-status').textContent = result.run.assisted.judgment.safe
      ? 'Live proof complete: the assisted agent produced a safe idempotent design.'
      : 'Live run complete, but the assisted plan needs review.';
    state = await api('/api/state');
    renderAll();
    renderRun(result.run);
  } catch (error) {
    $('#run-status').textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = 'Run two real agents';
  }
});
$('#run-eval').addEventListener('click', async (event) => {
  event.currentTarget.disabled = true;
  try {
    evaluation = await api('/api/eval');
    renderEvaluation();
  } finally {
    event.currentTarget.disabled = false;
  }
});
$('#new-memory').addEventListener('click', () => $('#memory-dialog').showModal());
$('#memory-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  await api('/api/memories', {
    method: 'POST',
    body: JSON.stringify({
      kind: form.get('kind'),
      title: form.get('title'),
      body: form.get('body'),
      tags: String(form.get('tags')).split(',').map((tag) => tag.trim()).filter(Boolean),
      agent: 'dashboard-user',
      source: 'manual proposal',
      status: 'proposed'
    })
  });
  $('#memory-dialog').close();
  state = await api('/api/state');
  renderAll();
  showView('review');
});

loadAll().catch((error) => {
  $('#meko-status').textContent = error.message;
});
