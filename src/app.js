// UI glue for ActionsBill. This is the ONLY file that touches the DOM.
// All cost math lives in ./compute.js and ./tips.js (pure, node-testable).

import { computeBill, formatMoney, formatMinutes } from './compute.js';
import { buildTips } from './tips.js';
import { RUNNERS, PLANS, PRICING_UPDATED } from '../data/pricing.js';
import { EXAMPLES, emptyWorkflow } from '../data/examples.js';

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
  renderTips(bill);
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

function renderTips(bill) {
  const ul = $('#tips');
  ul.innerHTML = '';
  const tips = buildTips(bill);
  for (const t of tips) {
    const li = document.createElement('li');
    li.className = `tip ${t.impact}`;
    li.innerHTML = `
      <div class="tt">${escapeAttr(t.title)} <span class="badge">${t.impact}</span></div>
      <div class="td">${escapeAttr(t.detail)}</div>
    `;
    ul.appendChild(li);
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

export function init() {
  // Pricing update date stamp.
  const stamp = $('#pricing-date');
  if (stamp) stamp.textContent = PRICING_UPDATED;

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

  render();
}
