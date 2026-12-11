import './style.css';
import { address, enabled, example, liveActivity, read, receipt, submit, walletAccount } from './model.mjs';
import { contractLink, transactionLink } from './studio.mjs';
import {
  day, dispositionLabel, esc, human, instant, issueCode, kindLabel, reasonLabel, safeUrl, shortHash,
  snapshotLabel, stageLabel, time, verdictLabel,
} from './format.mjs';

const root = document.querySelector('#app');
const editor = document.querySelector('#editor');
const storageKey = 'incidentrelay-tx-' + address;
let saved = [];
try {
  saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(saved)) saved = [];
} catch {
  saved = [];
}

const query = new URLSearchParams(location.search);
const state = {
  incidents: [], incident: null, revision: null, sources: {}, loading: true, updating: false,
  error: '', detailError: '', walletError: '', wallet: '', signing: false, drawer: false,
  route: 'incidents', tab: 'timeline', milestoneIndex: 0, incidentId: Number(query.get('incident')) || example || 0,
  selectedRevision: Number(query.get('revision')) || 0, activity: saved, publicActivity: [],
};
let request = 0;
let polling = false;

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state.activity.filter(item => item.hash).slice(0, 20)));
  } catch {
    // The current page can still track transactions with browser storage disabled.
  }
}

function trackLocal(item) {
  state.activity = [item, ...state.activity].slice(0, 20);
  persist();
}

function refreshableError(error) {
  return error?.shortMessage ?? error?.message ?? 'The request could not be completed.';
}

async function connect() {
  state.walletError = '';
  try {
    state.wallet = await walletAccount(true);
    if (!state.wallet) throw new Error('Select an account in your wallet.');
    render();
    return state.wallet;
  } catch (error) {
    state.walletError = refreshableError(error);
    render();
    throw error;
  }
}

window.ethereum?.on?.('accountsChanged', accounts => {
  if (!state.wallet) return;
  state.wallet = accounts[0]?.toLowerCase() ?? '';
  render();
});

async function load(preferred = state.incidentId) {
  if (!enabled) {
    state.loading = false;
    render();
    return;
  }
  state.error = '';
  state.updating = true;
  render();
  try {
    const [sources, incidents] = await Promise.all([read('get_sources'), read('list_incidents', 0)]);
    state.sources = sources;
    state.incidents = incidents;
    if (preferred || incidents.length) {
      const id = preferred || incidents[0].id;
      const latest = state.incidents.find(item => item.id === id);
      const active = state.incident?.id === id ? state.incident : null;
      const shouldShowLatest = !state.selectedRevision || state.selectedRevision === active?.revision;
      await selectIncident(id, shouldShowLatest ? 0 : state.selectedRevision, latest);
    }
  } catch (error) {
    state.error = refreshableError(error);
  } finally {
    state.loading = false;
    state.updating = false;
    render();
  }
}

async function selectIncident(id, revision = 0, cached = null) {
  const sequence = ++request;
  state.loading = true;
  state.detailError = '';
  state.incidentId = id;
  state.selectedRevision = revision;
  render();
  try {
    const incident = cached ?? await read('get_incident', id);
    const selected = revision || incident.revision;
    if (selected > incident.revision) throw new Error('This revision is outside the finalized incident history.');
    const result = selected ? await read('get_revision', id, selected) : null;
    if (sequence !== request) return;
    state.incident = incident;
    state.revision = result;
    state.selectedRevision = selected;
    state.milestoneIndex = 0;
    const params = new URLSearchParams({ incident: String(id) });
    if (selected && selected !== incident.revision) params.set('revision', String(selected));
    history.replaceState(null, '', '?' + params);
  } catch (error) {
    if (sequence !== request) return;
    state.incident = null;
    state.revision = null;
    state.detailError = refreshableError(error);
  } finally {
    if (sequence === request) {
      state.loading = false;
      render();
    }
  }
}

function stage(item) {
  return item.stage ?? 'pending';
}

async function syncActivity() {
  if (polling || !enabled) return;
  polling = true;
  try {
    const pending = state.activity.filter(item => item.hash && stage(item) === 'pending');
    const needed = liveActivity.filter(item => {
      const known = state.publicActivity.find(record => item.hash === record.hash);
      return !known || known.stage === 'pending';
    });
    const rows = await Promise.all([...pending, ...needed].map(async item => {
      try {
        return { ...item, ...await receipt(item.hash) };
      } catch {
        return { ...item, stage: 'pending', detail: 'Receipt unavailable. StudioNet will be checked again.' };
      }
    }));
    let reload = false;
    let preferred = state.incidentId;
    for (const item of rows) {
      const index = state.activity.findIndex(local => local.hash === item.hash);
      if (index < 0) continue;
      state.activity[index] = item;
      if (item.stage === 'finalized') {
        reload = true;
        if (item.method === 'register_incident') {
          preferred = Number(item.result) || 0;
          state.selectedRevision = 0;
        }
      }
    }
    if (needed.length) {
      state.publicActivity = liveActivity.map(item =>
        rows.find(record => record.hash === item.hash)
        ?? state.publicActivity.find(record => record.hash === item.hash)
        ?? item
      );
    }
    if (rows.length) {
      persist();
      render();
    }
    if (reload) await load(preferred);
  } finally {
    polling = false;
  }
}

async function write(label, method, args) {
  if (state.signing) return;
  state.signing = true;
  render();
  let hash;
  try {
    const account = state.wallet || await connect();
    if (method !== 'register_incident' && account !== state.incident?.lead) {
      throw new Error('Connect the incident lead’s wallet to write to this incident.');
    }
    hash = await submit(account, method, args);
    trackLocal({ label, method, incident: state.incidentId, hash, stage: 'pending', detail: 'Submitted to StudioNet.' });
  } catch (error) {
    trackLocal({ label, method, incident: state.incidentId, stage: 'failed', detail: refreshableError(error) });
  } finally {
    state.signing = false;
    closeEditor();
    render();
    if (hash) void syncActivity();
  }
}

const arrow = '<span aria-hidden="true">↗</span>';
const plus = '<span aria-hidden="true">+</span>';
const refresh = '<span aria-hidden="true">↻</span>';
const roles = ['app', 'provider'];
const sourceFor = (incident, role) => state.sources[incident[role]] ?? { label: role === 'app' ? 'App team' : 'Infrastructure provider' };
const chip = (label, tone = 'neutral') => '<span class="chip ' + tone + '"><span class="chip-dot"></span>' + esc(label) + '</span>';
const verdictChip = status => chip(verdictLabel[status], status === 'CONFIRMED' ? 'green' : status === 'DISPUTED' ? 'amber' : 'neutral');
const stageChip = value => chip(stageLabel[value], value === 'finalized' ? 'green' : value === 'failed' ? 'red' : 'pending');
const extLink = (href, text, css = '') => href
  ? '<a class="' + css + '" href="' + href + '" target="_blank" rel="noreferrer">' + text + ' ' + arrow + '</a>' : '';

function sidebar() {
  return `
    <aside class="rail ${state.drawer ? 'rail-open' : ''}" aria-label="Workspace">
      <a class="brand" href="/" aria-label="IncidentRelay home">
        <span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span>IncidentRelay</span>
      </a>
      <nav class="rail-nav" aria-label="Workspace views">
        <button data-action="show-incidents" class="rail-nav-item ${state.route === 'incidents' ? 'active' : ''}" ${state.route === 'incidents' ? 'aria-current="page"' : ''}>
          <span class="nav-icon grid-icon" aria-hidden="true"></span> Incidents
        </button>
        <button data-action="show-activity" class="rail-nav-item ${state.route === 'activity' ? 'active' : ''}" ${state.route === 'activity' ? 'aria-current="page"' : ''}>
          <span class="nav-icon activity-icon" aria-hidden="true"></span> Transactions
        </button>
      </nav>
      <div class="rail-incidents">
        <div class="rail-heading"><span>Recent incidents</span><button data-action="register" class="rail-add" aria-label="Register incident" ${enabled ? '' : 'disabled'}>${plus}</button></div>
        ${state.incidents.map(i => `
          <button class="rail-incident ${state.route === 'incidents' && i.id === state.incidentId ? 'selected' : ''}" data-incident="${i.id}">
            <span class="incident-dot ${i.status === 'CLOSED' ? 'closed' : ''}"></span>
            <span><strong>${esc(i.title)}</strong><small>${issueCode(i.id)} · ${i.status === 'CLOSED' ? 'Closed' : 'Open'}</small></span>
          </button>
        `).join('') || '<p class="rail-empty">No incidents loaded</p>'}
      </div>
      <div class="rail-footer">
        <span class="rail-network"><i></i> StudioNet</span>
        ${enabled ? extLink(contractLink(address), 'Contract explorer', 'rail-link') : ''}
      </div>
    </aside>`;
}

function topbar() {
  const account = state.wallet ? shortHash(state.wallet) : 'Connect wallet';
  return `
    <header class="topbar">
      <div class="crumb">
        <button class="menu-button" data-action="menu" aria-label="Toggle incident navigation" aria-expanded="${state.drawer}"><span aria-hidden="true">☰</span></button>
        <span class="crumb-parent">Workspace</span><span class="crumb-divider" aria-hidden="true">/</span>
        <strong class="crumb-desktop">${state.route === 'activity' ? 'Transactions' : 'Incident review'}</strong>
        <strong class="crumb-mobile">IncidentRelay</strong>
      </div>
      <div class="top-actions">
        <span class="network-chip"><i></i> StudioNet</span>
        <button class="button button-small wallet" data-action="wallet" ${state.signing ? 'disabled' : ''}>
          <span class="wallet-icon" aria-hidden="true"></span><span>${esc(account)}</span>
        </button>
      </div>
    </header>`;
}

function scopeCard(i) {
  return `
    <dl class="scope-strip">
      <div><dt>Component</dt><dd>${esc(i.component)}</dd></div>
      <div><dt>Region</dt><dd>${esc(i.region)}</dd></div>
      <div class="window"><dt>Review window <span class="utc">UTC</span></dt>
        <dd>${esc(day(i.window_start))} <span class="window-times">${esc(time(i.window_start))}–${i.window_start.slice(0, 10) === i.window_end.slice(0, 10) ? '' : esc(day(i.window_end)) + ' '}${esc(time(i.window_end))}</span></dd></div>
      <div><dt>Evidence mode</dt><dd>${i.fixture ? '<span class="fixture-label">Controlled fixtures</span>' : 'Official sources'}</dd></div>
    </dl>`;
}

function nextAction(i, r) {
  const current = !r || r.id === i.revision;
  const blocking = (r?.findings ?? i.milestones).filter(item => item.status !== 'CONFIRMED');
  const names = [...new Set(blocking.map(item => kindLabel[item.kind] ?? item.kind))].join(', ');
  const isBlocked = !r || blocking.length > 0;
  const closed = i.status === 'CLOSED';
  const tone = closed || !isBlocked ? 'green' : 'amber';
  const writeDisabled = state.signing || state.loading || hasPending(i.id) ? 'disabled' : '';
  if (!current) {
    return `<section class="next-action history-notice"><span class="callout-icon" aria-hidden="true">◷</span>
      <div><strong>Viewing revision ${r.id}</strong><p>Revision ${i.revision} contains the current finalized findings.</p></div>
      <button class="button button-small" data-action="latest">Go to latest revision</button></section>`;
  }
  const heading = closed ? 'Incident closed' : isBlocked ? 'Closure blocked' : 'Ready to close';
  const detail = closed ? 'All required milestones were confirmed in the closing revision.'
    : !r ? 'Add pinned updates from both sources to finalize the first revision.'
    : isBlocked ? names + (blocking.length === 1 ? ' still requires review.' : ' still require review.')
    : 'Both sources confirm every required milestone.';
  return `<section class="next-action ${tone}" aria-label="Closure status">
    <span class="callout-icon" aria-hidden="true">${closed || !isBlocked ? '✓' : '!'}</span>
    <div class="callout-copy"><strong>${heading}</strong><p>${esc(detail)}</p></div>
    ${closed ? '' : isBlocked
      ? `<button class="button button-primary" data-action="evidence" ${writeDisabled}>${plus} Add evidence</button>`
      : `<div class="ready-actions">
        <button class="button" data-action="evidence" ${writeDisabled}>${plus} Add evidence</button>
        <button class="button button-primary" data-action="close" ${writeDisabled}>Close incident ${arrow}</button>
      </div>`}
  </section>`;
}

function hasPending(id) {
  return state.activity.some(item => stage(item) === 'pending' && item.incident === id && item.method !== 'register_incident');
}

function evidenceCard(i, r, role, finding) {
  const source = sourceFor(i, role);
  const citations = finding.citations.filter(item => item.role === role);
  const active = (r?.verification ?? []).filter(item => item.source === i[role]);
  const trouble = active.filter(item => item.status !== 'VERIFIED');
  return `<article class="evidence-card ${role}">
    <header class="evidence-card-head">
      <span class="source-symbol" aria-hidden="true">${role === 'app' ? '▤' : '◈'}</span>
      <span><strong>${esc(source.label)}</strong><small>${source.fixture ? 'Controlled fixture' : 'Official source'}</small></span>
    </header>
    ${citations.length ? citations.map(citation => {
      const ref = r?.refs.find(item => item.id === citation.snapshot);
      return `<div class="cited-update">
        <span class="assertion ${citation.state === finding.target ? 'positive' : ''}">${esc(human(citation.state))}</span>
        <blockquote>“${esc(citation.excerpt)}”</blockquote>
        <dl class="update-times">
          <div><dt>Event</dt><dd title="${esc(instant(citation.event_at))}">${esc(time(citation.event_at))} UTC</dd></div>
          <div><dt>Posted</dt><dd title="${esc(instant(citation.posted_at))}">${esc(time(citation.posted_at))} UTC</dd></div>
        </dl>
        ${ref ? extLink(safeUrl(ref.url), 'Open pinned update', 'evidence-link') : ''}
      </div>`;
    }).join('') : `<div class="card-empty">
      <p>${trouble.length ? 'Snapshot verification failed.' : 'No verified update for this milestone.'}</p>
      ${trouble.map(item => {
        const ref = r.refs.find(ref => ref.id === item.snapshot);
        return `<p>${esc(snapshotLabel[item.status])} ${ref ? extLink(safeUrl(ref.url), 'Snapshot ' + ref.id, 'evidence-link') : ''}</p>`;
      }).join('')}
    </div>`}
  </article>`;
}

function timeline(i, r) {
  const findings = r?.findings ?? i.milestones.map(item => ({
    ...item, status: 'INSUFFICIENT EVIDENCE', reason: 'MISSING_SOURCE', citations: [],
  }));
  const focused = findings[state.milestoneIndex] ?? findings[0];
  return `
    <div class="timeline-layout">
      <section class="timeline-list" aria-label="Required milestones">
        ${findings.map((item, index) => `<button class="milestone ${item === focused ? 'focused' : ''}" data-milestone="${index}" aria-pressed="${item === focused}">
          <span class="timeline-point"></span><span>
            <time datetime="${esc(item.at)}">${esc(day(item.at))} · ${esc(time(item.at))} UTC</time>
            <strong>${esc(kindLabel[item.kind])}</strong>
            ${verdictChip(item.status)}
          </span>
        </button>`).join('')}
      </section>
      <section class="comparison" aria-labelledby="comparison-title">
        <header class="comparison-head">
          <div><h3 id="comparison-title">${esc(kindLabel[focused.kind])}</h3><p>${esc(reasonLabel[focused.reason])}</p></div>
          ${verdictChip(focused.status)}
        </header>
        <div class="source-grid">${roles.map(role => evidenceCard(i, r, role, focused)).join('')}</div>
      </section>
    </div>`;
}

function evidenceView(i, r) {
  if (!r) return '<div class="content-empty">This incident has no finalized evidence.</div>';
  return `<div class="source-grid full-evidence">${roles.map(role => {
    const source = sourceFor(i, role);
    const refs = r.refs.filter(ref => ref.source === i[role]);
    return `<section class="evidence-card ${role}">
      <header class="evidence-card-head"><span class="source-symbol" aria-hidden="true">${role === 'app' ? '▤' : '◈'}</span>
        <span><strong>${esc(source.label)}</strong><small>${source.fixture ? 'Controlled fixture' : 'Official source'}</small></span></header>
      ${refs.length ? refs.map(ref => {
        const verification = r.verification.find(item => item.snapshot === ref.id);
        const updates = r.updates.filter(item => item.snapshot === ref.id);
        return `<div class="snapshot">
          <div class="snapshot-head"><strong>Snapshot ${ref.id}</strong>${chip(snapshotLabel[verification.status], verification.status === 'VERIFIED' ? 'green' : 'red')}</div>
          <div class="snapshot-meta">Captured ${esc(instant(ref.captured_at))}${ref.replaces ? ' · Replaces snapshot ' + ref.replaces : ''}</div>
          <div class="snapshot-hash"><span>SHA-256</span><code>${esc(ref.sha256)}</code></div>
          ${extLink(safeUrl(ref.url), 'Open pinned snapshot', 'evidence-link')}
          ${updates.map(update => `<details class="snapshot-update">
            <summary>${esc(update.id)} · ${esc(dispositionLabel[update.disposition] ?? human(update.state))}</summary>
            <p>“${esc(update.excerpt)}”</p>
            <p>${esc(update.component)} · ${esc(update.region)}<br>
            Event ${esc(instant(update.event_at))}<br>Posted ${esc(instant(update.posted_at))}</p>
            ${update.correction_id ? '<p>Corrected by ' + esc(update.correction_id) + '</p>' : ''}
          </details>`).join('')}
        </div>`;
      }).join('') : '<div class="card-empty">No pinned snapshots from this source.</div>'}
    </section>`;
  }).join('')}</div>`;
}

function revisionsView(i, r) {
  if (!i.revision) return '<div class="content-empty">No revisions have finalized.</div>';
  return `<div class="revision-list">${Array.from({ length: i.revision }, (_, index) => i.revision - index).map(id => `
    <button class="revision-item ${r?.id === id ? 'selected' : ''}" data-revision="${id}">
      <span><strong>Revision ${id}</strong><small>${id === i.revision ? 'Latest findings' : 'Earlier findings'}</small></span>
      ${stageChip('finalized')}<span aria-hidden="true">→</span>
    </button>
  `).join('')}</div>`;
}

function incidentView() {
  const { incident: i, revision: r } = state;
  if (state.detailError) return `<section class="empty-panel"><h1>Incident unavailable</h1><p>${esc(state.detailError)}</p><button class="button" data-action="first">View recent incidents</button></section>`;
  if (!i || (state.loading && state.incidentId !== i.id)) {
    if (state.loading) return '<section class="empty-panel" aria-busy="true"><div class="loading-ring"></div><h1>Reading finalized state</h1><p>Connecting to StudioNet.</p></section>';
    return `<section class="empty-panel"><h1>${enabled ? 'No incidents yet' : 'Connect a StudioNet contract'}</h1>
      <p>${enabled ? 'Register an incident to begin comparing evidence.' : 'Set VITE_RELAY_CONTRACT to an IncidentRelay contract address.'}</p>
      ${enabled ? '<button class="button button-primary" data-action="register">+ Register incident</button>' : ''}</section>`;
  }
  const pending = state.activity.find(item => item.incident === i.id && item.stage === 'pending');
  const lastActivity = state.activity.find(item => item.incident === i.id);
  const failed = lastActivity?.stage === 'failed' ? lastActivity : null;
  const count = r?.refs.length ?? 0;
  return `
    <section class="incident-head">
      <div class="heading-main">
        <div class="headline-meta"><span class="issue-code">${issueCode(i.id)}</span>${chip(i.status === 'CLOSED' ? 'Closed' : 'Open', i.status === 'CLOSED' ? 'green' : 'neutral')}</div>
        <h1>${esc(i.title)}</h1>
      </div>
      <div class="heading-actions">
        <button class="button icon-button" data-action="refresh" aria-label="Refresh finalized incident" ${state.updating ? 'disabled' : ''}>${refresh}</button>
        <button class="button" data-action="register" ${state.signing ? 'disabled' : ''}>${plus} <span>New incident</span></button>
      </div>
    </section>
    ${scopeCard(i)}
    ${nextAction(i, r)}
    ${pending || failed ? `<div class="local-action" role="status">${stageChip(stage(pending ?? failed))}<span>${esc((pending ?? failed).detail)}</span><button class="text-button" data-action="show-activity">View transactions ${arrow}</button></div>` : ''}
    <section class="review-work" aria-labelledby="review-title">
      <div class="section-heading">
        <h2 id="review-title">Timeline review</h2>
        <div class="revision-mark">${r ? stageChip('finalized') + '<span>Revision ' + r.id + '</span>' : '<span>No finalized revision</span>'}</div>
      </div>
      <nav class="tabs" aria-label="Incident sections">
        <button data-tab="timeline" ${state.tab === 'timeline' ? 'aria-current="page"' : ''}>Milestones</button>
        <button data-tab="evidence" ${state.tab === 'evidence' ? 'aria-current="page"' : ''}>Evidence <span>${count}</span></button>
        <button data-tab="history" ${state.tab === 'history' ? 'aria-current="page"' : ''}>Revision history</button>
      </nav>
      ${state.tab === 'timeline' ? timeline(i, r) : state.tab === 'evidence' ? evidenceView(i, r) : revisionsView(i, r)}
    </section>`;
}

function activityView() {
  const items = [...state.activity, ...state.publicActivity];
  return `<section class="incident-head"><div><h1>Transactions</h1></div>
    <button class="button" data-action="refresh-activity">${refresh} Refresh</button></section>
    <section class="activity-list">${items.length ? items.map(item => `
      <div class="activity-row">
        <div><strong>${esc(item.label)}</strong><p>${esc(item.detail ?? '')}</p>
        ${item.hash ? extLink(transactionLink(item.hash), esc(shortHash(item.hash)), 'evidence-link') : ''}</div>
        ${stageChip(stage(item))}
      </div>
    `).join('') : '<div class="content-empty">No transactions tracked in this dashboard.</div>'}</section>`;
}

function render() {
  root.innerHTML = `${sidebar()}
    <div class="workspace">${topbar()}
      <main class="page">
        ${state.error || state.walletError ? `<div class="error-bar" role="alert"><strong>${state.walletError ? 'Wallet connection' : 'StudioNet read failed'}</strong> ${esc(state.walletError || state.error)}</div>` : ''}
        ${state.signing ? '<div class="local-action" role="status">' + stageChip('pending') + ' Confirm the transaction in your wallet.</div>' : ''}
        ${state.route === 'activity' ? activityView() : incidentView()}
        <footer class="page-footer"><span>GenLayer StudioNet · Finalized contract state</span>
          ${enabled ? extLink(contractLink(address), 'View contract', 'evidence-link') : ''}</footer>
      </main>
    </div>`;
}

function sourceOptions(role) {
  return Object.values(state.sources).filter(source => source.role === role).map(source =>
    `<option value="${esc(source.id)}">${esc(source.label)}${source.fixture ? ' · Fixture' : ''}</option>`
  ).join('');
}

const timestampInput = (name, hint = '2026-06-18T10:42:00Z') =>
  `<input name="${name}" placeholder="${hint}" maxlength="25" autocomplete="off" required>`;

function milestoneInput() {
  return `<div class="form-rows milestone-input">
    <label>Milestone<select name="kind"><option value="restoration">Restoration</option><option value="impact">Impact</option><option value="mitigation">Mitigation</option></select></label>
    <label>Event time ${timestampInput('milestone_at')}</label>
    <button type="button" class="button icon-button" data-form="remove" aria-label="Remove milestone">×</button>
  </div>`;
}

function evidenceInput() {
  const i = state.incident;
  const r = state.revision;
  const unusable = r?.verification.filter(item => item.status !== 'VERIFIED') ?? [];
  return `<fieldset class="evidence-input">
    <div class="form-rows"><label>Publisher<select name="source">
      ${roles.map(role => '<option value="' + esc(i[role]) + '">' + esc(sourceFor(i, role).label) + '</option>').join('')}
    </select></label>
    <label>Captured time ${timestampInput('captured_at', '2026-06-18T11:30:00Z')}</label></div>
    <label>Public snapshot URL<input type="url" name="url" placeholder="https://" maxlength="2700" required></label>
    <label>SHA-256<input name="sha256" placeholder="64 lowercase hexadecimal characters" maxlength="64" pattern="[0-9a-f]{64}" required></label>
    <label class="file-label">Calculate SHA-256 from a local file <input type="file" data-hash-file></label>
    ${unusable.length ? `<label>Replace an unverified snapshot<select name="replaces">
      <option value="">Keep all current snapshots</option>
      ${unusable.map(item => '<option value="' + item.snapshot + '">Snapshot ' + item.snapshot + ' · ' + esc(state.sources[item.source].label) + '</option>').join('')}
    </select></label>` : ''}
    <button type="button" class="text-button" data-form="remove">Remove snapshot</button>
  </fieldset>`;
}

function modal(title, introduction, fields, action, buttonText) {
  editor.innerHTML = `
    <form data-submit="${action}">
      <div class="dialog-header"><div><h2 id="editor-title">${title}</h2><p>${introduction}</p></div>
        <button type="button" class="button icon-button" data-form="cancel" aria-label="Close dialog">×</button></div>
      <div class="dialog-body">${fields}<p class="form-error" role="alert" hidden></p></div>
      <div class="dialog-footer"><button type="button" class="button" data-form="cancel">Cancel</button>
        <button class="button button-primary" type="submit">${buttonText}</button></div>
    </form>`;
  if (!editor.open) editor.showModal();
}

function registerDialog() {
  if (!Object.values(state.sources).some(source => source.role === 'app')
    || !Object.values(state.sources).some(source => source.role === 'provider')) {
    state.error = 'This contract has no registered app and provider source pair.';
    render();
    return;
  }
  modal('Register incident', 'Set the review scope and the milestones required for closure.', `
    <label>Incident title<input name="title" maxlength="100" required placeholder="Payments API recovery"></label>
    <div class="form-rows"><label>Component<input name="component" pattern="[a-z0-9][a-z0-9\\-]{0,47}" placeholder="payments-api" required></label>
      <label>Region<input name="region" pattern="[a-z0-9][a-z0-9\\-]{0,47}" placeholder="eu-west-1" required></label></div>
    <div class="form-rows"><label>Review start ${timestampInput('window_start', '2026-06-18T10:00:00Z')}</label>
      <label>Review end ${timestampInput('window_end', '2026-06-18T11:00:00Z')}</label></div>
    <div class="form-rows"><label>App source<select name="app">${sourceOptions('app')}</select></label>
      <label>Provider source<select name="provider">${sourceOptions('provider')}</select></label></div>
    <p class="input-hint">Times use ISO 8601 with seconds and an explicit UTC offset.</p>
    <div data-form-list>${milestoneInput()}</div>
    <button type="button" class="button button-small" data-form="add-milestone">+ Add required milestone</button>
  `, 'register', 'Register incident');
}

function evidenceDialog() {
  const canRetry = state.revision?.verification.some(item => item.status !== 'VERIFIED');
  modal('Add pinned evidence', 'Validators fetch each public snapshot and verify its SHA-256 before producing a new revision.', `
    <div data-form-list>${evidenceInput()}</div>
    <div class="field-actions"><button type="button" class="button button-small" data-form="add-snapshot">+ Add snapshot</button>
      ${canRetry ? '<button type="button" class="text-button" data-form="retry">Retry unverified snapshots</button>' : ''}</div>
  `, 'evidence', 'Submit revision');
}

function closeEditor() {
  if (editor.open) editor.close();
}

function setFormError(message) {
  const node = editor.querySelector('.form-error');
  if (node) {
    node.textContent = message;
    node.hidden = !message;
  }
}

root.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action, incident, revision, tab, milestone } = button.dataset;
  if (incident) {
    state.route = 'incidents';
    state.tab = 'timeline';
    state.drawer = false;
    void selectIncident(Number(incident));
  } else if (revision) {
    state.tab = 'timeline';
    void selectIncident(state.incidentId, Number(revision), state.incident);
  } else if (tab) {
    state.tab = tab;
    render();
    root.querySelector('[data-tab="' + tab + '"]')?.focus();
  } else if (milestone != null) {
    state.milestoneIndex = Number(milestone);
    render();
    root.querySelector('[data-milestone="' + milestone + '"]')?.focus();
  } else if (action === 'menu') {
    state.drawer = !state.drawer;
    render();
    root.querySelector('.menu-button')?.focus();
  } else if (action === 'show-incidents' || action === 'show-activity') {
    state.route = action === 'show-incidents' ? 'incidents' : 'activity';
    state.drawer = false;
    if (state.route === 'activity') void syncActivity();
    render();
  } else if (action === 'first') {
    void load(state.incidents[0]?.id || 0);
  } else if (action === 'latest') {
    void selectIncident(state.incidentId, 0, state.incident);
  } else if (action === 'refresh') {
    void load();
  } else if (action === 'refresh-activity') {
    state.publicActivity = [];
    void syncActivity();
  } else if (action === 'wallet') {
    void connect().catch(() => {});
  } else if (action === 'register') {
    registerDialog();
  } else if (action === 'evidence') {
    evidenceDialog();
  } else if (action === 'close') {
    modal('Close incident', 'The contract will check the required milestones in the current revision.', '', 'close', 'Close incident');
  }
});

editor.addEventListener('click', event => {
  const button = event.target.closest('[data-form]');
  if (!button) return;
  const list = editor.querySelector('[data-form-list]');
  const action = button.dataset.form;
  if (action === 'cancel') {
    closeEditor();
  } else if (action === 'remove') {
    const field = button.closest('.milestone-input, .evidence-input');
    if (list.children.length > 1) field.remove();
  } else if (action === 'add-milestone' && list.children.length < 8) {
    list.insertAdjacentHTML('beforeend', milestoneInput());
    list.lastElementChild.querySelector('select').focus();
  } else if (action === 'add-snapshot' && list.children.length < 8) {
    list.insertAdjacentHTML('beforeend', evidenceInput());
    list.lastElementChild.querySelector('select').focus();
  } else if (action === 'retry') {
    void write('Retry evidence', 'revise', [state.incidentId, state.incident.revision, '[]']);
  }
});

editor.addEventListener('change', async event => {
  const input = event.target;
  if (!input.matches('[data-hash-file]') || !input.files?.length) return;
  try {
    const file = input.files[0];
    if (file.size > 16_384) throw new Error('The snapshot must be 16 KB or smaller.');
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    input.closest('fieldset').querySelector('[name="sha256"]').value =
      [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    setFormError('');
  } catch (error) {
    setFormError(refreshableError(error));
  }
});

editor.addEventListener('submit', event => {
  event.preventDefault();
  setFormError('');
  const form = event.target;
  const data = new FormData(form);
  if (form.dataset.submit === 'register') {
    const config = Object.fromEntries(['title', 'component', 'region', 'window_start', 'window_end', 'app', 'provider']
      .map(field => [field, data.get(field).trim()]));
    config.milestones = data.getAll('kind').map((kind, index) => ({ kind, at: data.getAll('milestone_at')[index].trim() }));
    if (state.sources[config.app].fixture !== state.sources[config.provider].fixture) {
      setFormError('Select two official sources or two controlled fixtures.');
      return;
    }
    void write('Register incident', 'register_incident', [JSON.stringify(config)]);
  } else if (form.dataset.submit === 'evidence') {
    const refs = [...form.querySelectorAll('fieldset')].map(field => {
      const ref = Object.fromEntries(['source', 'url', 'captured_at', 'sha256']
        .map(name => [name, field.querySelector('[name="' + name + '"]').value.trim()]));
      const replaces = Number(field.querySelector('[name="replaces"]')?.value);
      if (replaces) ref.replaces = replaces;
      return ref;
    });
    void write('Submit evidence revision', 'revise', [state.incidentId, state.incident.revision, JSON.stringify(refs)]);
  } else {
    void write('Close incident', 'close_incident', [state.incidentId, state.incident.revision]);
  }
});

render();
void load();
void syncActivity();
setInterval(syncActivity, 5000);
