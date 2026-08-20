// Minimal, dependency-free parser that turns a pasted GitHub Actions workflow
// YAML into ActionsBill workflow line-items. Pure logic, no DOM.
//
// This is deliberately NOT a general YAML parser. It reads just the shape a
// dev pastes from a real `.github/workflows/*.yml` file:
//
//   name: CI
//   on: [push]
//   jobs:
//     build:
//       runs-on: ubuntu-latest
//       strategy:
//         matrix:
//           node: [18, 20, 22]
//     test:
//       runs-on: macos-latest
//
// For each job we emit one workflow line: its OS (mapped from runs-on), and its
// parallelJobs = product of the matrix axis lengths (a 3x2 matrix = 6 jobs).
// Minutes and runs/day are not in the file, so we fill sane editable defaults
// the user then tunes. Anything we can't understand is skipped, never thrown.

const OS_BY_LABEL = [
  [/mac(os)?|macos-|-mac/i, 'macos'],
  [/windows|win-|-win/i, 'windows'],
  [/ubuntu|linux/i, 'linux'],
];

/** Map a runs-on label (e.g. "ubuntu-latest", "macos-14") to an OS id. */
export function osFromRunsOn(runsOn) {
  const s = String(runsOn == null ? '' : runsOn).toLowerCase();
  for (const [re, os] of OS_BY_LABEL) {
    if (re.test(s)) return os;
  }
  // Self-hosted or unknown labels: default to Linux (the 1x baseline).
  return 'linux';
}

/** Indentation (in spaces) of a raw line; tabs count as one space each. */
function indentOf(line) {
  const m = line.match(/^[ \t]*/);
  return m ? m[0].replace(/\t/g, ' ').length : 0;
}

/** Strip a trailing `# comment` that is not inside quotes (best effort). */
function stripComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle) inDouble = !inDouble;
    else if (c === '#' && !inSingle && !inDouble) {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Count the parallel job count implied by a job's `strategy.matrix`.
 * A matrix is the cartesian product of its list-valued axes; `include`/`exclude`
 * are ignored (best effort). Inline `[a, b, c]` and block `- a` lists both count.
 * Returns 1 when there is no matrix.
 */
function matrixJobCount(jobLines) {
  // Find the matrix: block under `strategy:` then `matrix:`.
  let matrixIndent = -1;
  let axes = [];
  let currentAxisIndent = -1;
  let currentAxisCount = 0;
  let inMatrix = false;

  const flushAxis = () => {
    if (currentAxisCount > 0) axes.push(currentAxisCount);
    currentAxisCount = 0;
    currentAxisIndent = -1;
  };

  for (const raw of jobLines) {
    const line = stripComment(raw);
    if (!line.trim()) continue;
    const ind = indentOf(line);
    const trimmed = line.trim();

    if (/^matrix\s*:/.test(trimmed)) {
      inMatrix = true;
      matrixIndent = ind;
      flushAxis();
      continue;
    }
    if (!inMatrix) continue;

    // Left the matrix block (dedented to at or above the matrix key).
    if (ind <= matrixIndent) {
      flushAxis();
      inMatrix = false;
      continue;
    }

    // A new axis key, e.g. `node: [18, 20]` or `os:` opening a block list.
    const keyMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*:(.*)$/);
    const isBlockListItem = /^-\s+/.test(trimmed) || trimmed === '-';

    if (keyMatch && !isBlockListItem) {
      // Skip include/exclude — they don't simply multiply the product.
      const key = keyMatch[1].toLowerCase();
      flushAxis();
      if (key === 'include' || key === 'exclude') {
        currentAxisIndent = -1;
        continue;
      }
      const rest = keyMatch[2].trim();
      const inline = rest.match(/^\[(.*)\]$/);
      if (inline) {
        const items = inline[1].split(',').map((s) => s.trim()).filter(Boolean);
        if (items.length > 0) axes.push(items.length);
        currentAxisIndent = -1;
      } else if (rest === '' || rest === '|' || rest === '>') {
        // Block-style axis: its `- item` children follow, more indented.
        currentAxisIndent = ind;
        currentAxisCount = 0;
      }
      continue;
    }

    if (isBlockListItem && currentAxisIndent >= 0 && ind > currentAxisIndent) {
      currentAxisCount++;
    }
  }
  flushAxis();

  if (axes.length === 0) return 1;
  return axes.reduce((a, n) => a * n, 1);
}

/**
 * Parse a workflow YAML string into an array of ActionsBill workflow objects.
 * Never throws: on any trouble it returns whatever it could recover (possibly
 * an empty array). Returns { workflows, warnings }.
 */
export function parseWorkflowYaml(yaml, defaults = {}) {
  const dflt = {
    minutes: defaults.minutes ?? 5,
    runsPerDay: defaults.runsPerDay ?? 5,
  };
  const warnings = [];
  const workflows = [];

  const text = String(yaml == null ? '' : yaml).replace(/\r\n?/g, '\n');
  const lines = text.split('\n');

  // Workflow display name (the top-level `name:`), used to label jobs.
  let workflowName = '';
  for (const raw of lines) {
    const line = stripComment(raw);
    if (indentOf(line) === 0) {
      const m = line.match(/^name\s*:\s*(.+)$/);
      if (m) {
        workflowName = unquote(m[1].trim());
        break;
      }
    }
  }

  // Locate the top-level `jobs:` block and its child job keys.
  let jobsIndent = -1;
  let inJobs = false;
  let jobKeyIndent = -1;
  const jobs = []; // { name, lines: [] }
  let current = null;

  for (const raw of lines) {
    const line = stripComment(raw);
    if (!line.trim()) {
      if (current) current.lines.push(raw);
      continue;
    }
    const ind = indentOf(line);
    const trimmed = line.trim();

    if (!inJobs) {
      if (ind === 0 && /^jobs\s*:/.test(trimmed)) {
        inJobs = true;
        jobsIndent = ind;
      }
      continue;
    }

    // A line back at/above `jobs:` indent ends the jobs block.
    if (ind <= jobsIndent) {
      inJobs = false;
      current = null;
      continue;
    }

    // First indented level under jobs establishes the job-key indent.
    if (jobKeyIndent === -1) jobKeyIndent = ind;

    const keyMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*:\s*$/);
    if (ind === jobKeyIndent && keyMatch) {
      current = { name: keyMatch[1], lines: [] };
      jobs.push(current);
      continue;
    }
    if (current) current.lines.push(raw);
  }

  for (const job of jobs) {
    let runsOn = '';
    for (const raw of job.lines) {
      const line = stripComment(raw);
      const m = line.trim().match(/^runs-on\s*:\s*(.+)$/);
      if (m) {
        // runs-on can be `ubuntu-latest`, `[self-hosted, linux]`, or a label.
        const val = m[1].trim().replace(/^\[|\]$/g, '');
        runsOn = val;
        break;
      }
    }
    if (!runsOn) {
      warnings.push(`Job "${job.name}" has no runs-on; assumed Linux.`);
    }
    const os = osFromRunsOn(runsOn);
    const parallelJobs = Math.max(1, matrixJobCount(job.lines));
    workflows.push({
      name: workflowName ? `${workflowName}: ${job.name}` : job.name,
      minutes: dflt.minutes,
      runsPerDay: dflt.runsPerDay,
      os,
      parallelJobs,
    });
  }

  if (workflows.length === 0) {
    warnings.push('No jobs found. Paste a full workflow with a jobs: block.');
  }

  return { workflows, warnings };
}

function unquote(s) {
  const t = String(s).trim();
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    return t.slice(1, -1);
  }
  return t;
}
