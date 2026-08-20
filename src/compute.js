// Core cost math for GitHub Actions billing. Pure functions, no DOM.
//
// A "workflow" here is a named line-item the user cares about, e.g.
//   { name: 'Build', minutes: 8, runsPerDay: 3, os: 'linux', parallelJobs: 1 }
//
// Billing model (private/metered repos):
//   billedMinutes = ceil(minutesPerRun) charged per job
//                   (GitHub rounds each job's duration up to the whole minute)
//   costPerRun    = billedMinutes * parallelJobs
//                     * (computePerMin + platformFeePerMin)
//   allowanceMin  = billedMinutes * parallelJobs * allowanceMultiplier
//                     (Linux-equivalent minutes drawn from the plan allowance)
//
// Public repos on standard runners are free — cost is zero and no allowance
// is consumed.

import {
  RUNNERS,
  PLANS,
  PLATFORM_FEE_PER_MIN,
  SELF_HOSTED,
  DAYS_PER_MONTH,
  MONTHS_PER_YEAR,
} from '../data/pricing.js';

/** Round a per-job run length up to whole billed minutes, GitHub-style. */
export function billedMinutes(minutesPerRun) {
  const m = Number(minutesPerRun);
  if (!Number.isFinite(m) || m <= 0) return 0;
  return Math.ceil(m);
}

/** Look up a runner definition, defaulting to Linux for unknown OS ids. */
export function getRunner(os) {
  return RUNNERS[os] || RUNNERS.linux;
}

/** Look up a plan definition, defaulting to Free for unknown plan ids. */
export function getPlan(planId) {
  return PLANS[planId] || PLANS.free;
}

/**
 * Cost and allowance draw for a single workflow line-item.
 * Returns per-run, per-day and per-month figures plus the Linux-equivalent
 * minutes it consumes from the plan allowance.
 */
export function computeWorkflow(wf, { isPrivate = true } = {}) {
  const runner = getRunner(wf.os);
  const rawJobs = Math.floor(Number(wf.parallelJobs));
  const jobs = Number.isFinite(rawJobs) ? Math.max(1, rawJobs) : 1;
  const rawRpd = Number(wf.runsPerDay);
  const runsPerDay = Number.isFinite(rawRpd) ? Math.max(0, rawRpd) : 0;
  const billed = billedMinutes(wf.minutes);

  // Total billed minutes per single trigger of the workflow (all parallel jobs).
  const jobMinutesPerRun = billed * jobs;

  const perMinRate = isPrivate
    ? runner.computePerMin + PLATFORM_FEE_PER_MIN
    : 0;

  const costPerRun = jobMinutesPerRun * perMinRate;
  const runsPerMonth = runsPerDay * DAYS_PER_MONTH;

  // Linux-equivalent minutes consumed from the plan's included allowance.
  const allowanceMinutesPerRun = isPrivate
    ? jobMinutesPerRun * runner.allowanceMultiplier
    : 0;

  return {
    name: wf.name || 'Workflow',
    os: runner.id,
    osLabel: runner.label,
    parallelJobs: jobs,
    runsPerDay,
    billedMinutesPerRun: billed,
    jobMinutesPerRun,
    costPerRun,
    costPerDay: costPerRun * runsPerDay,
    costPerMonth: costPerRun * runsPerMonth,
    costPerYear: costPerRun * runsPerMonth * MONTHS_PER_YEAR,
    // Raw (list price) minutes billed per month before allowance is applied.
    billedMinutesPerMonth: jobMinutesPerRun * runsPerMonth,
    // Linux-equivalent minutes per month drawn from the allowance.
    allowanceMinutesPerMonth: allowanceMinutesPerRun * runsPerMonth,
    perMinRate,
  };
}

/**
 * Aggregate a list of workflows against a plan and compute the real bill,
 * applying the plan's included-minutes allowance before charging overage.
 *
 * options:
 *   plan      — plan id ('free' | 'team' | 'enterprise')
 *   isPrivate — true for metered private repos, false for free public repos
 *   seats     — number of paid seats (for showing the plan subscription cost)
 */
export function computeBill(workflows, options = {}) {
  const { plan = 'free', isPrivate = true, seats = 1 } = options;
  const planDef = getPlan(plan);

  // Accept only a real array; anything else (string, object, null) is treated
  // as no workflows rather than throwing.
  const list = Array.isArray(workflows) ? workflows : [];
  const lines = list
    .filter((wf) => {
      if (!wf) return false;
      const m = Number(wf.minutes);
      // Require a finite, positive run length. Infinity / NaN are rejected so a
      // bogus input never becomes a silent $0 line.
      if (!Number.isFinite(m) || m <= 0) return false;
      // runsPerDay may be blank/NaN (treated as 0 downstream) but never negative.
      const rpd = Number(wf.runsPerDay);
      if (Number.isFinite(rpd) && rpd < 0) return false;
      return true;
    })
    .map((wf) => computeWorkflow(wf, { isPrivate }));

  const grossCostPerMonth = sum(lines, 'costPerMonth');
  const grossCostPerRun = sum(lines, 'costPerRun');
  const grossCostPerDay = sum(lines, 'costPerDay');
  const grossCostPerYear = sum(lines, 'costPerYear');

  // Total Linux-equivalent minutes consumed this month across all workflows.
  const allowanceMinutesUsed = sum(lines, 'allowanceMinutesPerMonth');
  const rawBilledMinutes = sum(lines, 'billedMinutesPerMonth');

  const included = isPrivate ? planDef.includedMinutes : 0;
  const allowanceRemaining = Math.max(0, included - allowanceMinutesUsed);
  const overageMinutes = Math.max(0, allowanceMinutesUsed - included);
  const allowancePctUsed = included > 0
    ? Math.min(100, (allowanceMinutesUsed / included) * 100)
    : 0;

  // Charge overage per-OS at that OS's real dollar rate, not a blended average.
  //
  // A mixed Linux+Windows+macOS bill must not smear cheap Linux minutes and
  // expensive macOS minutes into one average — that gives a wrong dollar figure
  // on exactly the mixed-OS flagship examples the tool ships. Instead we spend
  // the plan's free allowance on the CHEAPEST-per-allowance-minute lines first
  // (best case for the user), then bill whatever spills over at each line's own
  // real rate. This matches how you'd want your included minutes spent and keeps
  // the total accurate to the dollar rather than to a smear.
  const overageCost = computeOverageCost(lines, included, isPrivate);

  const subscriptionCost = planDef.seatPrice * Math.max(1, Math.floor(seats));
  const totalMonthly = overageCost + subscriptionCost;

  return {
    plan: planDef.id,
    planLabel: planDef.label,
    isPrivate,
    seats: Math.max(1, Math.floor(seats)),
    lines,
    includedMinutes: included,
    allowanceMinutesUsed,
    allowanceRemaining,
    allowancePctUsed,
    overageMinutes,
    rawBilledMinutes,
    grossCostPerRun,
    grossCostPerDay,
    grossCostPerMonth,
    grossCostPerYear,
    overageCost,
    subscriptionCost,
    // The number a user actually pays: allowance-adjusted usage + subscription.
    totalMonthly,
    totalAnnual: totalMonthly * MONTHS_PER_YEAR,
    withinAllowance: overageMinutes === 0 && isPrivate,
  };
}

/**
 * Same set of workflows priced on each OS in turn, for a side-by-side compare.
 *
 * For every runner (Linux/Windows/macOS) we re-price the whole workflow set as
 * if every job ran on that OS, and return each OS's gross monthly cost plus the
 * multiplier relative to the cheapest (Linux). This makes the "macOS is 10x"
 * lesson concrete for the exact workflows the user entered.
 */
export function compareOS(workflows, options = {}) {
  const { isPrivate = true } = options;
  const rows = Object.values(RUNNERS).map((runner) => {
    const forced = (Array.isArray(workflows) ? workflows : []).map((wf) => ({
      ...wf,
      os: runner.id,
    }));
    const bill = computeBill(forced, { ...options, isPrivate });
    return {
      os: runner.id,
      osLabel: runner.label,
      grossCostPerMonth: bill.grossCostPerMonth,
      totalMonthly: bill.totalMonthly,
      overageCost: bill.overageCost,
    };
  });
  const cheapest = rows.reduce(
    (min, r) => (r.grossCostPerMonth < min ? r.grossCostPerMonth : min),
    Infinity
  );
  const base = Number.isFinite(cheapest) && cheapest > 0 ? cheapest : 0;
  return rows.map((r) => ({
    ...r,
    multiplier: base > 0 ? r.grossCostPerMonth / base : 1,
  }));
}

/**
 * Self-hosted runner break-even: at what monthly GitHub-hosted spend does an
 * always-on self-hosted VM (flat monthly cost) become cheaper?
 *
 * Returns the break-even monthly cost and whether the current bill exceeds it.
 */
export function selfHostedBreakeven(monthlyGitHubCost, vmMonthly = SELF_HOSTED.smallVmMonthly) {
  const worthIt = monthlyGitHubCost > vmMonthly;
  const savings = worthIt ? monthlyGitHubCost - vmMonthly : 0;
  return {
    vmMonthly,
    breakEvenAt: vmMonthly,
    worthIt,
    monthlySavings: savings,
    annualSavings: savings * MONTHS_PER_YEAR,
  };
}

/**
 * Estimate the effect of a caching win (typically 30–50% of minutes saved).
 * Applies the fraction to the whole bill's gross monthly cost.
 */
export function cachingSavings(grossMonthly, fraction = 0.4) {
  const f = clamp(fraction, 0, 1);
  const saved = grossMonthly * f;
  return {
    fraction: f,
    monthlySaved: saved,
    monthlyAfter: grossMonthly - saved,
    annualSaved: saved * MONTHS_PER_YEAR,
  };
}

/**
 * Overage dollars for a set of computed lines against an included-minutes
 * allowance, billed per-OS at each line's real rate.
 *
 * The allowance is spent cheapest-first: lines are ordered by dollar cost per
 * allowance-minute (Linux is cheapest, macOS most expensive), the free
 * allowance covers as many of the cheapest allowance-minutes as it can, and the
 * remainder of each line bills at that line's own real per-allowance-minute
 * dollar rate. This bills a mixed Linux/Windows/macOS workflow correct dollars
 * instead of a blended smear.
 *
 * Public repos (isPrivate false) cost nothing.
 */
export function computeOverageCost(lines, included, isPrivate) {
  if (!isPrivate) return 0;

  // Per-line: allowance minutes consumed and the real dollars they cost, plus
  // the dollar rate per allowance-minute used to order cheapest-first.
  const rows = lines
    .map((l) => {
      const allowMin = l.allowanceMinutesPerMonth || 0;
      const cost = l.costPerMonth || 0;
      const ratePerAllowMin = allowMin > 0 ? cost / allowMin : 0;
      return { allowMin, cost, ratePerAllowMin };
    })
    .filter((r) => r.allowMin > 0)
    .sort((a, b) => a.ratePerAllowMin - b.ratePerAllowMin);

  let remainingAllowance = Math.max(0, included);
  let overage = 0;
  for (const r of rows) {
    const covered = Math.min(remainingAllowance, r.allowMin);
    remainingAllowance -= covered;
    const billableMin = r.allowMin - covered;
    // Bill the spilled-over minutes at THIS line's own real dollar rate.
    overage += billableMin * r.ratePerAllowMin;
  }
  return overage;
}

// ---- small helpers ---------------------------------------------------------

function sum(rows, key) {
  return rows.reduce((acc, r) => acc + (r[key] || 0), 0);
}

export function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

/** Format a dollar amount for display, e.g. 12.5 -> "$12.50". */
export function formatMoney(n) {
  const raw = Number(n);
  const v = Number.isFinite(raw) ? raw : 0;
  if (v !== 0 && Math.abs(v) < 0.01) {
    return `$${v.toFixed(4)}`;
  }
  return `$${v.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Format a minute count, e.g. 2500 -> "2,500 min". */
export function formatMinutes(n) {
  const raw = Number(n);
  const v = Number.isFinite(raw) ? Math.round(raw) : 0;
  return `${v.toLocaleString('en-US')} min`;
}
