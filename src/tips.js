// Optimization advice generator. Pure logic, no DOM.
//
// Given a computed bill (from compute.js) plus a break-even estimate, produce
// a prioritized list of concrete, actionable tips to cut the Actions bill.
// Each tip: { id, title, detail, impact } where impact is 'high'|'medium'|'low'.

import { selfHostedBreakeven, cachingSavings, formatMoney } from './compute.js';
import { SELF_HOSTED } from '../data/pricing.js';

/**
 * Build the ordered tip list for a bill result.
 * @param {object} bill  result of computeBill()
 * @param {object} opts  { vmMonthly } optional override for self-hosted VM cost
 */
export function buildTips(bill, opts = {}) {
  const tips = [];
  if (!bill) return tips;

  const gross = bill.grossCostPerMonth || 0;
  const isPrivate = bill.isPrivate;

  // Public repo: nothing to optimize, standard runners are free.
  if (!isPrivate) {
    tips.push({
      id: 'public-free',
      title: 'Public repositories are free',
      detail:
        'Standard GitHub-hosted runners are free for public repositories. ' +
        'You are not billed for these minutes and no platform fee applies. ' +
        'Only larger runners incur cost on public repos.',
      impact: 'low',
    });
    return tips;
  }

  // 1. Caching — the single biggest lever for most CI pipelines.
  if (gross > 0) {
    const cache = cachingSavings(gross, 0.4);
    tips.push({
      id: 'caching',
      title: 'Cache dependencies and build artifacts',
      detail:
        `Caching package installs and build outputs typically cuts 30–50% of ` +
        `minutes. At 40% that is about ${formatMoney(cache.monthlySaved)}/mo ` +
        `(${formatMoney(cache.annualSaved)}/yr). Use actions/cache or the ` +
        `built-in cache in setup-node / setup-python / setup-go.`,
      impact: 'high',
    });
  }

  // 2. Platform fee awareness — the 2026 change that surprises people.
  tips.push({
    id: 'platform-fee',
    title: 'The 2026 platform fee is per-minute — fewer minutes helps twice',
    detail:
      'Since January 2026 every runner-minute carries a $0.002 platform fee ' +
      'on top of compute. Cutting minutes now saves both the compute rate and ' +
      'the platform fee, so reductions are worth more than before.',
    impact: gross > 0 ? 'medium' : 'low',
  });

  // 3. Path filtering — skip runs that do not touch relevant files.
  const highFrequency = bill.lines.some((l) => l.runsPerDay >= 8);
  tips.push({
    id: 'path-filter',
    title: 'Add path filters to skip irrelevant runs',
    detail:
      'Use paths / paths-ignore on push and pull_request triggers so docs-only ' +
      'or unrelated commits do not spin up full CI. High-frequency workflows ' +
      'benefit most.',
    impact: highFrequency ? 'high' : 'medium',
  });

  // 4. Concurrency — cancel superseded runs on rapid pushes.
  tips.push({
    id: 'concurrency',
    title: 'Cancel superseded runs with a concurrency group',
    detail:
      'Add a concurrency block with cancel-in-progress: true keyed on the ref. ' +
      'Rapid consecutive pushes then cancel the older in-flight run instead of ' +
      'billing every one to completion.',
    impact: highFrequency ? 'medium' : 'low',
  });

  // 5. OS choice — Windows is 2x and macOS is 10x Linux compute.
  const usesExpensiveOs = bill.lines.some((l) => l.os === 'windows' || l.os === 'macos');
  if (usesExpensiveOs) {
    tips.push({
      id: 'os-choice',
      title: 'Move jobs to Linux where possible',
      detail:
        'Linux compute is $0.008/min. Windows bills 2x ($0.016) and macOS 10x ' +
        '($0.08), and each draws 2x / 10x from your included allowance. Run only ' +
        'OS-specific jobs on Windows or macOS; keep the rest on Linux.',
      impact: 'high',
    });
  }

  // 6. Parallel jobs — matrix fan-out multiplies the bill.
  const heavyMatrix = bill.lines.some((l) => l.parallelJobs >= 4);
  if (heavyMatrix) {
    tips.push({
      id: 'matrix',
      title: 'Trim your build matrix',
      detail:
        'Every parallel job bills independently. A 6-way matrix costs 6x a ' +
        'single job. Drop redundant OS/version combinations, or gate the full ' +
        'matrix to main / release branches and run a slim matrix on PRs.',
      impact: 'high',
    });
  }

  // 7. Self-hosted break-even — only when the bill is meaningful.
  const vm = opts.vmMonthly || SELF_HOSTED.smallVmMonthly;
  const be = selfHostedBreakeven(gross, vm);
  if (be.worthIt) {
    tips.push({
      id: 'self-hosted',
      title: 'A self-hosted runner would be cheaper',
      detail:
        `Your ~${formatMoney(gross)}/mo of usage exceeds the ~${formatMoney(vm)}/mo ` +
        `cost of an always-on ${SELF_HOSTED.vcpu}-vCPU self-hosted runner, saving ` +
        `roughly ${formatMoney(be.monthlySavings)}/mo (${formatMoney(be.annualSavings)}/yr). ` +
        `Weigh this against the maintenance and security burden of running your own.`,
      impact: 'high',
    });
  } else if (gross > 0) {
    tips.push({
      id: 'self-hosted-not-yet',
      title: 'Not enough usage to justify a self-hosted runner yet',
      detail:
        `An always-on self-hosted VM runs ~${formatMoney(vm)}/mo flat. Your ` +
        `~${formatMoney(gross)}/mo bill is below that, so GitHub-hosted runners ` +
        `are still the cheaper option. Revisit if usage grows.`,
      impact: 'low',
    });
  }

  return tips;
}
