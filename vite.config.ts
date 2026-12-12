import { configDefaults, defineConfig } from 'vitest/config';
import prefresh from '@prefresh/vite';
import tailwindcss from '@tailwindcss/vite';
import { benchmarkData } from './scripts/benchmark-data.ts';
import { firstPaint, jsx } from './scripts/first-paint.ts';

export default defineConfig({
  // `react` and `react-dom` are npm aliases of @preact/compat, so the React source runs on Preact.
  plugins: [benchmarkData(), await prefresh(), tailwindcss(), firstPaint()],
  oxc: { jsx },
  build: {
    modulePreload: { polyfill: false },
  },
  // Pre-bundle Preact so the app and the Prefresh runtime share one instance in dev.
  optimizeDeps: { include: ['preact'] },
  test: { exclude: [...configDefaults.exclude, 'tests/browser/**'] },
});
