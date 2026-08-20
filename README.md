# ActionsBill

**Paste your workflow YAML (or enter run time, frequency, and OS) — see your monthly GitHub Actions bill with the correct post-2026 rates, compare all three runner OSes side by side, and share a permalink to the result.**

**[Live demo → dukotah.github.io/actionsbill](https://dukotah.github.io/actionsbill/)**

On **January 1, 2026 GitHub _cut_ hosted Actions prices by roughly 39%** (Linux `$0.008 → $0.006`, Windows `$0.016 → $0.010`, macOS `$0.080 → $0.062`). The `$0.002/minute` "platform fee" that made headlines is **already bundled into those lower hosted rates** — it is not a separate charge stacked on top. A _separate_ `$0.002/min` fee for **self-hosted** runners was announced in December 2025, then postponed within days after backlash and **never took effect**. ActionsBill uses the real post-cut rates and links GitHub's own calculator so you can verify.

GitHub's native billing dashboard only shows a single monthly aggregate: no per-workflow breakdown, no forward-looking estimate. ActionsBill fills that gap. It's a fully static, zero-secret calculator — everything runs in your browser, nothing you type ever leaves the page.

## Features

- **Paste-your-workflow-YAML import** — drop in a `.github/workflows/*.yml` (or drag the file) and ActionsBill auto-fills each job's runner OS and matrix job count. Set minutes/run and runs/day (those aren't in the file) and you're done.
- **Shareable permalink** — every change is encoded into the URL hash, and a **Copy link to this estimate** button hands you a link that reproduces the exact bill. Share a computed number, not a screenshot.
- **All-3-OS side-by-side comparison** — the same workflows priced on Ubuntu vs Windows vs macOS, so the "macOS is ~10x" premium is concrete for _your_ jobs.
- **Correct 2026 pricing, with sources** — Linux `$0.006`, Windows `$0.010`, macOS `$0.062` per minute (the platform fee is bundled in), and a clickable link to [GitHub's official calculator](https://github.com/pricing/calculator) right next to the update date.
- **Monthly / daily / annual bill projection** from your actual workflow cadence.
- **Per-workflow breakdown** — add named workflows (e.g. `Lint: 2 min × 10/day`, `Build: 8 min × 3/day`) and see the cost of each.
- **Accurate mixed-OS overage** — the free allowance is spent cheapest-first and each OS's spilled minutes bill at that OS's real rate, so a Linux + Windows + macOS pipeline shows correct dollars (not a blended average).
- **Free-minutes allowance meter** — Free: 2,000 · Team: 3,000 · Enterprise: 50,000 Linux-equivalent min/mo, with an overage indicator.
- **Plan comparison** — Free vs Team vs Enterprise, each showing *your* projected bill side by side.
- **Public-repo aware** — standard runners on public repos are free and draw no allowance.
- **Copy-paste-ready optimization tips** — caching, path filtering, and concurrency each ship an actual YAML snippet with a **Copy YAML** button, plus OS-choice, matrix trimming, and a **self-hosted runner break-even** estimate.

## How it works

The bill is computed like GitHub bills it:

- Each job's run length is **rounded up to whole minutes** (GitHub's whole-minute billing).
- `cost per run = billed minutes × parallel jobs × per-minute rate` (the 2026 rate already includes the bundled platform fee; nothing extra is added on top).
- Windows and macOS minutes draw **2× and 10×** from your plan's included Linux-equivalent allowance.
- The included allowance is spent **cheapest-first**, then each OS's spilled-over minutes bill at that OS's own real rate. Public repositories on standard runners are free.

All of this math lives in pure ES modules under [`src/`](./src) with **zero browser globals**, so it runs and is tested under Node. [`index.html`](./index.html) is the only file that touches the DOM.

- [`src/compute.js`](./src/compute.js) — the cost/allowance/overage/break-even math and the OS comparison.
- [`src/tips.js`](./src/tips.js) — the optimization advice generator (with copy-paste YAML).
- [`src/parseWorkflow.js`](./src/parseWorkflow.js) — the dependency-free workflow-YAML parser (jobs, `runs-on`, matrix job counts).
- [`src/share.js`](./src/share.js) — the URL-hash permalink codec.
- [`data/pricing.js`](./data/pricing.js) — embedded GitHub pricing (with an update date stamp — bump it when GitHub changes rates).

## Pricing accuracy

The rates are verified against **[GitHub's official pricing calculator](https://github.com/pricing/calculator)** and the **[billing docs](https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions)** (both linked in the UI next to the update date). As of the snapshot date shown:

| Runner | Per-minute rate | Allowance multiplier |
|--------|-----------------|----------------------|
| Linux (Ubuntu) | `$0.006` | 1× |
| Windows | `$0.010` | 2× |
| macOS | `$0.062` | 10× |

The `$0.002/min` platform fee is **bundled into** these hosted rates, not added on top. The separate self-hosted per-minute fee announced in December 2025 was postponed and **never took effect**. Pricing is a best-effort snapshot as of the date shown; always confirm against your own billing dashboard. ActionsBill is not affiliated with GitHub.

## Run tests locally

```
node --test
```

102 tests cover the billing math, mixed-OS overage handling, plan comparison, OS multipliers, self-hosted break-even, the tip generator, the workflow-YAML parser, the OS-comparison table, and the permalink codec.

## Changelog

### 1.1.0 — Correctness, trust, and shareability

- **Fixed the pricing model to reality.** Replaced the old pre-cut rates and a double-counted `$0.002` fee with the correct post-Jan-2026 rates (Linux `$0.006`, Windows `$0.010`, macOS `$0.062`, fee bundled in). Re-anchored the narrative: GitHub _cut_ prices ~39% in 2026, it didn't add a surprise fee.
- **Fixed mixed-OS overage math.** Overage is now billed per-OS at each OS's real rate (allowance spent cheapest-first) instead of a blended-average smear that mis-billed the tool's own cross-platform example.
- **Added paste-your-workflow-YAML import** (with drag-and-drop) that parses jobs, `runs-on`, and matrix job counts.
- **Added a shareable permalink** — state is encoded in the URL hash with a Copy-link button.
- **Added an all-3-OS side-by-side comparison** for the entered workflows.
- **Made pricing verifiable** — clickable links to GitHub's calculator and billing docs next to the update date, plus an OG/Twitter share card.
- **Upgraded optimization tips** with copy-paste-ready YAML snippets (caching, path filters, concurrency).

## License

MIT © 2026 Dukotah
