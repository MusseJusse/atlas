import { expect, test, type Page } from '@playwright/test';
import { defaultSelected } from '../../src/default-selected';

const browserErrors = new WeakMap<Page, string[]>();

test.afterEach(async ({ page }) => expect(browserErrors.get(page)).toEqual([]));

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  browserErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  // Ignore the external analytics service, which is not part of application startup.
  await page.route('**/_vercel/**', (route) => route.fulfill({ status: 204, body: '' }));
  await page.route('**/vitals.vercel-insights.com/**', (route) => route.fulfill({ status: 204, body: '' }));
});

test('changelog keeps Added whole, windows All changes with focus preserved, and recovers from archive errors', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // Fail archive fetches until the Retry UI shows, then let the retry succeed. A failed hover
  // prefetch can settle before the click's effect subscribes, so the first fetch alone is not enough.
  let failArchive = true;
  await page.route('**/*changelog-archive*.json', async (route) => {
    if (failArchive) await route.abort();
    else await route.continue();
  });

  await page.goto('/?page=changelog');
  await expect(page.getByRole('heading', { name: 'Model changes', exact: true })).toBeVisible();
  // Added mounts whole (no virtual feed wrapper) so native Ctrl+F reaches every entry.
  await expect(page.locator('#changelog-workspace [role="feed"]')).toHaveCount(0);
  expect(await page.locator('#changelog-workspace article').count()).toBeGreaterThan(50);

  // First attempt fails cleanly with Retry UI (no uncaught errors).
  await page.getByRole('button', { name: 'All', exact: true }).click();
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();
  // Clicking the active filter again keeps the way out.
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(retry).toBeVisible();
  failArchive = false;
  await retry.click();

  // Archive loads into bounded virtual feed with speed & time hidden by default.
  const feed = page.locator('#changelog-workspace [role="feed"]');
  await expect(feed).toBeVisible();
  const timingSwitch = page.getByRole('switch', { name: /Include speed & time/ });
  await expect(timingSwitch).toHaveAttribute('aria-checked', 'false');
  await timingSwitch.click();
  await expect(timingSwitch).toHaveAttribute('aria-checked', 'true');
  const mountedNodes = await page.evaluate(() => document.querySelectorAll('*').length);
  expect(mountedNodes).toBeLessThan(2500);

  // Focus the last exact-value button of the first expandable article, open it, scroll to 40,000px,
  // verify focus stays on that button, and verify Tab moves to the next chronological expandable article (not one near 40,000px).
  const expandableArticles = feed.locator('article', { has: page.locator('th button[aria-expanded]') });
  const firstExpandable = expandableArticles.first();
  const nextExpandableHeading = await expandableArticles.nth(1).locator('h3').textContent();
  const exactBtn = firstExpandable.locator('th button[aria-expanded]').last();
  await exactBtn.focus();
  await exactBtn.click();
  await expect(exactBtn).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => window.scrollTo(0, 40000));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON');
  await page.keyboard.press('Tab');
  const tabbedHeading = await page.evaluate(() => document.activeElement?.closest('article')?.querySelector('h3')?.textContent ?? '');
  expect(tabbedHeading).toBe(nextExpandableHeading);

  // Resizing while scrolled deep (700,000px) between desktop, 390px, and 320px keeps virtualized archive rows,
  // including a floating focused row, free of overlap in the frame that gets painted. The sampler is a
  // ResizeObserver created after the list's own, so it reads layout after the list's resize handling runs and
  // before paint. Each width gets its own wait so Playwright cannot coalesce the resizes.
  const resizeSequence = async () => {
    await page.evaluate(() => {
      const win = window as unknown as { __worstOverlap: number; __sampler?: ResizeObserver };
      win.__worstOverlap = 0;
      win.__sampler = new ResizeObserver(() => {
        const rects = [...document.querySelectorAll<HTMLElement>('[data-vkey]')]
          .map((el) => el.getBoundingClientRect())
          .sort((a, b) => a.top - b.top);
        for (let i = 1; i < rects.length; i++) {
          win.__worstOverlap = Math.max(win.__worstOverlap, rects[i - 1]!.bottom - rects[i]!.top);
        }
      });
      win.__sampler.observe(document.querySelector('[role="feed"]')!);
    });
    for (const size of [{ width: 390, height: 844 }, { width: 320, height: 740 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(size);
      await settle();
    }
    const worst = await page.evaluate(() => {
      const win = window as unknown as { __worstOverlap: number; __sampler?: ResizeObserver };
      win.__sampler?.disconnect();
      return Math.round(win.__worstOverlap);
    });
    expect(worst).toBeLessThanOrEqual(1);
  };
  const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  // Focus far above the window. Each width change also keeps the first visible row where the reader left it.
  await page.evaluate(() => window.scrollTo(0, 700000));
  await settle();
  await resizeSequence();
  const visibleRowTop = (key?: string) =>
    page.evaluate((wanted) => {
      const rows = [...document.querySelectorAll<HTMLElement>('[data-vkey]:not([data-vfloating="true"])')];
      const row = wanted
        ? rows.find((el) => el.dataset.vkey === wanted)
        : rows.find((el) => el.getBoundingClientRect().bottom > 0);
      return row ? { key: row.dataset.vkey!, top: row.getBoundingClientRect().top } : null;
    }, key);
  for (const size of [{ width: 390, height: 900 }, { width: 320, height: 900 }, { width: 1280, height: 900 }]) {
    await page.evaluate(() => window.scrollBy(0, 50));
    await settle();
    const before = await visibleRowTop();
    expect(before).not.toBeNull();
    await page.setViewportSize(size);
    await settle();
    const after = await visibleRowTop(before!.key);
    expect(Math.abs(after!.top - before!.top)).toBeLessThanOrEqual(2);
  }

  // Focus just below the mounted window: focus the last expandable row, then scroll up until it floats.
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[role="feed"] [data-vkey] button[aria-expanded]')];
    buttons.at(-1)?.focus({ preventScroll: true });
  });
  for (let i = 0; i < 60 && (await page.locator('[data-vfloating="true"]').count()) === 0; i++) {
    await page.evaluate(() => window.scrollBy(0, -100));
    await settle();
  }
  expect(await page.locator('[data-vfloating="true"]').count()).toBe(1);
  await resizeSequence();

  // A jump that lands partly past the mounted window paints rows over the whole viewport in the same frame.
  await page.evaluate(() => window.scrollTo(0, 40000));
  await settle();
  const uncovered = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const rows = [...document.querySelectorAll<HTMLElement>('[data-vkey]:not([data-vfloating="true"])')];
        const lastBottom = rows.at(-1)!.getBoundingClientRect().bottom;
        window.scrollBy(0, lastBottom - 20);
        requestAnimationFrame(() => {
          const bottoms = [...document.querySelectorAll<HTMLElement>('[data-vkey]:not([data-vfloating="true"])')].map(
            (el) => el.getBoundingClientRect().bottom,
          );
          resolve(Math.max(0, window.innerHeight - Math.max(...bottoms)));
        });
      }),
  );
  expect(uncovered).toBe(0);

  // Growing the viewport height a lot paints rows into the new space in the same frame.
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.evaluate(() => window.scrollTo(0, 40000));
  await settle();
  await page.evaluate(() => {
    const win = window as unknown as { __uncovered: number };
    win.__uncovered = 0;
    window.addEventListener(
      'resize',
      () =>
        requestAnimationFrame(() => {
          const bottoms = [...document.querySelectorAll<HTMLElement>('[data-vkey]:not([data-vfloating="true"])')].map(
            (el) => el.getBoundingClientRect().bottom,
          );
          win.__uncovered = Math.max(0, window.innerHeight - Math.max(...bottoms));
        }),
      { once: true },
    );
  });
  await page.setViewportSize({ width: 1280, height: 1650 });
  await settle();
  expect(await page.evaluate(() => (window as unknown as { __uncovered: number }).__uncovered)).toBe(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Switching from All changes back to Added must never spike DOM nodes by un-virtualizing the archive.
  await page.evaluate(() => {
    const win = window as unknown as { __peakNodes: number; __mo?: MutationObserver };
    win.__peakNodes = document.querySelectorAll('*').length;
    win.__mo = new MutationObserver(() => {
      const n = document.querySelectorAll('*').length;
      if (n > win.__peakNodes) win.__peakNodes = n;
    });
    win.__mo.observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole('button', { name: 'Added', exact: true }).click();
  await expect(page.locator('#changelog-workspace [role="feed"]')).toHaveCount(0);
  const peakNodes = await page.evaluate(() => {
    const win = window as unknown as { __peakNodes: number; __mo?: MutationObserver };
    win.__mo?.disconnect();
    return win.__peakNodes;
  });
  expect(peakNodes).toBeLessThan(2500);

  // Clear only the expected browser network log from our simulated route.abort(); any runtime/unhandled error still fails.
  const errors = browserErrors.get(page) ?? [];
  const unexpected = errors.filter((message) => !message.includes('Failed to load resource: net::ERR_FAILED'));
  errors.length = 0;
  errors.push(...unexpected);
});

test('production HTML includes content and CSS, and default hydration preserves its DOM', async ({ page }) => {
  let release = () => {};
  const scripts = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/assets/*.js', async (route) => { await scripts; await route.continue(); });
  try {
    const response = await page.goto('/', { waitUntil: 'commit' });
    const html = await response!.text();
    expect(html).toContain('<div id="root"><');
    expect(html).toContain('<style>');
    expect(html).not.toMatch(/<link[^>]+rel="stylesheet"/);
    const main = await page.getByRole('main').elementHandle();
    expect(main).not.toBeNull();
    release();
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await main!.evaluate((element) => element.isConnected)).toBe(true);
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  } finally { release(); }
});

test('controls work while the UI font response is stalled', async ({ page }) => {
  let release = () => {};
  const fonts = new Promise<void>((resolve) => { release = resolve; });
  let requested = () => {};
  const fontRequested = new Promise<void>((resolve) => { requested = resolve; });
  await page.route('**/*.woff2', async (route) => { requested(); await fonts; await route.continue(); });
  try {
    await page.goto('/', { waitUntil: 'commit' });
    await fontRequested;
    // Wait for hydration while the font is still stalled so the click does not land on static SSR markup.
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    release();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const dimensions = await page.locator('#cost-intelligence svg[role=group]').evaluate((svg) => svg.getAttribute('viewBox')!.split(' ').map(Number));
    expect(dimensions[2]).toBeGreaterThan(0);
    expect(dimensions[3]).toBeGreaterThan(0);
  } finally { release(); }
});

test('a cold section keeps the current page on screen until its chunk loads', async ({ page }) => {
  let release = () => {};
  const chunk = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/assets/Efficiency-*.js', async (route) => { await chunk; await route.continue(); });
  try {
    await page.goto('/');
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
    await page.getByRole('link', { name: 'Efficiency', exact: true }).click();
    await page.waitForTimeout(300);
    await expect(page.getByRole('status').filter({ hasText: 'Loading efficiency' })).toHaveCount(0);
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
    // The URL moves with the page, so Benchmarks controls used while waiting can't overwrite it.
    expect(new URL(page.url()).searchParams.get('page')).toBeNull();
    release();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('cheapest model');
    await expect(page).toHaveURL(/page=efficiency/);
  } finally { release(); }
});

test('a page that fails to download offers a reload', async ({ page }) => {
  await page.route('**/assets/Compare-*.js', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  const reload = page.getByRole('button', { name: 'Reload' });
  await expect(reload).toBeVisible();
  await page.unroute('**/assets/Compare-*.js');
  await reload.click();
  await expect(page.locator('#compare')).toBeVisible();
  browserErrors.set(page, []);
});

test('clicking the page a pending Back is loading still opens it', async ({ page }) => {
  let release = () => {};
  const chunk = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/assets/Efficiency-*.js', async (route) => { await chunk; await route.continue(); });
  try {
    await page.goto('/?page=changelog');
    await expect(page.getByRole('heading', { name: 'Model changes', level: 1 })).toBeVisible();
    // Stand in for a cold Efficiency entry left in history, e.g. by a reload.
    await page.evaluate(() => { history.pushState(null, '', '?page=efficiency'); history.pushState(null, '', '?page=changelog'); });
    await page.goBack();
    await page.getByRole('link', { name: 'Efficiency', exact: true }).click();
    release();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('cheapest model');
    await expect(page).toHaveURL(/page=efficiency/);
  } finally { release(); }
});

test('Back from a reloaded Benchmarks page returns to the page before it', async ({ page }) => {
  await page.goto('/?page=changelog');
  await page.getByRole('link', { name: 'Benchmarks', exact: true }).click();
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.reload();
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Model changes', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/page=changelog/);
});

test('saved dark views and back/forward restore chart and filter state', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('benchmark-theme', 'dark'));
  await page.goto(`/?selected=${defaultSelected[0]}&chart=intelligence`);
  const vertical = (label: string) => page.locator(`summary[aria-label="Vertical axis: ${label}"]`);
  await expect(vertical('Intelligence index')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  await expect(page.locator('.models-btn-n')).toHaveText('1');
  await expect(page.locator('#intelligence svg[role=group]')).toBeVisible();
  await page.evaluate(() => {
    history.pushState(null, '', '?selected=&chart=cost-task');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.models-btn-n')).toHaveText('0');
  await expect(vertical('Cost per task')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.models-btn-n')).toHaveText('1');
  await expect(vertical('Intelligence index')).toBeVisible();
  await page.goForward();
  await expect(page.locator('.models-btn-n')).toHaveText('0');
  await expect(vertical('Cost per task')).toBeVisible();
});

test('a shared link keeps its models when their data fails to load', async ({ page }) => {
  const search = '?selected=grok-4-7,gpt-6-luna';
  await page.route('**/assets/*virtual_benchmarks-*.js', (route) => route.abort());
  await page.goto(`/${search}`);
  const reload = page.getByRole('button', { name: 'Reload' });
  await expect(reload).toBeVisible();
  expect(new URL(page.url()).search).toBe(search);
  await page.unroute('**/assets/*virtual_benchmarks-*.js');
  await reload.click();
  await expect(page.locator('.models-btn-n')).toHaveText('2');
  browserErrors.set(page, []);
});

test('switching a log chart to linear plots models that only fit a linear axis', async ({ page }) => {
  await page.goto('/?selected=command-a-plus');
  await expect(page.getByText('No models to display').first()).toBeVisible();
  await page.getByRole('button', { name: 'Linear', exact: true }).first().click();
  await expect(page.getByText('No models to display')).toHaveCount(0);
});

test('the skip link is visible when focused after lazy styles load', async ({ page }) => {
  await page.goto('/?chart=intelligence');
  await expect(page.locator('#intelligence svg[role=group]')).toBeVisible();
  const skip = page.getByRole('link', { name: 'Skip to benchmarks' });
  await skip.focus();
  expect((await skip.boundingBox())!.width).toBeGreaterThan(100);
});

test('axis menus switch between scatter plots and rankings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('summary[aria-label^="Horizontal axis"]:visible').click();
  const menu = page.getByRole('group', { name: 'Horizontal axis' }).filter({ visible: true });
  expect((await menu.boundingBox())!.x).toBeGreaterThanOrEqual(0);
  await menu.getByRole('button', { name: 'Time per task', exact: true }).click();
  await expect(page).toHaveURL(/chart=time-intelligence/);
  await expect(page.locator('#time-intelligence svg[role=group]')).toBeVisible();
  await page.locator('summary[aria-label^="Vertical axis"]').click();
  await page.getByRole('button', { name: 'Time per task', exact: true }).click();
  await expect(page).toHaveURL(/chart=time-task/);
  await expect(page.locator('#time-task .ranking-row').first()).toBeVisible();
  await expect(page.locator('summary[aria-label="Horizontal axis: Models, ranked"]:visible')).toBeVisible();
});

test('the model picker opens from its button or the slash key and closes outside it', async ({ page }) => {
  await page.goto('/');
  const picker = page.getByRole('dialog', { name: 'Model filters' });
  // Charts mount after hydration, which is when the shortcut starts listening.
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.keyboard.press('/');
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('searchbox', { name: 'Search models' })).toBeFocused();
  const helium = picker.locator('[data-section="Frontier"]').getByRole('button', { name: /Gemini Helium/ });
  await expect(helium).toHaveAttribute('aria-pressed', 'true');
  await helium.click();
  await expect(page.locator('button[aria-controls="model-filters"]:visible')).toContainText('9 models');
  // The click that closes the picker must not also flip the control under it.
  const frontier = page.getByRole('button', { name: 'Frontier', exact: true });
  const box = (await frontier.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(picker).toHaveCount(0);
  await expect(frontier).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('button[aria-controls="model-filters"]:visible').click();
  await expect(picker).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(picker).toHaveCount(0);
});

test('turning off a model under Other keeps its row and focus until the picker closes', async ({ page }) => {
  await page.goto('/?selected=gpt-6-1-sol,gpt-6-luna');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.keyboard.press('/');
  const other = page.locator('[data-section="Other"]');
  const row = other.getByRole('button', { name: 'GPT-6.1 Sol', exact: true });
  await row.focus();
  await page.keyboard.press('Space');
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await expect(row).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox', { name: 'Search models' })).toBeFocused();
  await expect(other).toHaveCount(0);
});

test('picker search results keep loading after browsing every model', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.keyboard.press('/');
  const picker = page.getByRole('dialog', { name: 'Model filters' });
  await picker.getByRole('button', { name: 'Show more models' }).click();
  await picker.getByRole('searchbox', { name: 'Search models' }).fill('qwen');
  const results = picker.locator('[data-section="Results"] > button[aria-pressed]');
  await expect(results).toHaveCount(40);
  await results.last().scrollIntoViewIfNeeded();
  await expect.poll(() => results.count()).toBeGreaterThan(40);
});

test('phones search models from a field and change chart settings in a sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  const field = page.getByRole('button', { name: /^Search models/ });
  const beforeCount = Number(((await field.textContent()) ?? '').match(/(\d+)\s+selected/)?.[1] ?? 0);
  expect(beforeCount).toBeGreaterThan(0);
  await field.click();
  const picker = page.getByRole('dialog', { name: 'Model filters' });
  const search = picker.getByRole('searchbox', { name: 'Search models' });
  await expect(search).toBeFocused();
  await search.fill('gemini 4 carbon');
  // While typing, the results take the space the selection presets used.
  await expect(picker.getByRole('group', { name: 'Model selection' })).toHaveCount(0);
  await picker.getByRole('button', { name: /Gemini 4 Carbon/ }).click();
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(field).toContainText(`${beforeCount + 1} selected`);
  await expect(field).toBeFocused();

  await page.getByRole('button', { name: 'Chart settings' }).filter({ visible: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Chart settings' });
  await sheet.getByRole('button', { name: 'Linear', exact: true }).click();
  await expect(page).toHaveURL(/linear=cost-intelligence/);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('summary[aria-label="Horizontal axis: Cost per task, linear"]:visible')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Rotating past the breakpoint hides the sheet's row, so the sheet must close rather than leave the page inert.
  await page.getByRole('button', { name: 'Chart settings' }).filter({ visible: true }).click();
  await expect(sheet).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(sheet).toHaveCount(0);
});

test('ultra-cramped viewports fall back to rankings by default while standard phones keep scatter and URLs override', async ({ page }) => {
  // Standard phones keep the cost vs intelligence scatter plot by default.
  for (const size of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  }

  // Ultra-cramped viewports (< 300px wide or < 360px tall) fall back to ranked Intelligence by default.
  await page.setViewportSize({ width: 280, height: 653 });
  await page.goto('/');
  await expect(page.locator('#intelligence .ranking-row').first()).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto('/');
  await expect(page.locator('#intelligence svg[role=group]')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');

  // Explicit chart URL parameters still override the compact fallback.
  await page.setViewportSize({ width: 280, height: 653 });
  await page.goto('/?chart=cost-intelligence');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await expect(page).toHaveURL(/chart=cost-intelligence/);
});

test('phone rankings plot configurations and expand without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/?chart=intelligence');
  const ranking = page.locator('#intelligence .ranking');
  const row = ranking.locator('.ranking-row').first();
  await expect(row).toBeVisible();
  await expect(row.locator('[data-configuration]').first()).toBeVisible();
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(ranking.locator('.ranking-configurations button').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('phone efficiency rows open into their records without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?page=efficiency');
  const row = page.getByRole('button', { name: /^Score ≥ 40:/ });
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('list', { name: 'Score ≥ 40 records' }).getByRole('listitem').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // The narrowest phones wrap the elapsed time instead of running the multiplier into the score.
  await page.setViewportSize({ width: 320, height: 740 });
  const overlaps = await page.locator('.ladder-toggle').evaluateAll((rows) => rows.filter((row) =>
    row.querySelector('.ladder-score')!.getBoundingClientRect().right > row.querySelector('.ladder-change-text > span')!.getBoundingClientRect().left).length);
  expect(overlaps).toBe(0);
});

test('desktop efficiency rows expand without clipping inside the sheet', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?page=efficiency');
  await page.getByRole('button', { name: /^Score ≥ 40:/ }).click();
  const clipped = await page.locator('#efficiency-workspace').evaluate((element) => element.scrollHeight > element.clientHeight);
  expect(clipped).toBe(false);
});

test('combined bars fit the defaults and keep keyboard selection usable when more models scroll', async ({ page }) => {
  await page.setViewportSize({ width: 601, height: 900 });
  await page.goto('/?chart=intelligence&combined=true');
  const chart = page.locator('#intelligence svg[role=group]');
  const scrollArea = chart.locator('..');
  const families = chart.locator('[data-bar-family]');
  await expect(families).toHaveCount(10);
  expect(await scrollArea.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  const selection = await families.evaluateAll((groups) => groups.map((group) => group.getAttribute('data-bar-family')).join(','));
  await page.goto(`/?chart=intelligence&combined=true&selected=${selection},gemini-4-carbon,gemini-4-hydrogen`);
  await expect(families).toHaveCount(12);
  expect(await scrollArea.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  const axis = page.locator('#intelligence [data-fixed-bar-axis]');
  const axisX = (await axis.boundingBox())!.x;
  const controls = chart.locator('g[role=button]');
  const last = controls.last();
  await last.focus();
  await expect.poll(() => scrollArea.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect((await axis.boundingBox())!.x).toBe(axisX);
  await page.keyboard.press('Enter');
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(last).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('combined bars are opt-in from chart settings and survive a reload', async ({ page }) => {
  await page.goto('/?chart=intelligence');
  const section = page.locator('#intelligence');
  const bars = section.locator('svg[role=group] g[role=button] > rect[data-bar-segment]');
  await expect(bars.first()).toBeVisible();
  const positions = () => bars.evaluateAll((rects) => rects.slice(0, 2).map((rect) => rect.getAttribute('x')));
  const separate = await positions();
  expect(separate[0]).not.toBe(separate[1]);
  await section.locator('summary[aria-label="Chart settings"]').click();
  const toggle = section.getByRole('button', { name: 'Combine reasoning bars', exact: true });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/combined=true/);
  await expect.poll(async () => { const [a, b] = await positions(); return a === b; }).toBe(true);
  await page.reload();
  await expect(bars.first()).toBeVisible();
  const combined = await positions();
  expect(combined[0]).toBe(combined[1]);
  await section.locator('summary[aria-label="Chart settings"]').click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(page).not.toHaveURL(/combined=/);
  await expect.poll(positions).toEqual(separate);
});

for (const combined of [false, true]) {
  test(`bar hover ignores empty space and value labels, combined=${combined}`, async ({ page }) => {
    await page.goto(`/?chart=intelligence&selected=${defaultSelected[0]}&combined=${combined}`);
    const section = page.locator('#intelligence');
    const bars = section.locator('rect[data-bar-segment]');
    await expect(bars.first()).toBeVisible();
    const bounds = await bars.evaluateAll((rects) => rects.map((rect) => {
      const { x, y, width, height } = rect.getBoundingClientRect();
      return { x, y, width, height };
    }));
    const bar = bounds.toSorted((a, b) => a.y - b.y)[0]!;
    const centerX = bar.x + bar.width / 2;
    const details = section.getByRole('complementary', { name: 'Selected configuration' });
    await page.mouse.move(centerX, bar.y + bar.height / 2);
    await expect(details).toBeVisible();
    await page.mouse.move(centerX, bar.y - 20);
    await expect(details).not.toBeVisible();
    await page.mouse.move(centerX, bar.y - 8);
    await expect(details).not.toBeVisible();
    await page.mouse.move(centerX, bar.y + Math.min(3, bar.height / 2));
    await expect(details).toBeVisible();
  });
}

test('score rows pin the same point across layouts and restore focus on close', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  const family = await page.locator('[data-series-family]').evaluateAll((series) =>
    series.find((el) => el.querySelectorAll('[data-point]').length > 1)?.getAttribute('data-series-family') ?? '');
  expect(family).toBeTruthy();
  const row = page.locator(`[data-label-family="${family}"]`);
  const curve = page.locator(`[data-series-family="${family}"]`);
  const details = page.getByRole('complementary', { name: 'Selected configuration' });
  await curve.locator('[data-point]').first().press('Enter');
  await expect(details).toBeVisible();
  await expect(row).toHaveAttribute('data-active', 'true');
  await expect(row).toHaveAttribute('data-endpoint', 'false');
  await page.keyboard.press('Escape');
  await row.hover();
  await expect(curve).toHaveAttribute('data-series-active', 'true');
  const score = await row.locator('b').innerText();
  await row.press('Enter');
  await expect(details).toContainText(score);
  const endpoint = curve.locator('[data-point]').last();
  await expect(endpoint).toHaveAttribute('aria-pressed', 'true');
  await expect(details).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.move(0, 0);
  await row.click();
  await expect(details).toHaveAttribute('data-placement', 'above');
  await expect(details).toContainText(score);
  await expect(endpoint).toBeInViewport();
  await expect(endpoint).toHaveAttribute('aria-pressed', 'true');
  await details.getByRole('button', { name: 'Clear selected configuration' }).click();
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
});

test('phone labels follow their points in Frontier mode and clear during inspection', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const route of ['/', '/?chart=time-intelligence']) {
    await page.goto(route);
    const svg = page.locator('.chart-svg-scatter');
    const labels = svg.locator('[data-label-point]');
    await expect(labels).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const { svgRight, svgLeft, boxes } = await svg.evaluate((el) => {
      const sr = el.getBoundingClientRect();
      const rects = [...el.querySelectorAll('[data-label-point]')].map((node) => {
        const r = node.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      return { svgLeft: sr.left, svgRight: sr.right, boxes: rects };
    });
    for (const [index, box] of boxes.entries()) {
      expect(box.x).toBeGreaterThanOrEqual(svgLeft);
      expect(svgRight - (box.x + box.width)).toBeGreaterThanOrEqual(12);
      for (const other of boxes.slice(index + 1)) {
        const separated =
          box.x + box.width <= other.x ||
          other.x + other.width <= box.x ||
          box.y + box.height <= other.y ||
          other.y + other.height <= box.y;
        expect(separated).toBe(true);
      }
    }
  }

  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/?frontier=true');
  const labels = page.locator('.chart-svg-scatter [data-label-point]');
  await expect(labels).toHaveCount(3);
  for (const label of await labels.all()) {
    const id = await label.getAttribute('data-label-point');
    const point = page.locator(`[data-point="${id}"]`);
    await expect(label).toHaveCSS('opacity', await point.evaluate((el) => getComputedStyle(el).opacity));
    await expect(label).toHaveCSS('pointer-events', 'none');
  }
  await page.locator('.chart-svg-scatter [data-point]').first().focus();
  await expect(labels).toHaveCount(0);
  await page.locator('.chart-svg-scatter [data-point]').first().blur();
  await expect(labels).toHaveCount(3);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(labels).toHaveCount(0);
});

test('phone scatter supports touch scrubbing, vertical scroll, overlap cycling, reasoning stepping, and zero layout shift', async ({ page }) => {
  await page.addInitScript(() => {
    const win = window as unknown as { __vibrations: number[] };
    win.__vibrations = [];
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (pattern: number | number[]) => {
        win.__vibrations.push(Array.isArray(pattern) ? pattern[0] ?? 0 : pattern);
        return true;
      },
    });
  });

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  const svg = page.locator('#cost-intelligence svg[role=group]');
  await expect(svg).toBeVisible();
  const dock = page.locator('#cost-intelligence .touch-dock');
  const stage = page.locator('#cost-intelligence .chart-stage');
  const table = page.locator('#cost-intelligence .score-table');
  await expect(dock).toBeVisible();

  const layoutSnapshot = async () => ({
    dockHeight: Math.round((await dock.boundingBox())!.height),
    stageTop: Math.round((await stage.boundingBox())!.y),
    tableTop: Math.round((await table.boundingBox())!.y),
    overflow: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
  });
  const idleLayout = await layoutSnapshot();
  expect(idleLayout.overflow).toBe(false);

  // Gather visible plot point screen coordinates.
  const pts = await svg.locator('[data-point]').evaluateAll((nodes) =>
    nodes.map((node) => {
      const circle = node.querySelector('circle:last-child')!;
      const rect = circle.getBoundingClientRect();
      return {
        id: node.getAttribute('data-point')!,
        family: node.closest('[data-series-family]')!.getAttribute('data-series-family')!,
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2,
      };
    }),
  );
  expect(pts.length).toBeGreaterThan(5);

  const sortedByX = pts.toSorted((a, b) => a.x - b.x);
  const leftmost = sortedByX[0]!;
  const rightmost = sortedByX.at(-1)!;

  // 1. Vertical swipe on the chart must NOT engage scrubbing or call preventDefault, preserving page scroll.
  const verticalPrevented = await svg.evaluate((el, start) => {
    const mkTouch = (x: number, y: number) =>
      new Touch({ identifier: 1, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
    const startEv = new TouchEvent('touchstart', {
      bubbles: true,
      cancelable: true,
      touches: [mkTouch(start.x, start.y)],
      changedTouches: [mkTouch(start.x, start.y)],
    });
    el.dispatchEvent(startEv);
    const moveEv = new TouchEvent('touchmove', {
      bubbles: true,
      cancelable: true,
      touches: [mkTouch(start.x + 2, start.y - 40)],
      changedTouches: [mkTouch(start.x + 2, start.y - 40)],
    });
    el.dispatchEvent(moveEv);
    const endEv = new TouchEvent('touchend', {
      bubbles: true,
      cancelable: true,
      touches: [],
      changedTouches: [mkTouch(start.x + 2, start.y - 40)],
    });
    el.dispatchEvent(endEv);
    return moveEv.defaultPrevented;
  }, { x: (leftmost.x + rightmost.x) / 2, y: (leftmost.y + rightmost.y) / 2 });
  expect(verticalPrevented).toBe(false);
  await expect(dock).not.toHaveAttribute('data-active', 'true');

  // 2. Horizontal drag across the chart engages 2D scrubbing, updates readout live, vibrates, and pins on release.
  await svg.evaluate(async (el, [from, to]) => {
    const mkTouch = (x: number, y: number) =>
      new Touch({ identifier: 2, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
    el.dispatchEvent(new TouchEvent('touchstart', {
      bubbles: true,
      cancelable: true,
      touches: [mkTouch(from.x, from.y)],
      changedTouches: [mkTouch(from.x, from.y)],
    }));
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      const ev = new TouchEvent('touchmove', {
        bubbles: true,
        cancelable: true,
        touches: [mkTouch(x, y)],
        changedTouches: [mkTouch(x, y)],
      });
      el.dispatchEvent(ev);
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 40)));
    }
    el.dispatchEvent(new TouchEvent('touchend', {
      bubbles: true,
      cancelable: true,
      touches: [],
      changedTouches: [mkTouch(to.x, to.y)],
    }));
  }, [leftmost, rightmost] as const);

  const details = page.getByRole('complementary', { name: 'Selected configuration' });
  await expect(details).toBeVisible();
  await expect(svg.locator(`[data-point="${rightmost.id}"]`)).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => (window as unknown as { __vibrations: number[] }).__vibrations.length)).toBeGreaterThan(0);

  // Layout must not shift by even 1px between idle and pinned states.
  const pinnedLayout = await layoutSnapshot();
  expect(pinnedLayout).toEqual(idleLayout);

  // 3. Step between reasoning levels via the segmented stepper without tapping individual dots.
  const multiFamily = [...Map.groupBy(pts, (p) => p.family).entries()].find(([, list]) => list.length > 2);
  expect(multiFamily).toBeTruthy();
  const targetPt = multiFamily![1][0]!;
  await svg.evaluate((el, pt) => {
    const mkTouch = (x: number, y: number) =>
      new Touch({ identifier: 3, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
    el.dispatchEvent(new TouchEvent('touchstart', {
      bubbles: true, cancelable: true, touches: [mkTouch(pt.x, pt.y)], changedTouches: [mkTouch(pt.x, pt.y)],
    }));
    el.dispatchEvent(new TouchEvent('touchend', {
      bubbles: true, cancelable: true, touches: [], changedTouches: [mkTouch(pt.x, pt.y)],
    }));
  }, targetPt);

  const effortButtons = details.locator('.touch-effort-btn');
  expect(await effortButtons.count()).toBeGreaterThan(2);
  const effortHeights = await effortButtons.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height));
  for (const height of effortHeights) {
    expect(height).toBeGreaterThanOrEqual(44);
  }
  const pressedBefore = await details.locator('.touch-effort-btn[aria-pressed="true"]').innerText();
  const nextBtn = details.locator('.touch-effort-btn[aria-pressed="false"]').last();
  const nextLabel = await nextBtn.innerText();
  await nextBtn.click();
  await expect(details.locator('.touch-effort-btn[aria-pressed="true"]')).toHaveText(nextLabel);
  expect(nextLabel).not.toBe(pressedBefore);
  expect(await layoutSnapshot()).toEqual(idleLayout);

  // Touch-sliding across the reasoning track steps levels smoothly too.
  const track = details.locator('.touch-effort-track');
  const firstLabel = await effortButtons.first().innerText();
  await track.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const mkTouch = (x: number, y: number) =>
      new Touch({ identifier: 10, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
    const midY = rect.y + rect.height / 2;
    el.dispatchEvent(new TouchEvent('touchstart', {
      bubbles: true, cancelable: true,
      touches: [mkTouch(rect.right - 6, midY)], changedTouches: [mkTouch(rect.right - 6, midY)],
    }));
    el.dispatchEvent(new TouchEvent('touchmove', {
      bubbles: true, cancelable: true,
      touches: [mkTouch(rect.left + 6, midY)], changedTouches: [mkTouch(rect.left + 6, midY)],
    }));
    el.dispatchEvent(new TouchEvent('touchend', {
      bubbles: true, cancelable: true,
      touches: [], changedTouches: [mkTouch(rect.left + 6, midY)],
    }));
  });
  await expect(details.locator('.touch-effort-btn[aria-pressed="true"]')).toHaveText(firstLabel);
  expect(await layoutSnapshot()).toEqual(idleLayout);

  // 4. Overlapping/clustered models can be cycled cleanly via the inline cluster button or repeat tap.
  let pair: [typeof pts[number], typeof pts[number]] | null = null;
  for (let i = 0; i < pts.length && !pair; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      if (pts[i]!.family === pts[j]!.family) continue;
      if (Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y) <= 13) {
        pair = [pts[i]!, pts[j]!];
        break;
      }
    }
  }
  expect(pair).not.toBeNull();
  await svg.evaluate((el, pt) => {
    const mkTouch = (x: number, y: number) =>
      new Touch({ identifier: 4, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
    el.dispatchEvent(new TouchEvent('touchstart', {
      bubbles: true, cancelable: true, touches: [mkTouch(pt.x, pt.y)], changedTouches: [mkTouch(pt.x, pt.y)],
    }));
    el.dispatchEvent(new TouchEvent('touchend', {
      bubbles: true, cancelable: true, touches: [], changedTouches: [mkTouch(pt.x, pt.y)],
    }));
  }, pair![0]);

  const clusterBtn = details.locator('.touch-cluster-btn');
  await expect(clusterBtn).toBeVisible();
  const dockTargets = await details.evaluate((el) => {
    const boxes = (selector: string) =>
      [...el.querySelectorAll(selector)].map((node) => {
        const r = node.getBoundingClientRect();
        return { width: r.width, height: r.height, top: r.top, bottom: r.bottom };
      });
    return {
      icons: boxes('.touch-dock-actions .touch-dock-icon-btn'),
      compare: boxes('.touch-dock-bottom .touch-dock-icon-btn'),
      efforts: boxes('.touch-effort-btn'),
      cluster: boxes('.touch-cluster-btn'),
    };
  });
  expect(dockTargets.icons).toHaveLength(2);
  expect(dockTargets.compare).toHaveLength(1);
  expect(dockTargets.cluster).toHaveLength(1);
  for (const box of [...dockTargets.icons, ...dockTargets.compare, ...dockTargets.cluster]) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const topBtnBottom = Math.max(...dockTargets.icons.map((b) => b.bottom));
  const bottomBtnTop = Math.min(...[...dockTargets.efforts, ...dockTargets.compare, ...dockTargets.cluster].map((b) => b.top));
  expect(topBtnBottom).toBeLessThanOrEqual(bottomBtnTop + 0.5);

  const firstModelName = await details.locator('.touch-dock-model strong').innerText();
  await clusterBtn.click();
  const secondModelName = await details.locator('.touch-dock-model strong').innerText();
  expect(secondModelName).not.toBe(firstModelName);
  expect(await layoutSnapshot()).toEqual(idleLayout);

  // 5. Full configuration details open in a non-shifting bottom sheet and close cleanly.
  await details.getByRole('button', { name: 'Configuration details' }).click();
  const dialog = page.getByRole('dialog', { name: 'Configuration details' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link', { name: /Artificial Analysis/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Clearing returns to idle with zero layout shift.
  await details.getByRole('button', { name: 'Clear selected configuration' }).click();
  await expect(details).toHaveCount(0);
  expect(await layoutSnapshot()).toEqual(idleLayout);

  // 6. Press-and-hold (>180ms) engages 2D scrubbing even when moving purely vertically.
  const holdPrevented = await svg.evaluate(async (el, pt) => {
    const mkTouch = (x: number, y: number) =>
      new Touch({ identifier: 11, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
    el.dispatchEvent(new TouchEvent('touchstart', {
      bubbles: true, cancelable: true, touches: [mkTouch(pt.x, pt.y)], changedTouches: [mkTouch(pt.x, pt.y)],
    }));
    await new Promise((r) => setTimeout(r, 220));
    const moveEv = new TouchEvent('touchmove', {
      bubbles: true, cancelable: true, touches: [mkTouch(pt.x, pt.y - 35)], changedTouches: [mkTouch(pt.x, pt.y - 35)],
    });
    el.dispatchEvent(moveEv);
    el.dispatchEvent(new TouchEvent('touchend', {
      bubbles: true, cancelable: true, touches: [], changedTouches: [mkTouch(pt.x, pt.y - 35)],
    }));
    return moveEv.defaultPrevented;
  }, rightmost);
  expect(holdPrevented).toBe(true);
  await expect(details).toBeVisible();
  expect(await layoutSnapshot()).toEqual(idleLayout);

  // Verify zero horizontal overflow at 375px and 390px as well.
  for (const width of [375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('chart pins dismiss on background clicks, Escape, and filtering', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const section = page.locator('#cost-intelligence');
  await expect(section.locator('svg[role=group]')).toBeVisible();
  const details = section.getByRole('complementary', { name: 'Selected configuration' });

  // 1. Scatter: hover -> pin -> move to empty background -> click background dismisses card cleanly.
  const firstPoint = section.locator('[data-point] circle:last-child').first();
  const ptBox = (await firstPoint.boundingBox())!;
  await page.mouse.move(ptBox.x + ptBox.width / 2, ptBox.y + ptBox.height / 2);
  await expect(details).toBeVisible();
  await page.mouse.click(ptBox.x + ptBox.width / 2, ptBox.y + ptBox.height / 2);
  await expect(details.getByRole('button', { name: 'Clear selected configuration' })).toBeVisible();
  const bg = section.locator('rect.chart-background');
  const bgBox = (await bg.boundingBox())!;
  await page.mouse.move(bgBox.x + 12, bgBox.y + 12);
  await page.mouse.click(bgBox.x + 12, bgBox.y + 12);
  await expect(details).not.toBeVisible();

  // 2. Scatter: pin -> Escape -> re-hover same point re-opens preview.
  await page.mouse.move(ptBox.x + ptBox.width / 2, ptBox.y + ptBox.height / 2);
  await expect(details).toBeVisible();
  await page.mouse.click(ptBox.x + ptBox.width / 2, ptBox.y + ptBox.height / 2);
  await page.keyboard.press('Escape');
  await expect(details).not.toBeVisible();
  await page.mouse.move(ptBox.x + ptBox.width / 2 + 1, ptBox.y + ptBox.height / 2);
  await expect(details).toBeVisible();

  // 3. Bars: hover -> pin -> move to empty background -> click background dismisses card cleanly.
  await page.goto('/?chart=intelligence');
  const barSection = page.locator('#intelligence');
  const bar = barSection.locator('rect[data-bar-segment]').first();
  await expect(bar).toBeVisible();
  const barBox = (await bar.boundingBox())!;
  const barDetails = barSection.getByRole('complementary', { name: 'Selected configuration' });
  await page.mouse.move(barBox.x + barBox.width / 2, barBox.y + Math.min(barBox.height / 2, 10));
  await expect(barDetails).toBeVisible();
  await page.mouse.click(barBox.x + barBox.width / 2, barBox.y + Math.min(barBox.height / 2, 10));
  await expect(barDetails.getByRole('button', { name: 'Clear selected configuration' })).toBeVisible();
  const barBgBox = (await barSection.locator('rect.chart-background').boundingBox())!;
  await page.mouse.move(barBgBox.x + 12, barBgBox.y + 12);
  await page.mouse.click(barBgBox.x + 12, barBgBox.y + 12);
  await expect(barDetails).not.toBeVisible();
});

test('phone ranking resets expansion on view change and keeps axis menu above ticks', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?chart=intelligence');
  const firstRow = page.locator('#intelligence .ranking-row').first();
  await expect(firstRow).toBeVisible();
  await firstRow.click();
  await expect(firstRow).toHaveAttribute('aria-expanded', 'true');

  // Vertical axis menu must sit above the ranking axis ticks and remain clickable.
  await page.locator('summary[aria-label^="Vertical axis"]').click();
  const costOption = page.getByRole('group', { name: 'Vertical axis' }).getByRole('button', { name: 'Cost per task', exact: true });
  await expect(costOption).toBeVisible();
  await costOption.click();
  await expect(page).toHaveURL(/chart=cost-task/);
  await expect(page.locator('#cost-task .ranking-row[aria-expanded="true"]')).toHaveCount(0);
});

test('compare keeps each effort with its model when swapping, sharing, and comparing efforts of one model', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await page.getByRole('button', { name: /^Right model/ }).click();
  await page.getByRole('combobox', { name: 'Search models or labs' }).fill('gemini4neon');
  await page.keyboard.press('Enter');
  await page.getByLabel('Left reasoning effort').selectOption({ value: 'medium' });
  await page.getByRole('button', { name: /Cost per task/ }).click();
  const chart = page.getByRole('group', { name: 'Cost per task by reasoning effort' });
  await expect(chart.getByText('Log scale')).toBeVisible();
  await chart.getByRole('button', { name: /Gemini 4 Neon, Low/ }).click();
  const summary = page.locator('.compare-summary');
  const beforeSwap = await summary.textContent();
  await page.getByRole('button', { name: 'Swap models' }).click();
  await expect(summary).toHaveText(beforeSwap!);
  await expect(page).toHaveURL(/left=gemini-4-neon-low&right=gpt-6-3-astra-medium/);

  await page.setViewportSize({ width: 360, height: 740 });
  await page.reload();
  await expect(page.getByLabel('Left reasoning effort')).toHaveValue('low');
  await expect(page.getByLabel('Right reasoning effort')).toHaveValue('medium');
  await page.getByRole('button', { name: /Cost per task/ }).click();
  await expect(chart.getByRole('button', { name: /Gemini 4 Neon, Low/ })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto('/?page=compare&left=kimi-k3-1-pro&right=gpt-6-luna');
  await expect(page).toHaveURL(/left=kimi-k3-1-pro-max&right=gpt-6-luna-max/);
  await expect(page.getByLabel('Left reasoning effort')).toHaveCount(0);
  await expect(page.getByLabel('Right reasoning effort')).toHaveValue('max');

  await page.goto('/?page=compare&left=gpt-6-3-astra-medium&right=gpt-6-3-astra-max');
  await expect(page.getByLabel('Left reasoning effort')).toHaveValue('medium');
  await expect(page.getByLabel('Right reasoning effort')).toHaveValue('max');
  await expect(page.getByLabel('Left reasoning effort').locator('option[value="max"]')).toHaveAttribute('disabled', '');
  await page.getByRole('button', { name: /Time per task/ }).click();
  const timeChart = page.getByRole('group', { name: 'Time per task by reasoning effort' });
  await expect(timeChart.locator('svg path')).toHaveCount(1);

  await page.goto('/?page=compare&left=grok-4-7-low&right=grok-4-7-high');
  await page.getByRole('button', { name: /Time per task/ }).click();
  await expect(timeChart.locator('svg path')).toHaveCount(1);
  await expect(timeChart.getByText('Medium')).toHaveCount(0);
});

test('selecting a model in Benchmarks shows a deterministic insight across mobile and desktop views', async ({ page }) => {
  // Desktop scatter: pinning a model shows a non-empty insight inside the details card.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  const details = page.getByRole('complementary', { name: 'Selected configuration' });
  await page.locator('[data-label-family]').nth(1).click();
  await expect(details).toBeVisible();
  const desktopInsight = details.locator('[data-insight]');
  await expect(desktopInsight).toBeVisible();
  const apiText = (await desktopInsight.textContent())?.trim() ?? '';
  expect(apiText.length).toBeGreaterThan(10);
  expect(apiText).not.toMatch(/NaN|Infinity|undefined/);

  // Switching to subscription pricing updates the insight to reflect estimated pricing.
  await page.goto('/?pricing=subscription');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.locator('[data-label-family]').first().click();
  await expect(desktopInsight).toBeVisible();
  await expect(desktopInsight).toContainText(/estimated cost|est\. per task/i);

  // Mobile scatter across 360px, 375px, and 390px: pinned model sits in the top dock and its details sheet shows the legible insight with no overflow.
  for (const width of [360, 375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
    await page.locator('[data-label-family]').nth(2).click();
    await expect(details).toHaveAttribute('data-placement', 'above');
    await expect(details.locator('.touch-dock-peer')).toContainText(/^vs /);
    await expect(details.locator('.touch-dock-delta').first()).toContainText(/pts$/);
    await expect(details.locator('.touch-dock-delta').last()).toContainText(/cost|Same cost|vs \$0/);
    const scoreDeltaBox = (await details.locator('.touch-dock-delta').first().boundingBox())!;
    const resourceDeltaBox = (await details.locator('.touch-dock-delta').last().boundingBox())!;
    expect(resourceDeltaBox.x - (scoreDeltaBox.x + scoreDeltaBox.width)).toBeGreaterThanOrEqual(8);
    await details.getByRole('button', { name: 'Configuration details' }).click();
    const sheet = page.getByRole('dialog', { name: 'Configuration details' });
    const insight = sheet.locator('[data-insight]');
    await expect(insight).toBeVisible();
    const box = (await insight.boundingBox())!;
    expect(box.width).toBeGreaterThan(200);
    expect(box.height).toBeLessThan(90);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }

  // Mobile ranking view: expanding a model and selecting a configuration shows its insight cleanly.
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('/?chart=intelligence');
  const firstRow = page.locator('#intelligence .ranking-row').first();
  await expect(firstRow).toBeVisible();
  await firstRow.click();
  await page.locator('#intelligence .ranking-configurations button').first().click();
  const rankingInsight = page.locator('#intelligence .ranking-inspector [data-insight]');
  await expect(rankingInsight).toBeVisible();
  expect((await rankingInsight.textContent())?.trim().length).toBeGreaterThan(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('model picker shows inline metric previews, quick Selected/provider filters, and crisp provider marks across viewports', async ({ page }) => {
  for (const size of [{ width: 360, height: 800 }, { width: 375, height: 667 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
    await page.getByRole('button', { name: /^Search models/ }).click();
    const picker = page.getByRole('dialog', { name: 'Model filters' });
    await expect(picker).toBeVisible();

    // Curated rows include tabular score and cost previews.
    const firstPreview = picker.locator('[data-section="Frontier"] [data-picker-preview]').first();
    await expect(firstPreview).toBeVisible();
    await expect(firstPreview).toContainText(/\d+\.\d/);
    await expect(firstPreview).toContainText(/\$/);

    // Search shows a recent measured DeepSeek model first with inline metrics and a valid logo image.
    const search = picker.getByRole('searchbox', { name: 'Search models' });
    await search.fill('deepseek');
    const firstResult = picker.locator('[data-section="Results"] > button[aria-pressed]').first();
    await expect(firstResult).toContainText(/DeepSeek/);
    await expect(firstResult.locator('[data-picker-preview]')).toContainText(/\d+\.\d/);
    await expect(firstResult.locator('[data-picker-preview]')).toContainText(/\$/);
    const logoOk = await firstResult.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0 && Number(getComputedStyle(img).opacity) >= 0.7);
    expect(logoOk).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Clear search and verify Selected + provider quick filters compose cleanly.
    await picker.getByRole('button', { name: 'Clear search' }).click();
    const filters = picker.getByRole('group', { name: 'Quick filters' });
    const selectedToggle = filters.getByRole('button', { name: /^Selected/ });
    await selectedToggle.click();
    await expect(selectedToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(picker.locator('[data-section="Selected"] > button[aria-pressed="true"]')).toHaveCount(defaultSelected.length);

    const anthropicToggle = filters.getByRole('button', { name: 'Anthropic', exact: true });
    await anthropicToggle.click();
    await expect(anthropicToggle).toHaveAttribute('aria-pressed', 'true');
    const selectedAnthropic = picker.locator('[data-section="Selected · Anthropic"] > button[aria-pressed="true"]');
    expect(await selectedAnthropic.count()).toBeGreaterThan(0);
    await selectedToggle.click();
    const allAnthropic = picker.locator('[data-section="Anthropic"] > button[aria-pressed]');
    expect(await allAnthropic.count()).toBeGreaterThan(await selectedAnthropic.count());
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await picker.getByRole('button', { name: 'Done', exact: true }).click();
  }

  // Switching to Time per task updates picker previews to compact durations in dark mode on desktop as well.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?chart=time-intelligence');
  await expect(page.locator('#time-intelligence svg[role=group]')).toBeVisible();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('/');
  const picker = page.getByRole('dialog', { name: 'Model filters' });
  await expect(picker.locator('[data-section="Frontier"] [data-picker-preview]').first()).toContainText(/\d+(?:\.\d)?[smh]/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('selected models in Benchmarks open directly in Compare from the dock, details sheet, and desktop card', async ({ page }) => {
  // 1. Mobile dock one-tap Compare link pre-loads the pinned model and effort.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.locator('[data-label-family="gemini-4-neon"]').click();
  const dock = page.getByRole('complementary', { name: 'Selected configuration' });
  const dockCompare = dock.getByRole('link', { name: 'Compare Gemini 4 Neon' });
  await expect(dockCompare).toBeVisible();
  await dockCompare.click();
  await expect(page.locator('#compare')).toBeVisible();
  await expect(page).toHaveURL(/page=compare&left=gemini-4-neon-/);
  await expect(page.getByRole('button', { name: /^Left model: Gemini 4 Neon/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // 2. Mobile Configuration details sheet Compare link.
  await page.goBack();
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.locator('[data-label-family="claude-opus-5-6"]').click();
  await dock.getByRole('button', { name: 'Configuration details' }).click();
  const sheet = page.getByRole('dialog', { name: 'Configuration details' });
  await sheet.getByRole('link', { name: 'Compare Claude Opus 5.6' }).click();
  await expect(page.locator('#compare')).toBeVisible();
  await expect(page).toHaveURL(/page=compare&left=claude-opus-5-6-/);
  await expect(page.getByRole('button', { name: /^Left model: Claude Opus 5\.6/ })).toBeVisible();

  // 3. Desktop card Compare link.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await page.locator('[data-label-family="gpt-6-2-sol"]').click();
  const details = page.getByRole('complementary', { name: 'Selected configuration' });
  await details.getByRole('link', { name: 'Compare GPT-6.2 Sol' }).click();
  await expect(page.locator('#compare')).toBeVisible();
  await expect(page).toHaveURL(/page=compare&left=gpt-6-2-sol-/);
  await expect(page.getByRole('button', { name: /^Left model: GPT-6\.2 Sol/ })).toBeVisible();
});

test('top navigation shows Atlas identity, clearer primary hierarchy, comfortable touch targets, and zero overflow across viewports', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await page.addInitScript((t) => localStorage.setItem('benchmark-theme', t), theme);
    for (const size of [
      { width: 360, height: 800 },
      { width: 375, height: 667 },
      { width: 390, height: 844 },
      { width: 1440, height: 1000 },
    ]) {
      await page.setViewportSize(size);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();

      const header = await page.evaluate(() => {
        const hd = document.querySelector<HTMLElement>('.site-hd')!;
        const brand = document.querySelector<HTMLElement>('.brand')!;
        const brandMark = brand.querySelector('svg')!.getBoundingClientRect();
        const themeBtn = document.querySelector<HTMLElement>('.theme-btn')!.getBoundingClientRect();
        const links = [...document.querySelectorAll<HTMLElement>('.nav-link')].map((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            label: el.textContent?.trim() ?? '',
            secondary: el.classList.contains('nav-link-secondary'),
            width: rect.width,
            height: rect.height,
            lines: el.getClientRects().length,
            fontSize: parseFloat(style.fontSize),
            fontWeight: parseFloat(style.fontWeight),
          };
        });
        return {
          docOverflow: document.documentElement.scrollWidth > window.innerWidth,
          headerOverflow: hd.scrollWidth > hd.clientWidth,
          brandVisible: getComputedStyle(brand).display !== 'none' && brandMark.width >= 16,
          themeWidth: themeBtn.width,
          themeHeight: themeBtn.height,
          links,
        };
      });

      expect(header.docOverflow).toBe(false);
      expect(header.headerOverflow).toBe(false);
      expect(header.brandVisible).toBe(true);
      expect(header.links.map((l) => l.label)).toEqual(['Benchmarks', 'Efficiency', 'Compare', 'Changelog']);

      const primary = header.links.filter((l) => !l.secondary);
      const changelog = header.links.find((l) => l.secondary)!;
      expect(primary).toHaveLength(3);
      for (const link of header.links) {
        expect(link.lines).toBe(1);
        expect(link.height).toBeGreaterThanOrEqual(size.width <= 600 ? 44 : 60);
      }
      for (const link of primary) {
        expect(link.fontSize).toBeGreaterThan(changelog.fontSize);
        expect(link.fontWeight).toBeGreaterThan(changelog.fontWeight);
      }
      expect(header.themeHeight).toBeGreaterThanOrEqual(size.width <= 600 ? 44 : 40);
      expect(header.themeWidth).toBeGreaterThanOrEqual(40);
    }
  }

  // Active Changelog at 360px (heavier active weight) still fits on one line with zero overflow.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/?page=changelog');
  await expect(page.getByRole('heading', { name: 'Model changes', exact: true })).toBeVisible();
  expect(await page.evaluate(() => {
    const hd = document.querySelector<HTMLElement>('.site-hd')!;
    const wrapped = [...document.querySelectorAll<HTMLElement>('.nav-link')].some((el) => el.getClientRects().length > 1);
    return !wrapped && hd.scrollWidth <= hd.clientWidth && document.documentElement.scrollWidth <= window.innerWidth;
  })).toBe(true);
});

test('local preferences persist across reloads and navigation while shared URLs override and stale state degrades gracefully', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();

  // 1. Customize selected models (including a non-default model), reasoning filters, and chart view.
  await page.keyboard.press('/');
  const picker = page.getByRole('dialog', { name: 'Model filters' });
  await picker.getByRole('searchbox', { name: 'Search models' }).fill('gemini 4 carbon');
  await picker.getByRole('button', { name: /Gemini 4 Carbon/ }).click();
  await picker.getByRole('button', { name: 'Clear search' }).click();
  await picker.getByRole('button', { name: 'max', exact: true }).click();
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('.models-btn-n')).toHaveText(`${defaultSelected.length + 1}`);

  await page.locator('summary[aria-label^="Horizontal axis"]').click();
  await page.getByRole('group', { name: 'Horizontal axis' }).getByRole('button', { name: 'Tokens per task', exact: true }).click();
  await expect(page.locator('#tokens-task svg[role=group]')).toBeVisible();

  // Navigate away and back to clean `/` — saved models, reasoning filters, and chart restore.
  await page.getByRole('link', { name: 'Efficiency', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('cheapest model');
  await page.getByRole('link', { name: 'Benchmarks', exact: true }).click();
  await expect(page.locator('#tokens-task svg[role=group]')).toBeVisible();
  await expect(page.locator('.models-btn-n')).toHaveText(`${defaultSelected.length + 1}`);

  // Fresh navigation to `/` also restores saved preferences.
  await page.goto('/');
  await expect(page.locator('#tokens-task svg[role=group]')).toBeVisible();
  await expect(page.locator('.models-btn-n')).toHaveText(`${defaultSelected.length + 1}`);
  await page.keyboard.press('/');
  await expect(picker.getByRole('button', { name: 'max', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await picker.getByRole('button', { name: 'Done', exact: true }).click();

  // 2. Shared URL with explicit query parameters overrides saved preferences without clobbering them.
  await page.goto('/?selected=gpt-6-luna&chart=intelligence');
  await expect(page.locator('#intelligence svg[role=group]')).toBeVisible();
  await expect(page.locator('.models-btn-n')).toHaveText('1');

  await page.goto('/');
  await expect(page.locator('#tokens-task svg[role=group]')).toBeVisible();
  await expect(page.locator('.models-btn-n')).toHaveText(`${defaultSelected.length + 1}`);

  // 3. Compare persists the last chosen model pair across navigation/reload, while shared URLs override.
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await page.getByRole('button', { name: /^Right model/ }).click();
  await page.getByRole('combobox', { name: 'Search models or labs' }).fill('gemini4neon');
  await page.keyboard.press('Enter');
  await page.getByLabel('Left reasoning effort').selectOption({ value: 'medium' });
  await expect(page).toHaveURL(/left=gpt-6-3-astra-medium&right=gemini-4-neon-/);

  await page.goto('/?page=compare');
  await expect(page.getByLabel('Left reasoning effort')).toHaveValue('medium');
  await expect(page.getByRole('button', { name: /^Right model/ })).toContainText(/Gemini 4 Neon/);

  await page.goto('/?page=compare&left=kimi-k3-1-pro-max&right=gpt-6-luna-max');
  await expect(page.getByRole('button', { name: /^Left model/ })).toContainText(/Kimi K3.1 Pro/);
  await expect(page.getByRole('button', { name: /^Right model/ })).toContainText(/Luna/);

  // 4. Stale or invalid saved IDs degrade gracefully with zero errors.
  await page.evaluate(() => {
    localStorage.setItem('atlas-preferences', JSON.stringify({
      version: 1,
      selected: ['retired-model-2024', 'another-removed-model'],
      excluded: ['obsolete-effort'],
      chart: 'removed-chart-view',
      compare: { left: 'retired-left-high', right: 'retired-right-high' },
    }));
  });
  await page.goto('/');
  await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
  await expect(page.locator('.models-btn-n')).toHaveText(`${defaultSelected.length}`);

  await page.goto('/?page=compare');
  await expect(page.locator('#compare')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Left model/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Right model/ })).toBeVisible();
});

test('deselecting a scatter table row clears chart dimming and restores frontier labels while preserving keyboard navigation', async ({ page, browser }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  const svg = page.locator('#cost-intelligence svg[role=group]');
  await expect(svg).toBeVisible();
  const labels = svg.locator('[data-label-point]');
  const dimmed = svg.locator('.scatter-dimmed');
  const details = page.getByRole('complementary', { name: 'Selected configuration' });
  const rows = page.locator('#cost-intelligence .score-row');
  const firstRow = rows.first();
  const secondRow = rows.nth(1);
  const firstFamily = (await firstRow.getAttribute('data-label-family'))!;
  const secondFamily = (await secondRow.getAttribute('data-label-family'))!;

  await expect(labels).toHaveCount(3);
  await expect(dimmed).toHaveCount(0);

  // Clicking a mobile table row twice (including a row lower in the table that triggers scrollIntoView)
  // selects then immediately un-dims and restores frontier labels without needing a tap elsewhere.
  const targetRow = rows.nth(3);
  await targetRow.click();
  await expect(details).toBeVisible();
  await expect(targetRow).toHaveAttribute('aria-pressed', 'true');
  await expect(dimmed).toHaveCount(1);
  await expect(labels).toHaveCount(0);

  await targetRow.click();
  await expect(details).toHaveCount(0);
  await expect(targetRow).toHaveAttribute('aria-pressed', 'false');
  await expect(targetRow).toHaveAttribute('data-active', 'false');
  await expect(targetRow).toHaveAttribute('data-endpoint', 'false');
  await expect(dimmed).toHaveCount(0);
  await expect(labels).toHaveCount(3);

  // Move pointer clear of the table before testing pure keyboard navigation.
  await page.mouse.move(0, 0);

  // Keyboard Tab highlights each row, Enter toggles selection off without leaving the plot dimmed, and Tab keeps working.
  await firstRow.focus();
  await page.keyboard.press('Tab');
  await expect(secondRow).toBeFocused();
  await expect(svg.locator(`[data-series-family="${secondFamily}"]`)).toHaveAttribute('data-series-active', 'true');
  await expect(dimmed).toHaveCount(1);
  await expect(labels).toHaveCount(0);

  await page.keyboard.press('Shift+Tab');
  await expect(firstRow).toBeFocused();
  await expect(svg.locator(`[data-series-family="${firstFamily}"]`)).toHaveAttribute('data-series-active', 'true');

  await page.keyboard.press('Enter');
  await expect(details).toBeVisible();
  await expect(details).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(firstRow).toBeFocused();
  await expect(dimmed).toHaveCount(0);
  await expect(labels).toHaveCount(3);

  // Tabbing after Escape still highlights the newly focused row.
  await page.keyboard.press('Tab');
  await expect(secondRow).toBeFocused();
  await expect(svg.locator(`[data-series-family="${secondFamily}"]`)).toHaveAttribute('data-series-active', 'true');
  await expect(dimmed).toHaveCount(1);

  // Pressing Enter on a pinned row while focused on it unpins and immediately restores idle state.
  await page.keyboard.press('Enter');
  await expect(details).toBeVisible();
  await expect(details).toBeFocused();
  await secondRow.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(secondRow).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(details).toHaveCount(0);
  await expect(secondRow).toBeFocused();
  await expect(secondRow).toHaveAttribute('aria-pressed', 'false');
  await expect(dimmed).toHaveCount(0);
  await expect(labels).toHaveCount(3);

  // Touch tap twice on a real touch context also leaves the chart un-dimmed with frontier labels restored.
  const touchContext = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  const touchErrors: string[] = [];
  try {
    const touchPage = await touchContext.newPage();
    touchPage.on('pageerror', (error) => touchErrors.push(error.message));
    touchPage.on('console', (message) => {
      if (message.type() === 'error') touchErrors.push(message.text());
    });
    await touchPage.route('**/_vercel/**', (route) => route.fulfill({ status: 204, body: '' }));
    await touchPage.route('**/vitals.vercel-insights.com/**', (route) => route.fulfill({ status: 204, body: '' }));
    await touchPage.goto(page.url());
    const touchSvg = touchPage.locator('#cost-intelligence svg[role=group]');
    await expect(touchSvg).toBeVisible();
    const touchRow = touchPage.locator('#cost-intelligence .score-row').nth(3);
    const touchDetails = touchPage.getByRole('complementary', { name: 'Selected configuration' });
    await touchRow.tap();
    await expect(touchDetails).toBeVisible();
    await expect(touchSvg.locator('[data-label-point]')).toHaveCount(0);
    await touchRow.tap();
    await expect(touchDetails).toHaveCount(0);
    await expect(touchRow).toHaveAttribute('aria-pressed', 'false');
    await expect(touchRow).toHaveAttribute('data-active', 'false');
    await expect(touchRow).toHaveAttribute('data-endpoint', 'false');
    await expect(touchSvg.locator('.scatter-dimmed')).toHaveCount(0);
    await expect(touchSvg.locator('[data-label-point]')).toHaveCount(3);
    expect(touchErrors).toEqual([]);
  } finally {
    await touchContext.close();
  }

  // Desktop hover -> pin -> move away & back -> click to unpin clears highlight immediately and keeps later hovers working.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(svg).toBeVisible();
  await firstRow.hover();
  await expect(svg.locator(`[data-series-family="${firstFamily}"]`)).toHaveAttribute('data-series-active', 'true');
  await firstRow.click();
  await expect(details).toBeVisible();
  await page.mouse.move(10, 10);
  await firstRow.hover();
  await firstRow.click();
  await expect(details).toHaveCount(0);
  await expect(dimmed).toHaveCount(0);
  await secondRow.hover();
  await expect(svg.locator(`[data-series-family="${secondFamily}"]`)).toHaveAttribute('data-series-active', 'true');
});
