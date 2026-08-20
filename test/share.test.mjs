import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeState, decodeState } from '../src/share.js';

const sample = {
  plan: 'team',
  isPrivate: true,
  seats: 5,
  workflows: [
    { name: 'CI', minutes: 4, runsPerDay: 6, os: 'linux', parallelJobs: 1 },
    { name: 'macOS build', minutes: 18, runsPerDay: 4, os: 'macos', parallelJobs: 2 },
  ],
};

test('encode -> decode round-trips state faithfully', () => {
  const hash = encodeState(sample);
  const back = decodeState(hash);
  assert.equal(back.plan, 'team');
  assert.equal(back.isPrivate, true);
  assert.equal(back.seats, 5);
  assert.equal(back.workflows.length, 2);
  assert.deepEqual(back.workflows[0], sample.workflows[0]);
  assert.deepEqual(back.workflows[1], sample.workflows[1]);
});

test('decodeState tolerates a leading # in the hash', () => {
  const hash = encodeState(sample);
  const back = decodeState('#' + hash);
  assert.equal(back.plan, 'team');
  assert.equal(back.workflows.length, 2);
});

test('decodeState returns null for empty/malformed input (caller uses defaults)', () => {
  assert.equal(decodeState(''), null);
  assert.equal(decodeState('#'), null);
  assert.equal(decodeState('not-base64-!!!'), null);
  assert.equal(decodeState(null), null);
  assert.equal(decodeState(undefined), null);
  assert.equal(decodeState(12345), null);
});

test('encodeState produces a URL-safe payload (no +, /, or = padding)', () => {
  const hash = encodeState(sample);
  assert.ok(!/[+/=]/.test(hash), `hash should be URL-safe, got ${hash}`);
});

test('public repo flag survives the round-trip', () => {
  const pub = { ...sample, isPrivate: false };
  const back = decodeState(encodeState(pub));
  assert.equal(back.isPrivate, false);
});

test('decodeState clamps/normalizes bad numeric fields', () => {
  // Hand-craft a payload with a bad seats and a bad os code.
  const hash = encodeState({
    plan: 'nope',
    isPrivate: true,
    seats: -3,
    workflows: [{ name: 'x', minutes: 5, runsPerDay: 2, os: 'weird', parallelJobs: 0 }],
  });
  const back = decodeState(hash);
  assert.equal(back.plan, 'free'); // unknown plan -> free
  assert.equal(back.seats, 1); // clamped up
  assert.equal(back.workflows[0].os, 'linux'); // unknown os -> linux
  assert.equal(back.workflows[0].parallelJobs, 1); // clamped up
});

test('empty workflow list round-trips to an empty list', () => {
  const back = decodeState(encodeState({ plan: 'free', isPrivate: true, seats: 1, workflows: [] }));
  assert.deepEqual(back.workflows, []);
});
