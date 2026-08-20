// GitHub Actions pricing data, embedded from GitHub's public pricing page.
// Update this file when GitHub changes rates and bump PRICING_UPDATED.
//
// Sources (verified against the official calculator):
//   https://github.com/pricing/calculator
//   https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions
//
// What actually happened in 2026 (this is the opposite of the early rumor):
//   * On Jan 1 2026 GitHub CUT hosted-runner prices by roughly 39%:
//       Linux   $0.008 -> $0.006 /min
//       Windows $0.016 -> $0.010 /min
//       macOS   $0.080 -> $0.062 /min
//     The $0.002/min "platform fee" that made headlines is ALREADY BUNDLED
//     into these lower hosted rates — it is not an extra line on top.
//   * A SEPARATE $0.002/min charge for SELF-HOSTED runners was announced on
//     Dec 16 2025 for a Mar 1 2026 start, then postponed within ~48 hours
//     after backlash and never took effect. It is NOT charged today.
//
// So: hosted metered minutes bill at the rates below, with no extra per-minute
// fee stacked on top. Public repos on standard runners remain free.

export const PRICING_UPDATED = '2026-08-19';

// Clickable sources shown in the UI so a skeptical dev can verify the numbers.
export const PRICING_SOURCES = {
  calculator: 'https://github.com/pricing/calculator',
  billingDocs:
    'https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions',
};

// One-line summary of the 2026 change for display next to the pricing date.
export const PRICING_NOTE =
  'GitHub cut hosted Actions rates ~39% on Jan 1 2026 (the $0.002/min platform ' +
  'fee is already bundled in these rates). The separate self-hosted per-minute ' +
  'fee announced in Dec 2025 was postponed and never took effect.';

// No extra per-minute platform fee is stacked on hosted rates — the 2026 fee is
// bundled into the compute rates below, and the separate self-hosted fee that was
// announced never took effect. Kept exported (as 0) for API stability.
export const PLATFORM_FEE_PER_MIN = 0;

// Per-minute rates for the standard (2-core class) GitHub-hosted runners,
// post the Jan 1 2026 price cut. The platform fee is already included; nothing
// is added on top.
export const RUNNERS = {
  linux: {
    id: 'linux',
    label: 'Linux',
    computePerMin: 0.006,
    // Larger runners and other OSes bill Linux-minutes at a multiplier when
    // drawing down the plan's included allowance. Linux is the 1x baseline.
    allowanceMultiplier: 1,
  },
  windows: {
    id: 'windows',
    label: 'Windows',
    computePerMin: 0.01,
    allowanceMultiplier: 2,
  },
  macos: {
    id: 'macos',
    label: 'macOS',
    computePerMin: 0.062,
    allowanceMultiplier: 10,
  },
};

// GitHub plans and their included Actions minutes per month (private repos).
// Included minutes are counted in Linux-equivalent minutes: a Windows minute
// consumes 2 from the allowance, a macOS minute consumes 10.
export const PLANS = {
  free: {
    id: 'free',
    label: 'Free',
    seatPrice: 0,
    includedMinutes: 2000,
    includedStorageGb: 0.5,
  },
  team: {
    id: 'team',
    label: 'Team',
    seatPrice: 4,
    includedMinutes: 3000,
    includedStorageGb: 2,
  },
  enterprise: {
    id: 'enterprise',
    label: 'Enterprise',
    seatPrice: 21,
    includedMinutes: 50000,
    includedStorageGb: 50,
  },
};

// Rough monthly cost of representative self-hosted / third-party runners,
// used for the self-hosted break-even estimate. These are ballpark figures
// for an always-on 2-vCPU cloud VM; users should confirm with their provider.
export const SELF_HOSTED = {
  // A small always-on cloud VM (e.g. 2 vCPU) running a self-hosted runner.
  // Priced monthly, flat, regardless of minutes used.
  smallVmMonthly: 30,
  vcpu: 2,
};

// Number of days used to convert a per-day cadence into a monthly figure.
// GitHub bills per calendar month; 30.44 is the average month length.
export const DAYS_PER_MONTH = 30.44;
export const MONTHS_PER_YEAR = 12;
