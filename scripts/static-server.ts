import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';

const mimeTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export interface StaticServer {
  url: string;
  port: number;
  server: Server;
  close: () => Promise<void>;
}

/** Resolve a URL pathname safely inside `root`, falling back to `index.html` for SPA routes. */
export function resolveStaticPath(root: string, pathname: string): string | null {
  const cleanRoot = resolve(root);
  const decoded = decodeURIComponent(pathname.split('?')[0] ?? '/');
  const trimmed = decoded.replace(/^\/+/, '');
  const candidate = resolve(cleanRoot, trimmed || 'index.html');
  if (candidate !== cleanRoot && !candidate.startsWith(`${cleanRoot}${sep}`)) return null;
  if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  const fallback = join(cleanRoot, 'index.html');
  return existsSync(fallback) ? fallback : null;
}

/** Serve a built static directory over localhost with minimal startup overhead (<5ms). */
export async function startStaticServer(
  distDir: string,
  { host = '127.0.0.1', port = 0 }: { host?: string; port?: number } = {},
): Promise<StaticServer> {
  const root = resolve(distDir);
  if (!existsSync(join(root, 'index.html'))) {
    throw new Error(`Missing built site at ${join(root, 'index.html')}. Run pnpm build first.`);
  }

  const server = createServer((req, res) => {
    let filePath: string | null = null;
    try {
      filePath = resolveStaticPath(root, req.url ?? '/');
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }
    if (!filePath) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const contentType = mimeTypes[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath).pipe(res);
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address() as AddressInfo;
  return {
    url: `http://${host}:${address.port}`,
    port: address.port,
    server,
    close: () =>
      new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => (error ? rejectClose(error) : resolveClose()));
      }),
  };
}
