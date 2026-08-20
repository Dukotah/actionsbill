import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBill } from '../src/compute.js';
import { buildTips } from '../src/tips.js';

function tipIds(tips) {
  return tips.map((t) => t.id);
}

test('buildTips: returns empty for a missing bill', () => {
  assert.deepEqual(buildTips(null), []);
});

test('buildTips: public repo gets the "public is free" tip only', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 5, runsPerDay: 10, os: 'linux', parallelJobs: 2 }],
    { plan: 'free', isPrivate: false, seats: 1 }
  );
  const tips = buildTips(bill);
  assert.equal(tips.length, 1);
  assert.equal(tips[0].id, 'public-free');
});

test('buildTips: private repo with cost always suggests caching first', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 8, runsPerDay: 5, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  const tips = buildTips(bill);
  assert.equal(tips[0].id, 'caching');
  assert.equal(tips[0].impact, 'high');
});

test('buildTips: no longer emits the (false) per-minute platform-fee tip', () => {
  // The $0.002 fee is bundled into hosted rates; there is no separate per-minute
  // charge to warn about. The old platform-fee tip must be gone.
  const bill = computeBill(
    [{ name: 'CI', minutes: 3, runsPerDay: 2, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  assert.ok(!tipIds(buildTips(bill)).includes('platform-fee'));
});

test('buildTips: caching/path-filter/concurrency tips ship copy-paste YAML', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 8, runsPerDay: 5, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  const tips = buildTips(bill);
  for (const id of ['caching', 'path-filter', 'concurrency']) {
    const t = tips.find((x) => x.id === id);
    assert.ok(t, `${id} present`);
    assert.ok(typeof t.yaml === 'string' && t.yaml.trim().length > 0, `${id} has yaml`);
  }
});

test('buildTips: os-choice tip quotes the corrected post-cut rates, not stale ones', () => {
  const bill = computeBill(
    [{ name: 'mac', minutes: 10, runsPerDay: 2, os: 'macos', parallelJobs: 1 }],
    { plan: 'team', isPrivate: true, seats: 1 }
  );
  const os = buildTips(bill).find((t) => t.id === 'os-choice');
  assert.ok(os);
  assert.ok(os.detail.includes('0.006'), 'quotes new Linux rate');
  assert.ok(!os.detail.includes('0.008'), 'does not quote stale Linux rate');
});

test('buildTips: expensive OS usage triggers the os-choice tip', () => {
  const bill = computeBill(
    [{ name: 'mac', minutes: 10, runsPerDay: 2, os: 'macos', parallelJobs: 1 }],
    { plan: 'team', isPrivate: true, seats: 1 }
  );
  const tips = buildTips(bill);
  const os = tips.find((t) => t.id === 'os-choice');
  assert.ok(os);
  assert.equal(os.impact, 'high');
});

test('buildTips: Linux-only usage does not trigger os-choice', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 10, runsPerDay: 2, os: 'linux', parallelJobs: 1 }],
    { plan: 'team', isPrivate: true, seats: 1 }
  );
  assert.ok(!tipIds(buildTips(bill)).includes('os-choice'));
});

test('buildTips: heavy matrix triggers the matrix tip', () => {
  const bill = computeBill(
    [{ name: 'Test', minutes: 5, runsPerDay: 3, os: 'linux', parallelJobs: 6 }],
    { plan: 'team', isPrivate: true, seats: 1 }
  );
  assert.ok(tipIds(buildTips(bill)).includes('matrix'));
});

test('buildTips: small matrix does not trigger the matrix tip', () => {
  const bill = computeBill(
    [{ name: 'Test', minutes: 5, runsPerDay: 3, os: 'linux', parallelJobs: 2 }],
    { plan: 'team', isPrivate: true, seats: 1 }
  );
  assert.ok(!tipIds(buildTips(bill)).includes('matrix'));
});

test('buildTips: high monthly cost recommends self-hosted runner', () => {
  const bill = computeBill(
    [{ name: 'Heavy', minutes: 60, runsPerDay: 20, os: 'linux', parallelJobs: 2 }],
    { plan: 'team', isPrivate: true, seats: 1 }
  );
  const sh = buildTips(bill).find((t) => t.id === 'self-hosted');
  assert.ok(sh);
  assert.equal(sh.impact, 'high');
});

test('buildTips: low cost gives the "not yet" self-hosted note', () => {
  // ~$6/mo gross, below the ~$30/mo self-hosted VM break-even.
  const bill = computeBill(
    [{ name: 'CI', minutes: 4, runsPerDay: 5, os: 'linux', parallelJobs: 1 }],
    { plan: 'free', isPrivate: true, seats: 1 }
  );
  const ids = tipIds(buildTips(bill));
  assert.ok(ids.includes('self-hosted-not-yet'));
  assert.ok(!ids.includes('self-hosted'));
});

test('buildTips: honors a custom VM monthly cost for break-even', () => {
  const bill = computeBill(
    [{ name: 'CI', minutes: 20, runsPerDay: 6, os: 'linux', parallelJobs: 1 }],
    { plan: 'team', isPrivate: true, seats: 1 }
  );
  const cheap = buildTips(bill, { vmMonthly: 1 });
  assert.ok(tipIds(cheap).includes('self-hosted'));
});

test('buildTips: high-frequency workflow raises path-filter impact to high', () => {
  const bill = computeBill(
    [{ name: 'Lint', minutes: 2, runsPerDay: 20, os: 'linux', parallelJobs: 1 }],
    { plan: 'team', isPrivate: true, seats: 1 }
  );
  const pf = buildTips(bill).find((t) => t.id === 'path-filter');
  assert.equal(pf.impact, 'high');
});

test('buildTips: every tip has required fields', () => {
  const bill = computeBill(
    [{ name: 'X', minutes: 10, runsPerDay: 10, os: 'windows', parallelJobs: 5 }],
    { plan: 'team', isPrivate: true, seats: 3 }
  );
  for (const t of buildTips(bill)) {
    assert.ok(typeof t.id === 'string' && t.id.length > 0);
    assert.ok(typeof t.title === 'string' && t.title.length > 0);
    assert.ok(typeof t.detail === 'string' && t.detail.length > 0);
    assert.ok(['high', 'medium', 'low'].includes(t.impact));
  }
});
