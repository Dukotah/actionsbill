// UI glue for ActionsBill. This is the ONLY file that touches the DOM.
// All cost math lives in ./compute.js and ./tips.js (pure, node-testable).

import { computeBill, compareOS, formatMoney, formatMinutes } from './compute.js';
import { buildTips } from './tips.js';
import {
  RUNNERS,
  PLANS,
  PRICING_UPDATED,
  PRICING_SOURCES,
  PRICING_NOTE,
} from '../data/pricing.js';
import { EXAMPLES, emptyWorkflow } from '../data/examples.js';
import { parseWorkflowYaml } from './parseWorkflow.js';
import { encodeState, decodeState } from './share.js';

const $ = (sel, root = document) => root.querySelector(sel);

// Mutable UI state.
const state = {
  plan: 'free',
  isPrivate: true,
  seats: 1,
  workflows: [
    { name: 'CI', minutes: 4, runsPerDay: 6, os: 'linux', parallelJobs: 1 },
    { name: 'Nightly build', minutes: 10, runsPerDay: 1, os: 'linux', parallelJobs: 1 },
  ],
};

// ---- rendering the workflow input rows ------------------------------------

function osOptions(selected) {
  return Object.values(RUNNERS)
    .map(
      (r) =>
        `<option value="${r.id}"${r.id === selected ? ' selected' : ''}>${r.label}</option>`
    )
    .join('');
}

function renderWorkflowRows() {
  const list = $('#wf-list');
  list.innerHTML = '';
  state.workflows.forEach((wf, i) => {
    const row = document.createElement('div');
    row.className = 'wf-row';
    row.innerHTML = `
      <input type="text" aria-label="Workflow name" data-i="${i}" data-k="name"
             placeholder="Workflow name" value="${escapeAttr(wf.name)}">
      <input type="number" aria-label="Minutes per run" data-i="${i}" data-k="minutes"
             min="0" step="0.5" value="${wf.minutes}">
      <input type="number" aria-label="Runs per day" data-i="${i}" data-k="runsPerDay"
             min="0" step="1" value="${wf.runsPerDay}">
      <select aria-label="Operating system" data-i="${i}" data-k="os">${osOptions(wf.os)}</select>
      <input type="number" aria-label="Parallel jobs" data-i="${i}" data-k="parallelJobs"
             min="1" step="1" value="${wf.parallelJobs}">
      <button class="remove" data-remove="${i}" aria-label="Remove workflow"
              title="Remove workflow">&times;</button>
    `;
    list.appendChild(row);
  });
}

// Full HTML escape, safe for both element-text and double-quoted attribute
// contexts. Escapes & first so already-escaped entities are not double-counted
// out of order. Used everywhere user-supplied strings enter innerHTML.
function escapeAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---- reading state back from the DOM --------------------------------------

function syncGlobalsFromDom() {
  state.plan = $('#plan').value;
  state.isPrivate = $('#repo').value === 'private';
  state.seats = Math.max(1, parseInt($('#seats').value, 10) || 1);
}

function onWorkflowInput(e) {
  const el = e.target;
  const i = el.dataset.i;
  const k = el.dataset.k;
  if (i == null || k == null) return;
  const wf = state.workflows[Number(i)];
  if (!wf) return;
  if (k === 'name' || k === 'os') {
    wf[k] = el.value;
  } else {
    wf[k] = Number(el.value);
  }
  render();
}

// ---- rendering results ----------------------------------------------------

function render() {
  syncGlobalsFromDom();
  const bill = computeBill(state.workflows, {
    plan: state.plan,
    isPrivate: state.isPrivate,
    seats: state.seats,
  });

  renderHeadline(bill);
  renderSummary(bill);
  renderAllowance(bill);
  renderBreakdown(bill);
  renderPlanCards();
  renderOsCompare(bill);
  renderTips(bill);
  updatePermalink();
}

// ---- permalink (share) state ----------------------------------------------

// Debounced write of the current state into the URL hash, so a reload or a
// copied link reproduces the exact bill. History is replaced, not pushed, so
// the back button is not flooded on every keystroke.
let permalinkTimer = null;
function updatePermalink() {
  if (typeof window === 'undefined' || !window.history) return;
  clearTimeout(permalinkTimer);
  permalinkTimer = setTimeout(() => {
    try {
      const hash = encodeState(state);
      window.history.replaceState(null, '', '#' + hash);
    } catch {
      /* never let a share-link failure break the calculator */
    }
  }, 150);
}

function currentShareUrl() {
  const base = window.location.href.split('#')[0];
  return base + '#' + encodeState(state);
}

async function copyShareLink(btn) {
  const url = currentShareUrl();
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(url);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    // Fallback: reflect the link into the address bar so the user can copy it.
    try {
      window.history.replaceState(null, '', '#' + encodeState(state));
    } catch {
      /* ignore */
    }
  }
  if (btn) {
    const original = btn.dataset.label || btn.textContent;
    btn.dataset.label = original;
    btn.textContent = ok ? 'Link copied ✓' : 'Copy from address bar';
    setTimeout(() => {
      btn.textContent = original;
    }, 1800);
  }
}

function renderHeadline(bill) {
  const head = $('#headline');
  head.classList.toggle('over', !bill.withinAllowance && bill.totalMonthly > 0);
  $('#total-monthly').textContent = formatMoney(bill.totalMonthly);
  const sub = $('#headline-sub');
  if (!bill.isPrivate) {
    sub.textContent = 'Public repo — standard runners are free.';
  } else if (bill.withinAllowance && bill.subscriptionCost === 0) {
    sub.textContent = 'Fully covered by your included minutes. No Actions bill.';
  } else if (bill.overageCost > 0) {
    sub.textContent =
      `${formatMoney(bill.overageCost)} Actions overage` +
      (bill.subscriptionCost > 0
        ? ` + ${formatMoney(bill.subscriptionCost)} plan subscription`
        : '');
  } else {
    sub.textContent =
      bill.subscriptionCost > 0
        ? `${formatMoney(bill.subscriptionCost)} plan subscription, usage within allowance`
        : 'Within your included minutes.';
  }
}

function renderSummary(bill) {
  $('#stat-per-run').textContent = formatMoney(bill.grossCostPerRun);
  $('#stat-per-day').textContent = formatMoney(bill.grossCostPerDay);
  $('#stat-annual').textContent = formatMoney(bill.totalAnnual);
  $('#stat-minutes').textContent = formatMinutes(bill.allowanceMinutesUsed);
}

function renderAllowance(bill) {
  const box = $('#allowance');
  if (!bill.isPrivate || bill.includedMinutes === 0) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const pct = bill.allowancePctUsed;
  $('#allowance-used').textContent = formatMinutes(bill.allowanceMinutesUsed);
  $('#allowance-total').textContent = formatMinutes(bill.includedMinutes);
  const bar = $('#allowance-bar');
  bar.classList.toggle('over', bill.overageMinutes > 0);
  $('#allowance-fill').style.width = `${pct}%`;
  const remaining = $('#allowance-remaining');
  if (bill.overageMinutes > 0) {
    remaining.textContent = `${formatMinutes(bill.overageMinutes)} over your allowance`;
  } else {
    remaining.textContent = `${formatMinutes(bill.allowanceRemaining)} remaining`;
  }
}

function renderBreakdown(bill) {
  const tbody = $('#breakdown-body');
  tbody.innerHTML = '';
  if (bill.lines.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="color:var(--muted)">Add a workflow to see a breakdown.</td></tr>';
    return;
  }
  for (const l of bill.lines) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeAttr(l.name)} <span style="color:var(--muted)">(${l.osLabel})</span></td>
      <td class="num">${formatMoney(l.costPerRun)}</td>
      <td class="num">${l.runsPerDay}/day</td>
      <td class="num">${formatMinutes(l.billedMinutesPerMonth)}</td>
      <td class="num">${formatMoney(l.costPerMonth)}</td>
    `;
    tbody.appendChild(tr);
  }
  const total = document.createElement('tr');
  total.className = 'total';
  total.innerHTML = `
    <td>Total (list price)</td>
    <td class="num">${formatMoney(bill.grossCostPerRun)}</td>
    <td></td>
    <td class="num">${formatMinutes(bill.rawBilledMinutes)}</td>
    <td class="num">${formatMoney(bill.grossCostPerMonth)}</td>
  `;
  tbody.appendChild(total);
}

function renderPlanCards() {
  const box = $('#plan-cards');
  box.innerHTML = '';
  for (const plan of Object.values(PLANS)) {
    // Estimate this plan's total for the current workflows.
    const est = computeBill(state.workflows, {
      plan: plan.id,
      isPrivate: state.isPrivate,
      seats: state.seats,
    });
    const card = document.createElement('div');
    card.className = 'plan-card' + (plan.id === state.plan ? ' active' : '');
    const price = plan.seatPrice === 0 ? 'Free' : `$${plan.seatPrice}/user/mo`;
    card.innerHTML = `
      <div class="pc-top">
        <span class="pc-name">${plan.label}</span>
        <span class="pc-price">${price}</span>
      </div>
      <div class="pc-meta">${formatMinutes(plan.includedMinutes)} included / mo</div>
      <div class="pc-est">Your bill: <strong>${formatMoney(est.totalMonthly)}/mo</strong></div>
    `;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Select ${plan.label} plan`);
    const pick = () => {
      $('#plan').value = plan.id;
      render();
    };
    card.addEventListener('click', pick);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pick();
      }
    });
    box.appendChild(card);
  }
}

// Same workflows priced on Ubuntu vs Windows vs macOS, side by side, so the
// "macOS is 10x" lesson is concrete for the exact workflows entered.
function renderOsCompare(bill) {
  const box = $('#os-compare');
  const tbody = $('#os-compare-body');
  if (!box || !tbody) return;
  if (!bill.isPrivate || bill.lines.length === 0) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  tbody.innerHTML = '';
  const rows = compareOS(state.workflows, {
    plan: state.plan,
    isPrivate: state.isPrivate,
    seats: state.seats,
  });
  for (const r of rows) {
    const tr = document.createElement('tr');
    const mult =
      r.multiplier >= 1
        ? `${r.multiplier.toFixed(r.multiplier < 10 ? 1 : 0)}×`
        : '1×';
    tr.innerHTML = `
      <td>${escapeAttr(r.osLabel)}</td>
      <td class="num">${formatMoney(r.grossCostPerMonth)}</td>
      <td class="num">${mult}</td>
    `;
    tbody.appendChild(tr);
  }
}

function renderTips(bill) {
  const ul = $('#tips');
  ul.innerHTML = '';
  const tips = buildTips(bill);
  for (const t of tips) {
    const li = document.createElement('li');
    li.className = `tip ${t.impact}`;
    let html = `
      <div class="tt">${escapeAttr(t.title)} <span class="badge">${t.impact}</span></div>
      <div class="td">${escapeAttr(t.detail)}</div>
    `;
    if (t.yaml) {
      html += `
      <div class="tip-yaml">
        <button type="button" class="btn tiny copy-yaml">Copy YAML</button>
        <pre><code>${escapeAttr(t.yaml)}</code></pre>
      </div>`;
    }
    li.innerHTML = html;
    if (t.yaml) {
      const btn = li.querySelector('.copy-yaml');
      btn.addEventListener('click', () => copyText(t.yaml, btn, 'Copy YAML'));
    }
    ul.appendChild(li);
  }
}

async function copyText(text, btn, label) {
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (btn) {
    btn.textContent = ok ? 'Copied ✓' : 'Copy failed';
    setTimeout(() => {
      btn.textContent = label;
    }, 1500);
  }
}

// ---- workflow add/remove/examples -----------------------------------------

function addWorkflow() {
  const wf = emptyWorkflow();
  wf.name = `Workflow ${state.workflows.length + 1}`;
  state.workflows.push(wf);
  renderWorkflowRows();
  render();
}

function removeWorkflow(i) {
  state.workflows.splice(i, 1);
  renderWorkflowRows();
  render();
}

function loadExample(key) {
  const ex = EXAMPLES[key];
  if (!ex) return;
  state.plan = ex.plan;
  state.isPrivate = ex.isPrivate;
  state.seats = ex.seats;
  state.workflows = ex.workflows.map((w) => ({ ...w }));
  $('#plan').value = ex.plan;
  $('#repo').value = ex.isPrivate ? 'private' : 'public';
  $('#seats').value = ex.seats;
  renderWorkflowRows();
  render();
}

// ---- paste-your-workflow-YAML import --------------------------------------

function importYaml(text) {
  const status = $('#yaml-status');
  const { workflows, warnings } = parseWorkflowYaml(text, {
    minutes: 5,
    runsPerDay: 5,
  });
  if (workflows.length === 0) {
    if (status) {
      status.textContent =
        (warnings[0] || 'Could not find any jobs.') +
        ' Paste a full workflow file (with a jobs: block).';
      status.className = 'yaml-status err';
    }
    return;
  }
  state.workflows = workflows;
  renderWorkflowRows();
  render();
  if (status) {
    const n = workflows.length;
    status.textContent =
      `Imported ${n} job${n === 1 ? '' : 's'}. ` +
      'Set minutes/run and runs/day for each — those are not in the YAML.' +
      (warnings.length ? ' (' + warnings.join(' ') + ')' : '');
    status.className = 'yaml-status ok';
  }
}

function renderExampleChips() {
  const box = $('#examples');
  box.innerHTML = '';
  for (const [key, ex] of Object.entries(EXAMPLES)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = ex.label;
    b.addEventListener('click', () => loadExample(key));
    box.appendChild(b);
  }
}

// ---- init -----------------------------------------------------------------

// Apply a decoded state object onto the live state + form controls.
function applyState(next) {
  if (!next) return;
  state.plan = next.plan;
  state.isPrivate = next.isPrivate;
  state.seats = next.seats;
  state.workflows = next.workflows.map((w) => ({ ...w }));
  $('#plan').value = state.plan;
  $('#repo').value = state.isPrivate ? 'private' : 'public';
  $('#seats').value = state.seats;
}

export function init() {
  // Pricing update date stamp + verifiable sources.
  const stamp = $('#pricing-date');
  if (stamp) stamp.textContent = PRICING_UPDATED;
  const note = $('#pricing-note');
  if (note) note.textContent = PRICING_NOTE;
  const calcLink = $('#src-calculator');
  if (calcLink) calcLink.href = PRICING_SOURCES.calculator;
  const docsLink = $('#src-docs');
  if (docsLink) docsLink.href = PRICING_SOURCES.billingDocs;

  // Hydrate from a shared permalink if present (falls back to defaults).
  if (typeof window !== 'undefined' && window.location && window.location.hash) {
    const decoded = decodeState(window.location.hash);
    if (decoded && decoded.workflows.length > 0) applyState(decoded);
  }

  renderExampleChips();
  renderWorkflowRows();

  $('#wf-list').addEventListener('input', onWorkflowInput);
  $('#wf-list').addEventListener('change', onWorkflowInput);
  $('#wf-list').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove]');
    if (rm) removeWorkflow(Number(rm.dataset.remove));
  });

  $('#add-workflow').addEventListener('click', addWorkflow);
  for (const id of ['plan', 'repo', 'seats']) {
    $(`#${id}`).addEventListener('change', render);
    $(`#${id}`).addEventListener('input', render);
  }

  // Paste-your-workflow-YAML controls.
  const importBtn = $('#yaml-import');
  if (importBtn) {
    importBtn.addEventListener('click', () => importYaml($('#yaml-input').value));
  }
  const yamlInput = $('#yaml-input');
  if (yamlInput) {
    // Drag-and-drop a .yml file onto the textarea.
    yamlInput.addEventListener('dragover', (e) => {
      e.preventDefault();
      yamlInput.classList.add('drag');
    });
    yamlInput.addEventListener('dragleave', () => yamlInput.classList.remove('drag'));
    yamlInput.addEventListener('drop', (e) => {
      e.preventDefault();
      yamlInput.classList.remove('drag');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        yamlInput.value = String(reader.result || '');
        importYaml(yamlInput.value);
      };
      reader.readAsText(file);
    });
  }

  // Copy-link-to-this-estimate.
  const shareBtn = $('#share-link');
  if (shareBtn) shareBtn.addEventListener('click', () => copyShareLink(shareBtn));

  render();
}
