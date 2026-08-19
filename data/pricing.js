// GitHub Actions pricing data, embedded from GitHub's public pricing page.
// Update this file when GitHub changes rates and bump PRICING_UPDATED.
//
// Sources:
//   https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions
//   https://github.com/pricing
//
// The January 2026 change: GitHub added a flat platform fee of $0.002 per
// runner-minute on top of the existing per-minute runner (compute) rate.
// This applies to GitHub-hosted runners on metered (private-repo) usage.

export const PRICING_UPDATED = '2026-01-15';

// Platform fee added January 2026, charged per runner-minute on top of compute.
export const PLATFORM_FEE_PER_MIN = 0.002;

// Per-minute compute rates for the standard (2-core class) GitHub-hosted runners.
// These are the "runner" portion; the platform fee is added on top.
export const RUNNERS = {
  linux: {
    id: 'linux',
    label: 'Linux',
    computePerMin: 0.008,
    // Larger runners and other OSes bill Linux-minutes at a multiplier when
    // drawing down the plan's included allowance. Linux is the 1x baseline.
    allowanceMultiplier: 1,
  },
  windows: {
    id: 'windows',
    label: 'Windows',
    computePerMin: 0.016,
    allowanceMultiplier: 2,
  },
  macos: {
    id: 'macos',
    label: 'macOS',
    computePerMin: 0.08,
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
