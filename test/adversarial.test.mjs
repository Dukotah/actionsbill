// Adversarial / robustness tests added during QA. These lock in fixes for
// non-array input, non-finite numbers, negative/blank fields, and formatting
// of degenerate values.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBill,
  computeWorkflow,
  formatMoney,
  formatMinutes,
} from '../src/compute.js';

// ---- computeBill must never throw on bad input -----------------------------

test('computeBill: non-array workflows does not throw, yields empty bill', () => {
  for (const bad of ['notarray', 42, {}, null, undefined, true]) {
    const bill = computeBill(bad, { plan: 'free', isPrivate: true, seats: 1 });
    assert.equal(bill.lines.length, 0);
    assert.equal(bill.totalMonthly, 0);
    assert.equal(bill.grossCostPerMonth, 0);
  }
});

test('computeBill: options omitted entirely defaults to free/private', () => {
  const bill = computeBill([
    { name: 'CI', minutes: 5, runsPerDay: 1, os: 'linux', parallelJobs: 1 },
  ]);
  assert.equal(bill.plan, 'free');
  assert.equal(bill.isPrivate, true);
  assert.equal(bill.seats, 1);
});

// ---- non-finite inputs are rejected, not silently zeroed -------------------

test('computeBill: Infinity minutes is rejected (no silent $0 line)', () => {
  const bill = computeBill(
    [{ name: 'X', minutes: Infinity, runsPerDay: 1, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.equal(bill.lines.length, 0);
});

test('computeBill: NaN minutes is rejected', () => {
  const bill = computeBill(
    [{ name: 'X', minutes: NaN, runsPerDay: 5, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.equal(bill.lines.length, 0);
});

test('computeBill: negative runsPerDay drops the workflow', () => {
  const bill = computeBill(
    [{ name: 'X', minutes: 5, runsPerDay: -10, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.equal(bill.lines.length, 0);
});

test('computeBill: blank/NaN runsPerDay is treated as zero, not dropped', () => {
  const bill = computeBill(
    [{ name: 'X', minutes: 5, runsPerDay: NaN, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.equal(bill.lines.length, 1);
  assert.equal(bill.lines[0].runsPerDay, 0);
  assert.equal(bill.grossCostPerMonth, 0);
});

// ---- computeWorkflow numeric hardening -------------------------------------

test('computeWorkflow: Infinity parallelJobs falls back to 1 (no Infinity cost)', () => {
  const r = computeWorkflow(
    { minutes: 5, runsPerDay: 1, os: 'linux', parallelJobs: Infinity },
    { isPrivate: true }
  );
  assert.equal(r.parallelJobs, 1);
  assert.ok(Number.isFinite(r.costPerRun));
});

test('computeWorkflow: string parallelJobs coerces safely', () => {
  const r = computeWorkflow(
    { minutes: 5, runsPerDay: 1, os: 'linux', parallelJobs: '10; DROP TABLE' },
    { isPrivate: true }
  );
  // "10; DROP TABLE" is not a finite number -> falls back to 1.
  assert.equal(r.parallelJobs, 1);
});

test('computeWorkflow: fractional parallelJobs floors to whole jobs', () => {
  const r = computeWorkflow(
    { minutes: 5, runsPerDay: 1, os: 'linux', parallelJobs: 2.9 },
    { isPrivate: true }
  );
  assert.equal(r.parallelJobs, 2);
});

test('computeWorkflow: unknown OS string defaults to Linux billing', () => {
  const r = computeWorkflow(
    { minutes: 5, runsPerDay: 1, os: '<script>', parallelJobs: 1 },
    { isPrivate: true }
  );
  assert.equal(r.os, 'linux');
});

// ---- formatting degenerate values ------------------------------------------

test('formatMoney: non-finite values render as $0.00, never "$∞"', () => {
  assert.equal(formatMoney(Infinity), '$0.00');
  assert.equal(formatMoney(-Infinity), '$0.00');
  assert.equal(formatMoney(NaN), '$0.00');
});

test('formatMinutes: non-finite values render as 0 min, never "∞ min"', () => {
  assert.equal(formatMinutes(Infinity), '0 min');
  assert.equal(formatMinutes(NaN), '0 min');
});

test('formatMoney: huge finite amount still formats with commas', () => {
  assert.equal(formatMoney(1e6), '$1,000,000.00');
});

// ---- overage math stays bounded and consistent -----------------------------

test('computeBill: overage cost never exceeds gross monthly cost', () => {
  const bill = computeBill(
    [{ name: 'Heavy', minutes: 500, runsPerDay: 50, os: 'macos', parallelJobs: 8 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.ok(bill.overageCost <= bill.grossCostPerMonth + 1e-6);
  assert.ok(Number.isFinite(bill.totalMonthly));
});

test('computeBill: injection-y name is preserved verbatim in the data layer', () => {
  // The compute layer must not mangle names; escaping is the view layer's job.
  const bill = computeBill(
    [{ name: '<img src=x onerror=alert(1)>', minutes: 5, runsPerDay: 1, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.equal(bill.lines[0].name, '<img src=x onerror=alert(1)>');
});
