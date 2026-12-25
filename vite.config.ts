import { configDefaults, defineConfig } from 'vitest/config';
import prefresh from '@prefresh/vite';
import tailwindcss from '@tailwindcss/vite';
import { benchmarkData } from './scripts/benchmark-data.ts';
import { firstPaint, jsx } from './scripts/first-paint.ts';

export default defineConfig(async ({ isPreview }) => ({
  // `react` and `react-dom` are npm aliases of @preact/compat, so the React source runs on Preact.
  // Skip HMR, Tailwind, and prerender plugins during Vitest and `vite preview`, which do not use them.
  plugins: isPreview
    ? []
    : process.env.VITEST
      ? [benchmarkData()]
      : [benchmarkData(), await prefresh(), tailwindcss(), firstPaint()],
  oxc: { jsx },
  build: {
    modulePreload: { polyfill: false },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'core',
              test: /(?:rolldown\/runtime|node_modules\/preact|src\/(?:SiteHeader|Brand|Icons|formatModel|formatDate|segments|useHydrated|usePage|preact-lite|default-selected|routes)\.[tj]sx?$)/,
            },
            {
              name: 'controls',
              test: /src\/(?:ChoiceMenu|Selection|useMediaQuery|Logo|pricing-store|model-presentation|charts\/interactions)\.[tj]sx?$/,
            },
            {
              name: 'benchmarks',
              test: /(?:virtual:benchmarks-core|src\/(?:Benchmarks|Charts|catalog-store|state|scales|chart-definitions|charts\/(?:Scatter|scatter-geometry|lazy-views))\.[tj]sx?$)/,
            },
            {
              name: 'card',
              test: /src\/charts\/(?:ConfigurationDetails|card-placement|PricingDetails)\.[tj]sx?$/,
            },
          ],
        },
      },
    },
  },
  // Pre-bundle Preact so the app and the Prefresh runtime share one instance in dev.
  optimizeDeps: { include: ['preact'] },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          isolate: false,
          exclude: [
            ...configDefaults.exclude,
            'tests/browser/**',
            'scripts/benchmark-data.test.ts',
            'src/Charts.test.tsx',
            'src/Efficiency.test.tsx',
            'src/comparison.test.ts',
            'src/data/speed-endpoints.test.ts',
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'isolated',
          isolate: true,
          include: [
            'scripts/benchmark-data.test.ts',
            'src/Charts.test.tsx',
            'src/Efficiency.test.tsx',
            'src/comparison.test.ts',
            'src/data/speed-endpoints.test.ts',
          ],
        },
      },
    ],
  },
}));
