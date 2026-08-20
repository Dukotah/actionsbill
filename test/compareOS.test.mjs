import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareOS } from '../src/compute.js';

const wfs = [{ name: 'Build', minutes: 10, runsPerDay: 5, os: 'linux', parallelJobs: 1 }];

test('compareOS returns one row per runner', () => {
  const rows = compareOS(wfs, { plan: 'team', isPrivate: true, seats: 1 });
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => r.os).sort(),
    ['linux', 'macos', 'windows']
  );
});

test('compareOS: Linux is cheapest (1x), macOS is the most expensive', () => {
  const rows = compareOS(wfs, { plan: 'team', isPrivate: true, seats: 1 });
  const byOs = Object.fromEntries(rows.map((r) => [r.os, r]));
  assert.ok(Math.abs(byOs.linux.multiplier - 1) < 1e-9);
  assert.ok(byOs.windows.grossCostPerMonth > byOs.linux.grossCostPerMonth);
  assert.ok(byOs.macos.grossCostPerMonth > byOs.windows.grossCostPerMonth);
});

test('compareOS: macOS multiplier reflects the ~10x compute rate', () => {
  const rows = compareOS(wfs, { plan: 'free', isPrivate: true, seats: 1 });
  const mac = rows.find((r) => r.os === 'macos');
  // 0.062 / 0.006 ~= 10.33
  assert.ok(Math.abs(mac.multiplier - 0.062 / 0.006) < 1e-6);
});

test('compareOS on public repos: everything is free, multiplier 1', () => {
  const rows = compareOS(wfs, { plan: 'free', isPrivate: false, seats: 1 });
  for (const r of rows) {
    assert.equal(r.grossCostPerMonth, 0);
    assert.equal(r.multiplier, 1);
  }
});

test('compareOS: empty workflows does not throw', () => {
  const rows = compareOS([], { plan: 'free', isPrivate: true, seats: 1 });
  assert.equal(rows.length, 3);
  for (const r of rows) assert.equal(r.grossCostPerMonth, 0);
});
