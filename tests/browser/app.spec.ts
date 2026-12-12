import { expect, test, type Page } from '@playwright/test';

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
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    release();
    await expect(page.locator('#cost-intelligence svg[role=group]')).toBeVisible();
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

test('clicking the page a pending Back is loading still opens it', async ({ page }) => {
  let release = () => {};
  const chunk = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/assets/Efficiency-*.js', async (route) => { await chunk; await route.continue(); });
  try {
    await page.goto('/?page=vibes');
    await expect(page.getByRole('heading', { name: 'Vibes', level: 1 })).toBeVisible();
    // Stand in for a cold Efficiency entry left in history, e.g. by a reload.
    await page.evaluate(() => { history.pushState(null, '', '?page=efficiency'); history.pushState(null, '', '?page=vibes'); });
    await page.goBack();
    await page.getByRole('link', { name: 'Efficiency', exact: true }).click();
    release();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('cheapest model');
    await expect(page).toHaveURL(/page=efficiency/);
  } finally { release(); }
});

test('saved dark views and back/forward restore chart and filter state', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('benchmark-theme', 'dark'));
  await page.goto('/?selected=gpt-6-1-sol&chart=intelligence');
  const vertical = (label: string) => page.locator(`summary[aria-label="Vertical axis: ${label}"]`);
  await expect(vertical('Intelligence index')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  await expect(page.locator('#model-filters')).toContainText('1 selected');
  await page.evaluate(() => {
    history.pushState(null, '', '?selected=&chart=cost-task');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('#model-filters')).toContainText('0 selected');
  await expect(vertical('Cost per task')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#model-filters')).toContainText('1 selected');
  await expect(vertical('Intelligence index')).toBeVisible();
  await page.goForward();
  await expect(page.locator('#model-filters')).toContainText('0 selected');
  await expect(vertical('Cost per task')).toBeVisible();
});

test('switching a log chart to linear plots models that only fit a linear axis', async ({ page }) => {
  await page.goto('/?selected=command-a-plus');
  await expect(page.getByText('No models to display').first()).toBeVisible();
  await page.getByRole('button', { name: 'Linear', exact: true }).first().click();
  await expect(page.getByText('No models to display')).toHaveCount(0);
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
  await picker.getByRole('button', { name: /Gemini 4 Neon/ }).click();
  await expect(page.locator('button[aria-controls="model-filters"]:visible')).toContainText('8 shown');
  // The click that closes the picker must not also flip the control under it.
  const frontier = page.getByRole('button', { name: 'Show frontier', exact: true });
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
  await field.click();
  const picker = page.getByRole('dialog', { name: 'Model filters' });
  const search = picker.getByRole('searchbox', { name: 'Search models' });
  await expect(search).toBeFocused();
  await search.fill('gemini 4 carbon');
  // While typing, the results take the space the selection presets used.
  await expect(picker.getByRole('group', { name: 'Model selection' })).toHaveCount(0);
  await picker.getByRole('button', { name: /Gemini 4 Carbon/ }).click();
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(field).toContainText('10 shown');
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

test('dense combined bars scroll inside the plot and keep keyboard selection usable', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto('/?chart=intelligence&combined=true');
  await expect(page.locator('#intelligence svg[role=group]')).toBeVisible();
  expect(await page.locator('#intelligence svg[role=group]').locator('..').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.goto('/?chart=intelligence&combined=true&selected=gpt-6-1-terra,gpt-6-1-sol,gpt-6-luna,gpt-6-astra,claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5,claude-fable-5-1,claude-fable-5-2,gemini-4-carbon,gemini-4-hydrogen');
  const chart = page.locator('#intelligence svg[role=group]');
  await expect(chart).toBeVisible();
  const scrollArea = chart.locator('..');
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

for (const view of ['cost-task', 'time-task', 'tokens-ranking', 'tokens-total']) {
  test(`combined bars apply to ${view} and can be switched off`, async ({ page }) => {
    await page.goto(`/?chart=${view}&selected=gpt-6-1-terra&combined=true`);
    const section = page.locator(`#${view}`);
    const bars = section.locator('svg[role=group] g[role=button] > rect[data-bar-segment]');
    await expect(bars.first()).toBeVisible();
    expect(await bars.count()).toBeGreaterThan(1);
    const positions = () => bars.evaluateAll((rects) => rects.map((rect) => rect.getAttribute('x')));
    expect(new Set(await positions()).size).toBe(1);
    await section.locator('summary[aria-label="Chart settings"]').click();
    await section.getByRole('button', { name: 'Combine reasoning bars', exact: true }).click();
    await expect.poll(async () => new Set(await positions()).size).toBeGreaterThan(1);
  });
}

for (const combined of [false, true]) {
  test(`bar hover ignores empty space and value labels, combined=${combined}`, async ({ page }) => {
    await page.goto(`/?chart=intelligence&selected=gpt-6-1-terra&combined=${combined}`);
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

test('vibes page supports label clicks, pin precedence, 3D cost axis, and mobile layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Vibes' }).click();
  await expect(page).toHaveURL(/\?page=vibes/);
  await expect(page.getByRole('heading', { name: 'Vibes', exact: true })).toHaveCount(1);
  await expect(page.locator('.vibes-plot svg [data-vibe-family]')).toHaveCount(7);
  const capabilityDefinition = page.locator('p', { hasText: 'at its best, what can it do' });
  const coherencyDefinition = page.locator('p', { hasText: "does it understand what it's doing" });
  await expect(capabilityDefinition).toBeVisible();
  await expect(coherencyDefinition).toBeVisible();

  const toolbarBottom = await page.locator('.vibes-toolbar').evaluate((el) => el.getBoundingClientRect().bottom);
  const capTop = await page.locator('[data-axis-label="capability"]').evaluate((el) => el.getBoundingClientRect().top);
  expect(capTop).toBeGreaterThanOrEqual(toolbarBottom + 8);

  // Pin Coding, then hover Fable: pinned Coding card and its Close button must stay intact.
  const codingBtn = page.getByRole('button', { name: /Coding.*Opus 5\.5/ });
  await codingBtn.click();
  const details = page.getByRole('complementary', { name: 'Selected model details' });
  await expect(details).toBeVisible();
  await expect(details).toContainText('Opus 5.5');
  await expect(details.getByRole('button', { name: 'Clear selected configuration' })).toBeVisible();

  await page.locator('[data-vibe-family="claude-fable-5-2"]').hover();
  await expect(details).toContainText('Opus 5.5');
  await expect(details).toContainText('Default pick for day-to-day engineering');

  // Escape while focused on Best for clears the pin without stealing focus into the SVG chart.
  await codingBtn.focus();
  await page.keyboard.press('Escape');
  await expect(details).not.toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-use-case'))).toBe('coding');

  // Clicking a model's text label directly pins that model; X closes it cleanly without re-opening a preview.
  await page.locator('[data-vibe-family="gpt-6-2-astra"] text').first().click();
  await expect(details).toContainText('GPT-6.2 Astra');
  await details.getByRole('button', { name: 'Clear selected configuration' }).click();
  await expect(details).not.toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-vibe-family'))).toBe('gpt-6-2-astra');

  // Background click also clears a chart pin in 2D.
  await page.locator('[data-vibe-family="gpt-6-2-astra"] text').first().click();
  await expect(details).toContainText('GPT-6.2 Astra');
  await page.locator('.vibes-plot svg rect.chart-background').click({ position: { x: 80, y: 80 } });
  await expect(details).not.toBeVisible();

  // Assistive click (detail === 0) on a chart point pins and unpins cleanly.
  await page.locator('[data-vibe-family="claude-opus-5-5"]').dispatchEvent('click', { detail: 0, bubbles: true });
  await expect(details).toContainText('Opus 5.5');
  await page.locator('[data-vibe-family="claude-opus-5-5"]').dispatchEvent('click', { detail: 0, bubbles: true });
  await expect(details).not.toBeVisible();

  await page.getByRole('button', { name: '+ Benchmarks', exact: true }).click();
  await expect(page.locator('.vibes-plot svg[role="group"]')).toContainText('Intel ');

  // 3D Cost axis: all 3 axis labels stay in bounds, labels don't collide, rotate/reset preserves focus, and background click clears a pin.
  const costToggle = page.getByRole('button', { name: 'Cost axis', exact: true });
  const costDefinition = page.locator('p', { hasText: 'high-effort API cost per task, log scale' });
  await expect(costDefinition).toHaveCount(0);
  await costToggle.click();
  await expect(costToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vibes-plot svg[role="group"] [data-cost-axis="true"]')).toBeVisible();
  await expect(costDefinition).toBeVisible();

  const hasLabelCollision = () =>
    page.evaluate(() => {
      const boxes = [...document.querySelectorAll('[data-vibe-label], [data-vibe-sublabel]')].map((el) => ({
        fam: el.getAttribute('data-vibe-label') || el.getAttribute('data-vibe-sublabel'),
        r: el.getBoundingClientRect(),
      }));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!;
          const b = boxes[j]!;
          if (a.fam === b.fam) continue;
          if (a.r.left < b.r.right && a.r.right > b.r.left && a.r.top < b.r.bottom && a.r.bottom > b.r.top) return true;
        }
      }
      return false;
    });

  await page.setViewportSize({ width: 1280, height: 640 });
  await expect.poll(async () => {
    return page.evaluate(() => {
      const svg = document.querySelector('.vibes-plot svg[role="group"]')!.getBoundingClientRect();
      return ['capability', 'coherency', 'cost'].every((axis) => {
        const el = document.querySelector(`[data-axis-label="${axis}"]`);
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        return rect.left >= svg.left && rect.right <= svg.right && rect.top >= svg.top && rect.bottom <= svg.bottom;
      });
    });
  }).toBe(true);
  expect(await hasLabelCollision()).toBe(false);

  await page.getByRole('button', { name: /Cheap & cheerful.*GPT-6\.1 Terra/ }).click();
  await expect(details).toContainText('GPT-6.1 Terra');
  await page.locator('.vibes-plot svg[role="group"]').click({ position: { x: 20, y: 20 } });
  await expect(details).not.toBeVisible();

  await page.getByRole('button', { name: 'Rotate 3D view left' }).click();
  const resetBtn = page.getByRole('button', { name: 'Reset 3D view angle' });
  await expect(resetBtn).toBeVisible();
  await resetBtn.click();
  await expect(resetBtn).not.toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Rotate 3D view left');

  // Tablet width keeps the fixed-height canvas layout; hovering Best for previews over the plot without shifting layout.
  await page.setViewportSize({ width: 800, height: 1000 });
  const beforeTop = await codingBtn.evaluate((el) => el.getBoundingClientRect().top);
  await codingBtn.hover();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(details).toBeVisible();
  expect(await codingBtn.evaluate((el) => el.getBoundingClientRect().top)).toBe(beforeTop);

  // Compact tablet (620x600) keeps the fixed-height canvas layout with a usable plot.
  await page.setViewportSize({ width: 620, height: 600 });
  await expect.poll(() => page.locator('.vibes-plot').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(280);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Phones collapse the picks into one menu. Picking a use case pins it below the plot.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.move(1, 1);
  await expect(details).not.toBeVisible();
  await expect(codingBtn).toBeHidden();
  const pickMenu = page.locator('summary[aria-label^="Best for"]');
  await pickMenu.click();
  await page.getByRole('group', { name: 'Best for' }).getByRole('button', { name: /Coding/ }).click();
  await expect(details).toBeVisible();
  await expect(details).toHaveAttribute('data-placement', 'below');
  await expect(pickMenu).toHaveAttribute('aria-label', 'Best for: Coding, Opus 5.5');
  await page.keyboard.press('Escape');
  await expect(details).not.toBeVisible();
  await expect(pickMenu).toHaveAttribute('aria-label', 'Best for: Pick a use case');

  // Pinning on a phone keeps the axis definitions on screen, between the plot and the card.
  await page.setViewportSize({ width: 320, height: 740 });
  await pickMenu.click();
  await page.getByRole('group', { name: 'Best for' }).getByRole('button', { name: /Coding/ }).click();
  await expect(details).toBeVisible();
  await expect(capabilityDefinition).toBeInViewport({ ratio: 1 });
  await expect(coherencyDefinition).toBeInViewport({ ratio: 1 });
  await expect(costDefinition).toBeInViewport({ ratio: 1 });
  const definitionsBottom = await costDefinition.evaluate((el) => el.getBoundingClientRect().bottom);
  expect(await details.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(definitionsBottom);
  await page.keyboard.press('Escape');
  await expect(details).not.toBeVisible();
  await expect.poll(() =>
    page.locator('.vibes-plot svg[role="group"]').evaluate((svg) => Number(svg.getAttribute('viewBox')!.split(' ')[2])),
  ).toBeLessThan(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await hasLabelCollision()).toBe(false);
});

test('chart pin dismissal, escape re-hover, filtered-out pin, and vibes re-hover stay responsive', async ({ page }) => {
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

  // 3. Filtered-out pin: pin Fable 5.2, deselect it in picker, then hover another visible point.
  const fablePoint = section.locator('[data-point^="claude-fable-5-2"] circle:last-child').first();
  const fableBox = (await fablePoint.boundingBox())!;
  await page.mouse.click(fableBox.x + fableBox.width / 2, fableBox.y + fableBox.height / 2);
  await expect(details).toContainText('Fable 5.2');
  await page.locator('button[aria-controls="model-filters"]:visible').click();
  await page.getByRole('dialog', { name: 'Model filters' }).getByRole('button', { name: /Fable 5\.2/ }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const otherPoint = section.locator('[data-point] circle:last-child').first();
  const otherBox = (await otherPoint.boundingBox())!;
  await page.mouse.move(otherBox.x + otherBox.width / 2, otherBox.y + otherBox.height / 2);
  await expect(details).toBeVisible();

  // 4. Bars: hover -> pin -> move to empty background -> click background dismisses card cleanly.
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

  // 5. Vibes: hover -> pin -> Escape -> re-hover same dot re-opens preview.
  await page.goto('/?page=vibes');
  const dot = page.locator('[data-vibe-family="claude-opus-5-5"] [data-vibe-dot]');
  await expect(dot).toBeVisible();
  const dotBox = (await dot.boundingBox())!;
  const vibesDetails = page.getByRole('complementary', { name: 'Selected model details' });
  await page.mouse.move(dotBox.x + dotBox.width / 2, dotBox.y + dotBox.height / 2);
  await expect(vibesDetails).toBeVisible();
  await page.mouse.click(dotBox.x + dotBox.width / 2, dotBox.y + dotBox.height / 2);
  await page.keyboard.press('Escape');
  await expect(vibesDetails).not.toBeVisible();
  await page.mouse.move(dotBox.x + dotBox.width / 2 + 1, dotBox.y + dotBox.height / 2);
  await expect(vibesDetails).toBeVisible();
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
  await page.getByRole('button', { name: 'All changes', exact: true }).click();
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();
  failArchive = false;
  await retry.click();

  // Archive loads into bounded virtual feed.
  const feed = page.locator('#changelog-workspace [role="feed"]');
  await expect(feed).toBeVisible();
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

test('phone scatter picker can pin a specific level and inspect it without losing the selection', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/?chart=time-intelligence&selected=gpt-6-2-sol');
  const picker = page.getByRole('combobox', { name: 'Inspect configuration' });
  await picker.selectOption('gpt-6-2-sol-low');
  const legend = page.getByRole('button', { name: 'GPT-6.2 Sol', exact: true });
  await expect(legend).toHaveAttribute('aria-pressed', 'true');
  const pin = page.locator('[data-point="gpt-6-2-sol-low"]');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  const readout = page.getByRole('complementary', { name: 'Selected configuration' });
  await expect(readout.getByText('Time / task')).toBeVisible();
  await readout.getByRole('button', { name: 'Configuration details' }).click();
  const dialog = page.getByRole('dialog', { name: 'Configuration details' });
  await expect(dialog).toContainText('Reasoning: low');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await readout.getByRole('button', { name: 'Clear selected configuration' }).click();
  await expect(picker).toBeFocused();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await expect(legend).toHaveAttribute('aria-pressed', 'false');
  await picker.selectOption('gpt-6-2-sol-low');
  await legend.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await expect(legend).toHaveAttribute('aria-pressed', 'false');
});

test.describe('nearby points', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 550 } });

  test('a near miss can be corrected in the phone picker without duplicating options', async ({ page }) => {
    await page.goto('/');
    const picker = page.getByRole('combobox', { name: 'Inspect configuration' });
    await expect(picker).toBeVisible();
    const center = (id: string) => page.locator(`[data-point="${id}"] circle:last-child`).evaluate((el) => {
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    const first = 'gpt-6-luna-medium';
    const second = 'gpt-6-1-terra-low';
    const a = await center(first);
    const b = await center(second);
    // The two tap targets overlap, but neither center sits inside the other target.
    await page.touchscreen.tap(Math.round(a.x + (b.x - a.x) * 0.46), Math.round(a.y + (b.y - a.y) * 0.46));
    await expect(picker).toHaveValue(first);
    const nearby = picker.locator('optgroup[label="Nearby points"] option');
    await expect(nearby.first()).toHaveAttribute('value', first);
    await expect(picker.locator(`optgroup[label="Nearby points"] option[value="${second}"]`)).toHaveCount(1);
    await picker.selectOption(second);
    await expect(picker).toHaveValue(second);
    await expect(picker.locator('option')).toHaveCount(await page.locator('[data-point]').count());
  });
});
