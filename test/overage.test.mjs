// Mixed-OS overage math: the flagship bug this release fixes. The old code
// pro-rated a blended average across OSes; the correct bill charges each OS's
// spilled minutes at that OS's own real dollar rate, spending the free
// allowance cheapest-first.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBill, computeOverageCost, computeWorkflow } from '../src/compute.js';
import { RUNNERS, DAYS_PER_MONTH } from '../data/pricing.js';

test('computeOverageCost: allowance spent cheapest-first covers Linux before macOS', () => {
  // Build two lines by hand: a cheap Linux line and an expensive macOS line,
  // each consuming a known number of allowance minutes.
  const linux = computeWorkflow(
    { minutes: 100, runsPerDay: 1, os: 'linux', parallelJobs: 1 },
    { isPrivate: true }
  );
  const mac = computeWorkflow(
    { minutes: 100, runsPerDay: 1, os: 'macos', parallelJobs: 1 },
    { isPrivate: true }
  );
  // Linux: 100 billed * 1x = 100 allowance min/run; *30.44 days.
  // macOS: 100 billed * 10x = 1000 allowance min/run; *30.44 days.
  const included = linux.allowanceMinutesPerMonth; // exactly covers the Linux line
  const overage = computeOverageCost([linux, mac], included, true);
  // Allowance fully absorbs the (cheaper) Linux line, so only the macOS line
  // spills — billed entirely at the macOS rate.
  assert.ok(Math.abs(overage - mac.costPerMonth) < 1e-6);
});

test('computeOverageCost: public repos always cost nothing', () => {
  const l = computeWorkflow(
    { minutes: 10, runsPerDay: 5, os: 'macos', parallelJobs: 4 },
    { isPrivate: false }
  );
  assert.equal(computeOverageCost([l], 0, false), 0);
});

test('computeBill mixed-OS: overage differs from the old blended-average approximation', () => {
  // A Linux + macOS bill where the allowance covers part of the usage. The
  // correct per-OS overage must NOT equal grossMonthly * (overageMin/usedMin).
  const workflows = [
    { name: 'Linux build', minutes: 10, runsPerDay: 4, os: 'linux', parallelJobs: 1 },
    { name: 'macOS build', minutes: 18, runsPerDay: 4, os: 'macos', parallelJobs: 1 },
  ];
  const bill = computeBill(workflows, { plan: 'team', isPrivate: true, seats: 1 });

  const blended =
    bill.grossCostPerMonth * (bill.overageMinutes / bill.allowanceMinutesUsed);
  // The corrected number should diverge from the naive blended smear.
  assert.ok(Math.abs(bill.overageCost - blended) > 1e-3);
  assert.ok(bill.overageCost > 0);
  assert.ok(Number.isFinite(bill.overageCost));
});

test('computeBill mixed-OS: overage never exceeds gross monthly cost', () => {
  const bill = computeBill(
    [
      { name: 'L', minutes: 50, runsPerDay: 20, os: 'linux', parallelJobs: 2 },
      { name: 'W', minutes: 40, runsPerDay: 10, os: 'windows', parallelJobs: 1 },
      { name: 'M', minutes: 30, runsPerDay: 8, os: 'macos', parallelJobs: 1 },
    ],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.ok(bill.overageCost <= bill.grossCostPerMonth + 1e-6);
});

test('computeBill: hand-checked cross-platform flagship example bills correct dollars', () => {
  // The tool's own "Cross-platform desktop app" example on the Team plan.
  const workflows = [
    { name: 'Linux build', minutes: 10, runsPerDay: 4, os: 'linux', parallelJobs: 1 },
    { name: 'Windows build', minutes: 15, runsPerDay: 4, os: 'windows', parallelJobs: 1 },
    { name: 'macOS build', minutes: 18, runsPerDay: 4, os: 'macos', parallelJobs: 1 },
  ];
  const bill = computeBill(workflows, { plan: 'team', isPrivate: true, seats: 3 });

  // Per-line allowance minutes/month (billed * multiplier * runs * days):
  const d = DAYS_PER_MONTH;
  const linAllow = 10 * 1 * 4 * d; // 1x
  const winAllow = 15 * 2 * 4 * d; // 2x
  const macAllow = 18 * 10 * 4 * d; // 10x
  // Per-line real cost/month:
  const linCost = 10 * RUNNERS.linux.computePerMin * 4 * d; // 0.006
  const winCost = 15 * RUNNERS.windows.computePerMin * 4 * d; // 0.010
  const macCost = 18 * RUNNERS.macos.computePerMin * 4 * d; // 0.062

  // Team includes 3000 min. Cheapest-first: Linux (rate/allowMin lowest), then
  // Windows, then macOS. Compute expected overage by hand.
  const included = 3000;
  // rate per allowance-minute for each line = cost/allowMin
  const lines = [
    { allow: linAllow, cost: linCost },
    { allow: winAllow, cost: winCost },
    { allow: macAllow, cost: macCost },
  ].sort((a, b) => a.cost / a.allow - b.cost / b.allow);

  let remaining = included;
  let expectedOverage = 0;
  for (const ln of lines) {
    const covered = Math.min(remaining, ln.allow);
    remaining -= covered;
    const rate = ln.cost / ln.allow;
    expectedOverage += (ln.allow - covered) * rate;
  }

  assert.ok(
    Math.abs(bill.overageCost - expectedOverage) < 1e-6,
    `overage ${bill.overageCost} vs expected ${expectedOverage}`
  );
  // Team seat cost: $4 * 3 seats.
  assert.equal(bill.subscriptionCost, 12);
  assert.ok(Math.abs(bill.totalMonthly - (expectedOverage + 12)) < 1e-6);
});
