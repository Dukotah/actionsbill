import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, emptyWorkflow } from '../data/examples.js';
import { computeBill } from '../src/compute.js';
import { PLANS, RUNNERS } from '../data/pricing.js';

test('every example produces a valid, non-negative bill', () => {
  for (const key of Object.keys(EXAMPLES)) {
    const ex = EXAMPLES[key];
    const bill = computeBill(ex.workflows, {
      plan: ex.plan,
      isPrivate: ex.isPrivate,
      seats: ex.seats,
    });
    assert.ok(bill.totalMonthly >= 0, `${key} totalMonthly >= 0`);
    assert.equal(bill.lines.length, ex.workflows.length, `${key} line count`);
  }
});

test('example plan and os ids are all known', () => {
  for (const key of Object.keys(EXAMPLES)) {
    const ex = EXAMPLES[key];
    assert.ok(PLANS[ex.plan], `${key} plan known`);
    for (const wf of ex.workflows) {
      assert.ok(RUNNERS[wf.os], `${key} os ${wf.os} known`);
    }
  }
});

test('public OSS example costs nothing', () => {
  const ex = EXAMPLES.publicOss;
  const bill = computeBill(ex.workflows, {
    plan: ex.plan,
    isPrivate: ex.isPrivate,
    seats: ex.seats,
  });
  assert.equal(bill.totalMonthly, 0);
});

test('cross-platform example uses windows and macos runners', () => {
  const oses = EXAMPLES.crossPlatform.workflows.map((w) => w.os);
  assert.ok(oses.includes('windows'));
  assert.ok(oses.includes('macos'));
});

test('emptyWorkflow returns a sane default shape', () => {
  const wf = emptyWorkflow();
  assert.equal(wf.os, 'linux');
  assert.ok(wf.minutes > 0);
  assert.ok(wf.runsPerDay >= 0);
  assert.equal(wf.parallelJobs, 1);
});
