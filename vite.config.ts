import { configDefaults, defineConfig } from 'vitest/config';
import prefresh from '@prefresh/vite';
import tailwindcss from '@tailwindcss/vite';
import { benchmarkData } from './scripts/benchmark-data.ts';
import { firstPaint, jsx } from './scripts/first-paint.ts';

export default defineConfig(async ({ isPreview }) => ({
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
          // Each group also takes everything its files import, so list only the modules that nothing else in it imports.
          groups: [
            {
              name: 'core',
              test: /src\/(?:SiteHeader|formatModel|formatDate|useHydrated|usePage|preact-lite|lazy)\.[tj]sx?$/,
            },
            {
              name: 'controls',
              test: /src\/(?:ChoiceMenu|Selection|useMediaQuery|Logo|pricing-store|model-presentation|charts\/interactions)\.[tj]sx?$/,
            },
            {
              name: 'benchmarks',
              test: /src\/Benchmarks\.tsx$/,
            },
            {
              name: 'card',
              test: /src\/charts\/(?:ConfigurationDetails|card-placement)\.[tj]sx?$/,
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
          ],
        },
      },
    ],
  },
}));
