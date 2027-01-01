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
  // Pre-bundle Preact so the app and the Prefresh runtime share one instance in dev.
  optimizeDeps: { include: ['preact'] },
  test: { exclude: [...configDefaults.exclude, 'tests/browser/**'] },
}));
