# Atlas

AI model benchmarks at [atlas.mussejusse.com](https://atlas.mussejusse.com). Built with React on Preact (through `@preact/compat`), TypeScript, Tailwind CSS, and Vite.

## Development

```sh
pnpm install
pnpm dev
```

Serves locally at `http://127.0.0.1:4387`.

```sh
pnpm check          # Type check
pnpm test           # Unit tests
pnpm build          # Production build
pnpm test:browser   # Playwright tests (requires `pnpm exec playwright install chromium`)
```

## Data

Model benchmarks (`src/data/benchmarks.json`) sync from [Artificial Analysis](https://artificialanalysis.ai/models):

```sh
pnpm data:check     # Check upstream for changes
pnpm data:refresh   # Update benchmarks.json and changelog.json locally
pnpm data:sync      # Refresh in a temp worktree, run checks, and open/update a PR
```

`coding-agents.json`, `cyber-index.json`, and `subscriptions.json` are separate manual snapshots.

The Open models page reads `src/data/bob-bench.ts`, a manual snapshot of Unbiased Bob's BBW and BBC boards taken from his stream. Bob's pages are local files, so there is nothing to sync; update it by hand when he publishes new runs.

## Local service (macOS)

Serves `dist/` via LaunchAgent on `http://127.0.0.1:4387` (shares the port with `pnpm dev`):

```sh
pnpm local:start
pnpm local:stop
pnpm local:status
```

## Attribution

- Benchmarks: [Artificial Analysis](https://artificialanalysis.ai/)
- Open models: Unbiased Bob's BBW and BBC benchmarks
- Subscription estimates: [MyPriors](https://mypriors.com/) / [Real API Pricing](https://github.com/Fei2411/real-api-pricing)
- Original baseline and model logos: [Slopalytics](https://slopalytics.com/)
- Font: [IBM Plex Sans](https://github.com/google/fonts/tree/main/ofl/ibmplexsans) 3.201, subset to Atlas UI at weights 400 to 700 ([SIL OFL](public/fonts/OFL.txt))

Not affiliated with Artificial Analysis or Slopalytics.
