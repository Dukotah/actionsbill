import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkflowYaml, osFromRunsOn } from '../src/parseWorkflow.js';

test('osFromRunsOn maps common runner labels', () => {
  assert.equal(osFromRunsOn('ubuntu-latest'), 'linux');
  assert.equal(osFromRunsOn('ubuntu-22.04'), 'linux');
  assert.equal(osFromRunsOn('windows-latest'), 'windows');
  assert.equal(osFromRunsOn('macos-14'), 'macos');
  assert.equal(osFromRunsOn('macOS-latest'), 'macos');
});

test('osFromRunsOn defaults unknown/self-hosted labels to linux', () => {
  assert.equal(osFromRunsOn('self-hosted'), 'linux');
  assert.equal(osFromRunsOn(''), 'linux');
  assert.equal(osFromRunsOn(undefined), 'linux');
});

test('parseWorkflowYaml: one job with runs-on becomes one linux workflow', () => {
  const yaml = `
name: CI
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - run: make
`;
  const { workflows } = parseWorkflowYaml(yaml);
  assert.equal(workflows.length, 1);
  assert.equal(workflows[0].os, 'linux');
  assert.equal(workflows[0].parallelJobs, 1);
  assert.equal(workflows[0].name, 'CI: build');
});

test('parseWorkflowYaml: multiple jobs across OSes', () => {
  const yaml = `
name: Release
jobs:
  linux:
    runs-on: ubuntu-latest
  win:
    runs-on: windows-latest
  mac:
    runs-on: macos-latest
`;
  const { workflows } = parseWorkflowYaml(yaml);
  assert.equal(workflows.length, 3);
  assert.deepEqual(
    workflows.map((w) => w.os),
    ['linux', 'windows', 'macos']
  );
});

test('parseWorkflowYaml: inline matrix multiplies parallelJobs', () => {
  const yaml = `
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [18, 20, 22]
`;
  const { workflows } = parseWorkflowYaml(yaml);
  assert.equal(workflows.length, 1);
  assert.equal(workflows[0].parallelJobs, 3);
});

test('parseWorkflowYaml: cartesian product of two matrix axes', () => {
  const yaml = `
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest]
        node: [18, 20, 22]
`;
  const { workflows } = parseWorkflowYaml(yaml);
  assert.equal(workflows[0].parallelJobs, 6); // 2 * 3
});

test('parseWorkflowYaml: block-style matrix list counts items', () => {
  const yaml = `
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        version:
          - "1.20"
          - "1.21"
          - "1.22"
          - "1.23"
`;
  const { workflows } = parseWorkflowYaml(yaml);
  assert.equal(workflows[0].parallelJobs, 4);
});

test('parseWorkflowYaml: include/exclude do not inflate the product', () => {
  const yaml = `
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [18, 20]
        include:
          - node: 21
            experimental: true
`;
  const { workflows } = parseWorkflowYaml(yaml);
  // Only the `node` axis (2) counts; include is ignored.
  assert.equal(workflows[0].parallelJobs, 2);
});

test('parseWorkflowYaml: comments and quoted names are handled', () => {
  const yaml = `
name: "My CI"  # top-level name
jobs:
  build: # the build job
    runs-on: ubuntu-latest # linux
`;
  const { workflows } = parseWorkflowYaml(yaml);
  assert.equal(workflows[0].name, 'My CI: build');
  assert.equal(workflows[0].os, 'linux');
});

test('parseWorkflowYaml: applies default minutes/runsPerDay', () => {
  const yaml = `jobs:\n  b:\n    runs-on: ubuntu-latest\n`;
  const { workflows } = parseWorkflowYaml(yaml, { minutes: 12, runsPerDay: 7 });
  assert.equal(workflows[0].minutes, 12);
  assert.equal(workflows[0].runsPerDay, 7);
});

test('parseWorkflowYaml: garbage input never throws, returns empty + warning', () => {
  for (const bad of ['', 'not yaml at all', '{}[]', null, undefined, 42]) {
    const { workflows, warnings } = parseWorkflowYaml(bad);
    assert.ok(Array.isArray(workflows));
    assert.equal(workflows.length, 0);
    assert.ok(warnings.length > 0);
  }
});

test('parseWorkflowYaml: job without runs-on defaults to linux and warns', () => {
  const yaml = `jobs:\n  mystery:\n    steps:\n      - run: echo hi\n`;
  const { workflows, warnings } = parseWorkflowYaml(yaml);
  assert.equal(workflows.length, 1);
  assert.equal(workflows[0].os, 'linux');
  assert.ok(warnings.some((w) => /no runs-on/i.test(w)));
});

test('parseWorkflowYaml: runs-on as a list picks the first meaningful label', () => {
  const yaml = `jobs:\n  b:\n    runs-on: [self-hosted, macos]\n`;
  const { workflows } = parseWorkflowYaml(yaml);
  assert.equal(workflows[0].os, 'macos');
});
