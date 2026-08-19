// Ready-made example scenarios to prefill the calculator.

export const EXAMPLES = {
  solo: {
    label: 'Solo dev on Free plan',
    plan: 'free',
    isPrivate: true,
    seats: 1,
    workflows: [
      { name: 'CI', minutes: 4, runsPerDay: 6, os: 'linux', parallelJobs: 1 },
      { name: 'Nightly build', minutes: 10, runsPerDay: 1, os: 'linux', parallelJobs: 1 },
    ],
  },
  team: {
    label: 'Small team on Team plan',
    plan: 'team',
    isPrivate: true,
    seats: 5,
    workflows: [
      { name: 'Lint', minutes: 2, runsPerDay: 12, os: 'linux', parallelJobs: 1 },
      { name: 'Test matrix', minutes: 8, runsPerDay: 8, os: 'linux', parallelJobs: 3 },
      { name: 'Build', minutes: 12, runsPerDay: 3, os: 'linux', parallelJobs: 1 },
    ],
  },
  crossPlatform: {
    label: 'Cross-platform desktop app',
    plan: 'team',
    isPrivate: true,
    seats: 3,
    workflows: [
      { name: 'Linux build', minutes: 10, runsPerDay: 4, os: 'linux', parallelJobs: 1 },
      { name: 'Windows build', minutes: 15, runsPerDay: 4, os: 'windows', parallelJobs: 1 },
      { name: 'macOS build', minutes: 18, runsPerDay: 4, os: 'macos', parallelJobs: 1 },
    ],
  },
  publicOss: {
    label: 'Public open-source repo',
    plan: 'free',
    isPrivate: false,
    seats: 1,
    workflows: [
      { name: 'CI', minutes: 5, runsPerDay: 10, os: 'linux', parallelJobs: 2 },
    ],
  },
};

export function emptyWorkflow() {
  return { name: '', minutes: 5, runsPerDay: 5, os: 'linux', parallelJobs: 1 };
}
