// Loaded into every node process in the sandbox through NODE_OPTIONS. Serves the two data sources from disk.
import { readFileSync } from 'node:fs';

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const file = fixture(url);
  return file ? new Response(readFileSync(file)) : real(input, init);
};
export function fixture(url) {
  const dir = process.env.EVAL_FIXTURES;
  if (url.hostname === 'artificialanalysis.ai')
    return `${dir}/${url.pathname === '/models' ? 'aa.html' : url.pathname.includes('fedcba') ? 'aa-providers.txt' : 'aa-models.txt'}`;
  if (url.hostname === 'mypriors.com' && url.pathname === '/api/v1/dataset') return `${dir}/priors.json.gz`;
  // Older eval configs still use the two snapshot views.
  if (url.hostname === 'mypriors.com') return `${dir}/priors-${url.searchParams.get('view') === 'benchmark' ? 'benchmark' : 'core'}.json`;
}
