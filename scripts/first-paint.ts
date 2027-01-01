import { createElement } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { createServer, type Plugin } from 'vite';
import { benchmarkData } from './benchmark-data.ts';

/** Compile JSX straight to Preact's runtime. */
export const jsx = { runtime: 'automatic', importSource: 'preact' } as const;

/** Render the default page at build time and inline the shared stylesheet, so the first response paints on its own. */
export function firstPaint(): Plugin {
  return {
    name: 'first-paint',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      async handler(html, { bundle = {} }) {
        const styles = Object.values(bundle).flatMap((file) =>
          (file.type === 'asset' && file.fileName.endsWith('.css') && html.includes(file.fileName) ? [String(file.source)] : []));
        const pages = Object.values(bundle).flatMap((file) =>
          (file.type === 'chunk' && file.isDynamicEntry ? [[file.name.toLowerCase(), [file.fileName, ...file.imports, ...file.viteMetadata?.importedCss ?? []]] as const] : []));
        return {
          html: injectFirstPaint(html, await renderDefaultPage(), styles.join('')),
          tags: [{ tag: 'script', children: preloadScript(Object.fromEntries(pages)), injectTo: 'head' }],
        };
      },
    },
  };
}

/** Fetch the page's files alongside the entry script, which would only ask for them a round trip later. */
function preloadScript(pages: Record<string, readonly string[]>) {
  return `{
    const pages = ${JSON.stringify(pages)};
    const page = new URLSearchParams(location.search).get('page');
    for (const file of pages[Object.hasOwn(pages, page) ? page : 'benchmarks']) {
      const type = file.endsWith('.css') ? { rel: 'preload', as: 'style' } : { rel: 'modulepreload' };
      document.head.append(Object.assign(document.createElement('link'), { ...type, href: '/' + file, crossOrigin: '' }));
    }
  }`;
}

async function renderDefaultPage() {
  const server = await createServer({
    configFile: false,
    plugins: [benchmarkData()],
    oxc: { jsx },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  });
  try {
    // The page renders through the same prop translation as the browser.
    await server.ssrLoadModule('/src/preact-lite.ts');
    const { Benchmarks } = await server.ssrLoadModule('/src/Benchmarks.tsx');
    return renderToString(createElement(Benchmarks, null));
  } finally {
    await server.close();
  }
}

/** Fail the build if the template or the emitted stylesheet no longer matches. */
export function injectFirstPaint(html: string, markup: string, css: string) {
  const root = '<div id="root"></div>';
  const stylesheet = /<link\b[^>]*rel="stylesheet"[^>]*>/;
  if (html.split(root).length !== 2 || !stylesheet.test(html) || !markup || !css)
    throw new Error('First paint needs one empty root, one stylesheet link, rendered markup, and CSS.');
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\n\s+/g, '\n')
    .replace(root, () => `<div id="root">${markup}</div>`)
    .replace(stylesheet, () => `<style>${css}</style>`);
}
