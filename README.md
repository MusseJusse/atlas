# Atlas

AI model benchmarks at [atlas.mussejusse.com](https://atlas.mussejusse.com). Built with Preact, TypeScript, Tailwind CSS, and Vite.

## Development

```sh
pnpm install
pnpm dev
```

Serves locally at `http://127.0.0.1:4387`.

```sh
pnpm verify         # Lint, unit tests, type check, and build
pnpm lint           # Oxlint with type-aware rules
pnpm check          # Type check
pnpm test           # Unit tests
pnpm build          # Production build
pnpm test:browser   # Playwright tests (requires `pnpm exec playwright install chromium`)
pnpm inspect        # Check dist/ for overflow and errors, e.g. --routes '/,/?page=compare' --viewports 390x844 --themes light,dark
```

## Data

Model benchmarks (`src/data/benchmarks.json`) sync from [Artificial Analysis](https://artificialanalysis.ai/models):

```sh
pnpm data:check     # Check upstream for changes
pnpm data:refresh   # Update benchmarks.json and changelog.json locally
pnpm data:sync      # Refresh in a temp worktree, run checks, and open/update a PR
```

`subscriptions.json` is a separate manual snapshot.

## Local service (macOS)

Serves `dist/` via LaunchAgent on `http://127.0.0.1:4387` (shares the port with `pnpm dev`):

```sh
pnpm local:start
pnpm local:stop
pnpm local:status
```

## Attribution

- Benchmarks: [Artificial Analysis](https://artificialanalysis.ai/)
- Subscription estimates: [MyPriors](https://mypriors.com/) / [Real API Pricing](https://github.com/Fei2411/real-api-pricing)
- Original baseline and model logos: [Slopalytics](https://slopalytics.com/)
- Font: [IBM Plex Sans](https://github.com/google/fonts/tree/main/ofl/ibmplexsans) 3.201, subset to Atlas UI at weights 400 to 700 ([SIL OFL](public/fonts/OFL.txt))

Not affiliated with Artificial Analysis or Slopalytics.
