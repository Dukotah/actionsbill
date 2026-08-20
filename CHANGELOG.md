# Changelog

All notable changes to ActionsBill are documented here.

## [1.1.0] — 2026-08-19

### Fixed
- **Pricing model corrected to reality.** The tool previously used the pre-cut
  rates (Linux `$0.008` / Windows `$0.016` / macOS `$0.080`) **and** stacked a
  separate `$0.002/min` platform fee on top, overstating every private-repo bill.
  In fact GitHub _cut_ hosted rates ~39% on Jan 1 2026 (Linux `$0.006`, Windows
  `$0.010`, macOS `$0.062`) with the `$0.002` fee **bundled in**, and the separate
  self-hosted fee announced in Dec 2025 was postponed and never took effect. Rates
  now match [GitHub's official calculator](https://github.com/pricing/calculator).
- **Mixed-OS overage math.** Overage was pro-rated by a blended average across
  OSes, mis-billing the tool's own cross-platform example. It now spends the free
  allowance cheapest-first and bills each OS's spilled minutes at that OS's real
  rate (`computeOverageCost`).
- Removed the false "the 2026 platform fee surprised people" framing from the
  copy, tips, and README.

### Added
- **Paste-your-workflow-YAML import** with drag-and-drop
  (`src/parseWorkflow.js`) — parses jobs, `runs-on` → OS, and matrix job counts.
- **Shareable permalink** (`src/share.js`) — state encoded in the URL hash with a
  "Copy link to this estimate" button; hydrates from the hash on load.
- **All-3-OS side-by-side comparison** of the entered workflows (`compareOS`).
- **Verifiable pricing UI** — clickable links to GitHub's calculator and billing
  docs next to the update date, plus a one-line explanation of the 2026 change.
- **OG/Twitter share card** (`og.svg`) so permalinks render as a rich card.
- **Copy-paste-ready YAML** in the caching, path-filter, and concurrency tips.

### Tests
- Grew from 70 to 102 tests: new suites for the YAML parser, the permalink codec,
  the OS-comparison, and hand-checked mixed-OS overage (including the flagship
  cross-platform example). Existing tests updated to assert the corrected rates.

## [1.0.0]

- Initial release: static GitHub Actions cost calculator with per-workflow
  breakdown, allowance/overage handling, plan comparison, and optimization tips.
