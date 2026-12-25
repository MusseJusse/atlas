import { createHash } from 'node:crypto';
import { createServer, type Plugin } from 'vite';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { benchmarkData } from './benchmark-data.ts';

/** Compile JSX straight to Preact's runtime. */
export const jsx = { runtime: 'automatic', importSource: 'preact' } as const;

/** Find the index of the closing `}` matching the `{` at `openIndex`. */
function matchBrace(css: string, openIndex: number) {
  let depth = 0;
  for (let i = openIndex; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i;
  }
  return -1;
}

/**
 * Lift responsive `@media` blocks out of `@layer utilities` into `@layer responsive` so
 * lazy-loaded stylesheets' base utilities never override earlier responsive variants,
 * and drop unused Tailwind `@property --tw-*` declarations.
 */
export function optimizeCss(css: string): string {
  // 1. Lift width/height breakpoint @media blocks inside @layer utilities into @layer responsive.
  const utilToken = '@layer utilities{';
  const utilStart = css.indexOf(utilToken);
  if (utilStart !== -1) {
    const open = utilStart + utilToken.length - 1;
    const close = matchBrace(css, open);
    if (close !== -1) {
      const inner = css.slice(open + 1, close);
      const baseParts: string[] = [];
      const respParts: string[] = [];
      let i = 0;
      while (i < inner.length) {
        const start = i;
        while (i < inner.length && inner[i] !== '{' && inner[i] !== ';') i++;
        if (i >= inner.length) {
          baseParts.push(inner.slice(start));
          break;
        }
        if (inner[i] === ';') {
          i++;
          baseParts.push(inner.slice(start, i));
          continue;
        }
        const header = inner.slice(start, i);
        const end = matchBrace(inner, i);
        if (end === -1) {
          baseParts.push(inner.slice(start));
          break;
        }
        const block = inner.slice(start, end + 1);
        if (header.startsWith('@media') && /(?:width|height)/.test(header)) respParts.push(block);
        else baseParts.push(block);
        i = end + 1;
      }
      const replacement = `${utilToken}${baseParts.join('')}}${respParts.length ? `@layer responsive{${respParts.join('')}}` : ''}`;
      css = css.slice(0, utilStart) + replacement + css.slice(close + 1);
    }
  }

  // 2. Prune unused --tw-* custom properties and @property rules.
  const used = new Set<string>();
  for (const match of css.matchAll(/var\((--tw-[a-z0-9-]+)/g)) used.add(match[1]!);

  css = css.replace(/@property (--tw-[a-z0-9-]+)\{[^}]*\}/g, (rule, name: string) =>
    used.has(name) ? rule : '',
  );

  const propToken = '@layer properties{';
  const propStart = css.indexOf(propToken);
  if (propStart !== -1) {
    const open = propStart + propToken.length - 1;
    const close = matchBrace(css, open);
    if (close !== -1) {
      const block = css.slice(propStart, close + 1);
      const pruned = block.replace(/(--tw-[a-z0-9-]+):[^;{}]+;?/g, (decl, name: string) =>
        used.has(name) ? decl : '',
      );
      const hasAny = /--tw-/.test(pruned);
      css = css.slice(0, propStart) + (hasAny ? pruned : '') + css.slice(close + 1);
    }
  }

  return css.replace(/^\/\*![\s\S]*?\*\/\s*/, '');
}

// Vite hashes CSS names before optimizeCss runs, and /assets/ is cached as immutable, so the names carry its version too.
const cssVersion = createHash('sha256').update(`${matchBrace}${optimizeCss}`).digest('hex').slice(0, 8);

/** Render the default page at build time, with chart frames ready for client measurements. */
export function firstPaint(): Plugin {
  return {
    name: 'first-paint',
    apply: 'build',
    config: () => ({
      build: {
        rolldownOptions: {
          output: {
            assetFileNames: ({ names }) =>
              names.some((name) => name.endsWith('.css')) ? `assets/[name]-[hash]-${cssVersion}[extname]` : 'assets/[name]-[hash][extname]',
          },
        },
      },
    }),
    generateBundle(_options, bundle) {
      for (const entry of Object.values(bundle)) {
        if (entry.type === 'asset' && entry.fileName.endsWith('.css')) {
          entry.source = optimizeCss(String(entry.source));
        }
      }
    },
    transformIndexHtml: {
      order: 'post',
      async handler(html, { bundle }) {
        const server = await createServer({
          configFile: false,
          plugins: [benchmarkData()],
          oxc: { jsx },
          server: { middlewareMode: true, hmr: false, watch: null },
          optimizeDeps: { noDiscovery: true, include: [] },
          appType: 'custom',
        });
        let markup: string;
        try {
          const { Benchmarks } = await server.ssrLoadModule('/src/Benchmarks.tsx') as typeof import('../src/Benchmarks');
          markup = renderToString(createElement(Benchmarks));
        } finally {
          await server.close();
        }
        const styles = new Map(Object.values(bundle ?? {}).flatMap((entry) =>
          entry.type === 'asset' && entry.fileName.endsWith('.css')
            ? [[entry.fileName, String(entry.source)] as const]
            : [],
        ));
        return injectFirstPaint(html, markup, styles);
      },
    },
  };
}

/** Fail the build if the HTML template or emitted styles no longer match the prerender path. */
export function injectFirstPaint(html: string, markup: string, styles: ReadonlyMap<string, string>) {
  const root = '<div id="root"></div>';
  if (html.split(root).length !== 2 || !markup.trim())
    throw new Error('First paint requires exactly one empty root and nonempty rendered markup.');
  let inlined = 0;
  const result = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\n\s+/g, '\n')
    .replace(root, () => `<div id="root">${markup}</div>`)
    .replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, (link) => {
      const href = /href="([^"]+)"/.exec(link)?.[1];
      const asset = [...styles].find(([fileName]) => href?.endsWith(`/${fileName}`));
      if (!asset || !asset[1].trim()) throw new Error(`First paint could not inline stylesheet: ${href}`);
      inlined++;
      return `<style>${asset[1]}</style>`;
    });
  if (!inlined) throw new Error('First paint did not find an emitted stylesheet.');
  return result;
}
