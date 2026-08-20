import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  billedMinutes,
  getRunner,
  getPlan,
  computeWorkflow,
  computeBill,
  selfHostedBreakeven,
  cachingSavings,
  clamp,
  formatMoney,
  formatMinutes,
} from '../src/compute.js';
import {
  RUNNERS,
  PLANS,
  PLATFORM_FEE_PER_MIN,
  DAYS_PER_MONTH,
} from '../data/pricing.js';

// ---- billedMinutes ---------------------------------------------------------

test('billedMinutes rounds fractional minutes up (GitHub whole-minute billing)', () => {
  assert.equal(billedMinutes(2.1), 3);
  assert.equal(billedMinutes(4), 4);
  assert.equal(billedMinutes(0.1), 1);
});

test('billedMinutes returns 0 for non-positive or invalid input', () => {
  assert.equal(billedMinutes(0), 0);
  assert.equal(billedMinutes(-5), 0);
  assert.equal(billedMinutes(NaN), 0);
  assert.equal(billedMinutes('abc'), 0);
});

// ---- getRunner / getPlan lookups ------------------------------------------

test('getRunner returns the requested runner', () => {
  assert.equal(getRunner('windows').id, 'windows');
  assert.equal(getRunner('macos').computePerMin, 0.062);
});

test('getRunner defaults to Linux for unknown OS', () => {
  assert.equal(getRunner('solaris').id, 'linux');
  assert.equal(getRunner(undefined).id, 'linux');
});

test('getPlan returns the requested plan and defaults to free', () => {
  assert.equal(getPlan('team').id, 'team');
  assert.equal(getPlan('team').includedMinutes, 3000);
  assert.equal(getPlan('nope').id, 'free');
});

// ---- computeWorkflow -------------------------------------------------------

test('computeWorkflow: Linux cost per run uses the post-2026-cut rate (fee bundled)', () => {
  const wf = { name: 'CI', minutes: 5, runsPerDay: 1, os: 'linux', parallelJobs: 1 };
  const r = computeWorkflow(wf, { isPrivate: true });
  // 5 min * 0.006 = 0.03  (the $0.002 fee is bundled into 0.006, not added on top)
  assert.equal(r.perMinRate, 0.006);
  assert.ok(Math.abs(r.costPerRun - 0.03) < 1e-9);
});

test('computeWorkflow: Windows rate is the post-cut 0.010/min', () => {
  const wf = { minutes: 10, runsPerDay: 1, os: 'windows', parallelJobs: 1 };
  const r = computeWorkflow(wf, { isPrivate: true });
  // 10 * 0.010 = 0.10
  assert.ok(Math.abs(r.perMinRate - 0.01) < 1e-9);
  assert.ok(Math.abs(r.costPerRun - 0.1) < 1e-9);
});

test('computeWorkflow: macOS rate is the post-cut 0.062/min', () => {
  const wf = { minutes: 3, runsPerDay: 1, os: 'macos', parallelJobs: 1 };
  const r = computeWorkflow(wf, { isPrivate: true });
  // 3 * 0.062 = 0.186
  assert.ok(Math.abs(r.perMinRate - 0.062) < 1e-9);
  assert.ok(Math.abs(r.costPerRun - 0.186) < 1e-9);
});

test('computeWorkflow: parallel jobs multiply cost and minutes', () => {
  const wf = { minutes: 4, runsPerDay: 1, os: 'linux', parallelJobs: 3 };
  const r = computeWorkflow(wf, { isPrivate: true });
  assert.equal(r.jobMinutesPerRun, 12);
  // 12 * 0.006 = 0.072
  assert.ok(Math.abs(r.costPerRun - 0.072) < 1e-9);
});

test('computeWorkflow: fractional minutes are rounded up before billing', () => {
  const wf = { minutes: 2.3, runsPerDay: 1, os: 'linux', parallelJobs: 1 };
  const r = computeWorkflow(wf, { isPrivate: true });
  assert.equal(r.billedMinutesPerRun, 3);
  assert.ok(Math.abs(r.costPerRun - 0.018) < 1e-9);
});

test('computeWorkflow: public repos cost nothing and draw no allowance', () => {
  const wf = { minutes: 10, runsPerDay: 5, os: 'macos', parallelJobs: 4 };
  const r = computeWorkflow(wf, { isPrivate: false });
  assert.equal(r.costPerRun, 0);
  assert.equal(r.costPerMonth, 0);
  assert.equal(r.allowanceMinutesPerMonth, 0);
});

test('computeWorkflow: allowance multiplier applies for Windows/macOS', () => {
  const win = computeWorkflow(
    { minutes: 10, runsPerDay: 1, os: 'windows', parallelJobs: 1 },
    { isPrivate: true }
  );
  // 10 billed * 2x multiplier = 20 allowance minutes per run, *30.44 days
  assert.ok(Math.abs(win.allowanceMinutesPerMonth - 20 * DAYS_PER_MONTH) < 1e-6);
});

test('computeWorkflow: monthly = per-run * runsPerDay * days-per-month', () => {
  const wf = { minutes: 5, runsPerDay: 4, os: 'linux', parallelJobs: 1 };
  const r = computeWorkflow(wf, { isPrivate: true });
  const expected = 0.03 * 4 * DAYS_PER_MONTH; // 5 min * 0.006 = 0.03/run
  assert.ok(Math.abs(r.costPerMonth - expected) < 1e-9);
});

test('computeWorkflow: annual is 12x monthly', () => {
  const wf = { minutes: 5, runsPerDay: 2, os: 'linux', parallelJobs: 1 };
  const r = computeWorkflow(wf, { isPrivate: true });
  assert.ok(Math.abs(r.costPerYear - r.costPerMonth * 12) < 1e-9);
});

test('computeWorkflow: parallelJobs below 1 is clamped to 1', () => {
  const r = computeWorkflow(
    { minutes: 5, runsPerDay: 1, os: 'linux', parallelJobs: 0 },
    { isPrivate: true }
  );
  assert.equal(r.parallelJobs, 1);
});

// ---- computeBill -----------------------------------------------------------

test('computeBill: aggregates multiple workflows', () => {
  const bill = computeBill(
    [
      { name: 'Lint', minutes: 2, runsPerDay: 10, os: 'linux', parallelJobs: 1 },
      { name: 'Build', minutes: 8, runsPerDay: 3, os: 'linux', parallelJobs: 1 },
    ],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.equal(bill.lines.length, 2);
  assert.ok(bill.grossCostPerMonth > 0);
});

test('computeBill: usage within the free allowance produces no overage cost', () => {
  // 2 min * 5 runs/day * 30.44 = ~304 allowance min, well under 2000.
  const bill = computeBill(
    [{ name: 'CI', minutes: 2, runsPerDay: 5, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.ok(bill.allowanceMinutesUsed < bill.includedMinutes);
  assert.equal(bill.overageMinutes, 0);
  assert.equal(bill.overageCost, 0);
  assert.equal(bill.totalMonthly, 0);
  assert.equal(bill.withinAllowance, true);
});

test('computeBill: usage over the allowance produces overage cost', () => {
  // 60 min * 3 runs/day * 30.44 ~= 5479 allowance min, over the 2000 free.
  const bill = computeBill(
    [{ name: 'Heavy', minutes: 60, runsPerDay: 3, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.ok(bill.allowanceMinutesUsed > bill.includedMinutes);
  assert.ok(bill.overageMinutes > 0);
  assert.ok(bill.overageCost > 0);
  assert.ok(bill.overageCost < bill.grossCostPerMonth);
  assert.equal(bill.withinAllowance, false);
});

test('computeBill: single-OS overage bills the spilled minutes at the real rate', () => {
  // One Linux line: overage minutes * Linux rate (0.006). billed==allowance
  // minutes here (1x multiplier), so overageCost == overageMinutes * 0.006.
  const bill = computeBill(
    [{ name: 'Heavy', minutes: 60, runsPerDay: 3, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.ok(Math.abs(bill.overageCost - bill.overageMinutes * 0.006) < 1e-6);
});

test('computeBill: Team plan has a higher allowance than Free', () => {
  const wfs = [{ name: 'CI', minutes: 20, runsPerDay: 4, os: 'linux', parallelJobs: 1 }];
  const free = computeBill(wfs, { plan: 'free', isPrivate: true, seats: 1 });
  const team = computeBill(wfs, { plan: 'team', isPrivate: true, seats: 1 });
  assert.equal(free.includedMinutes, 2000);
  assert.equal(team.includedMinutes, 3000);
  // Same usage: Team leaves less overage than Free.
  assert.ok(team.overageMinutes < free.overageMinutes);
});

test('computeBill: subscription cost scales with seats on paid plans', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 1, runsPerDay: 1, os: 'linux', parallelJobs: 1 }],
    { plan: 'team', isPrivate: true, seats: 5 }
  );
  assert.equal(bill.subscriptionCost, PLANS.team.seatPrice * 5);
  assert.equal(bill.subscriptionCost, 20);
});

test('computeBill: Free plan has zero subscription cost regardless of seats', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 1, runsPerDay: 1, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 9 }
  );
  assert.equal(bill.subscriptionCost, 0);
});

test('computeBill: totalMonthly is overage plus subscription', () => {
  const bill = computeBill(
    [{ name: 'Heavy', minutes: 60, runsPerDay: 5, os: 'linux', parallelJobs: 1 }],
    { plan: 'team', isPrivate: true, seats: 3 }
  );
  assert.ok(
    Math.abs(bill.totalMonthly - (bill.overageCost + bill.subscriptionCost)) < 1e-9
  );
});

test('computeBill: public repos are free with no allowance draw', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 10, runsPerDay: 20, os: 'macos', parallelJobs: 4 }],
    { plan: 'free', isPrivate: false, seats: 1 }
  );
  assert.equal(bill.grossCostPerMonth, 0);
  assert.equal(bill.allowanceMinutesUsed, 0);
  assert.equal(bill.overageCost, 0);
  assert.equal(bill.totalMonthly, 0);
});

test('computeBill: ignores invalid/zero-minute workflows', () => {
  const bill = computeBill(
    [
      { name: 'Real', minutes: 5, runsPerDay: 3, os: 'linux', parallelJobs: 1 },
      { name: 'Bad', minutes: 0, runsPerDay: 3, os: 'linux', parallelJobs: 1 },
      { name: 'Bad2', minutes: -1, runsPerDay: 3, os: 'linux', parallelJobs: 1 },
      null,
    ],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.equal(bill.lines.length, 1);
});

test('computeBill: empty workflow list yields a zero bill', () => {
  const bill = computeBill([], { plan: 'free', isPrivate: true, seats: 1 });
  assert.equal(bill.grossCostPerMonth, 0);
  assert.equal(bill.totalMonthly, 0);
  assert.equal(bill.lines.length, 0);
  assert.equal(bill.overageMinutes, 0);
});

test('computeBill: allowancePctUsed is capped at 100', () => {
  const bill = computeBill(
    [{ name: 'Heavy', minutes: 200, runsPerDay: 10, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.equal(bill.allowancePctUsed, 100);
});

test('computeBill: seats below 1 are clamped to 1', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 1, runsPerDay: 1, os: 'linux', parallelJobs: 1 }],
    { plan: 'team', isPrivate: true, seats: 0 }
  );
  assert.equal(bill.seats, 1);
  assert.equal(bill.subscriptionCost, PLANS.team.seatPrice);
});

// ---- selfHostedBreakeven ---------------------------------------------------

test('selfHostedBreakeven: worth it when GitHub cost exceeds VM cost', () => {
  const be = selfHostedBreakeven(100, 30);
  assert.equal(be.worthIt, true);
  assert.equal(be.monthlySavings, 70);
  assert.equal(be.annualSavings, 70 * 12);
});

test('selfHostedBreakeven: not worth it below the VM cost', () => {
  const be = selfHostedBreakeven(10, 30);
  assert.equal(be.worthIt, false);
  assert.equal(be.monthlySavings, 0);
});

// ---- cachingSavings --------------------------------------------------------

test('cachingSavings: applies the given fraction', () => {
  const c = cachingSavings(100, 0.4);
  assert.equal(c.monthlySaved, 40);
  assert.equal(c.monthlyAfter, 60);
  assert.equal(c.annualSaved, 480);
});

test('cachingSavings: clamps fraction into [0,1]', () => {
  assert.equal(cachingSavings(100, 2).fraction, 1);
  assert.equal(cachingSavings(100, -1).fraction, 0);
});

// ---- helpers ---------------------------------------------------------------

test('clamp bounds a value', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
});

test('formatMoney formats normal amounts with two decimals and commas', () => {
  assert.equal(formatMoney(12.5), '$12.50');
  assert.equal(formatMoney(1234.5), '$1,234.50');
  assert.equal(formatMoney(0), '$0.00');
});

test('formatMoney shows more precision for tiny per-run amounts', () => {
  assert.equal(formatMoney(0.005), '$0.0050');
});

test('formatMinutes rounds and adds a thousands separator', () => {
  assert.equal(formatMinutes(2500), '2,500 min');
  assert.equal(formatMinutes(0), '0 min');
  assert.equal(formatMinutes(1234.6), '1,235 min');
});

// ---- pricing sanity --------------------------------------------------------

test('pricing constants match the post-2026-cut GitHub public rates', () => {
  // The $0.002 platform fee is bundled into the hosted rates, not stacked on
  // top; the separate self-hosted fee never took effect. So no extra per-min fee.
  assert.equal(PLATFORM_FEE_PER_MIN, 0);
  assert.equal(RUNNERS.linux.computePerMin, 0.006);
  assert.equal(RUNNERS.windows.computePerMin, 0.01);
  assert.equal(RUNNERS.macos.computePerMin, 0.062);
  assert.equal(RUNNERS.windows.allowanceMultiplier, 2);
  assert.equal(RUNNERS.macos.allowanceMultiplier, 10);
});
