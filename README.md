# ActionsBill

**Enter your workflow run time, frequency, and OS type — see your monthly GitHub Actions bill before it surprises you, with the 2026 platform fee included and practical optimization tips to cut it.**

**[Live demo → dukotah.github.io/actionsbill](https://dukotah.github.io/actionsbill/)**

In January 2026 GitHub added a flat **$0.002/minute platform fee** to GitHub Actions on top of the existing per-minute runner rates — and a wave of unexpected bills followed. GitHub's native billing dashboard only shows a single monthly aggregate: no per-workflow breakdown, no forward-looking estimate. ActionsBill fills that gap.

It's a fully static, zero-secret calculator. Everything runs in your browser — nothing you type ever leaves the page.

## Features

- **Monthly / daily / annual bill projection** from your actual workflow cadence.
- **2026 platform fee built in** — the $0.002/min charge is applied on top of compute so your estimate reflects today's real pricing.
- **Per-workflow breakdown** — add named workflows (e.g. `Lint: 2 min × 10/day`, `Build: 8 min × 3/day`) and see the cost of each.
- **Multi-OS aware** — Linux ($0.008/min), Windows (2×), and macOS (10×), including how each draws from your included-minutes allowance.
- **Free-minutes allowance meter** — see how much of your plan's included minutes you consume and where overage kicks in (Free: 2,000 · Team: 3,000 · Enterprise: 50,000 Linux-equivalent min/mo).
- **Plan comparison** — Free vs Team vs Enterprise, each showing *your* projected bill side by side.
- **Public-repo aware** — standard runners on public repos are free and draw no allowance; ActionsBill knows it.
- **Optimization tips** — caching (typically 30–50% savings), path filtering, concurrency cancellation, OS choice, matrix trimming, and a **self-hosted runner break-even** estimate based on your usage.

## How it works

The bill is computed like GitHub bills it:

- Each job's run length is **rounded up to whole minutes** (GitHub's whole-minute billing).
- `cost per run = billed minutes × parallel jobs × (compute rate + $0.002 platform fee)`.
- Windows and macOS minutes draw **2× and 10×** from your plan's included Linux-equivalent allowance.
- Included minutes are applied before overage; only the spilled-over minutes bill at list price. Public repositories on standard runners are free.

All of this math lives in pure ES modules under [`src/`](./src) with **zero browser globals**, so it runs and is tested under Node. [`index.html`](./index.html) is the only file that touches the DOM.

- [`src/compute.js`](./src/compute.js) — the cost/allowance/break-even math.
- [`src/tips.js`](./src/tips.js) — the optimization advice generator.
- [`data/pricing.js`](./data/pricing.js) — embedded GitHub pricing (with an update date stamp — bump it when GitHub changes rates).

> Pricing is a best-effort snapshot of GitHub's public rates as of the date shown in the UI. Always confirm against your own billing dashboard. ActionsBill is not affiliated with GitHub.

## Run tests locally

```
node --test
```

55 tests cover the billing math, allowance/overage handling, plan comparison, OS multipliers, self-hosted break-even, and the tip generator.

## License

MIT © 2026 Dukotah
