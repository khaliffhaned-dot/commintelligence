import { test, expect } from '@playwright/test';

// The signed-in app, against the harness: real middleware, real route handlers, a seeded organisation, client and headlines.
// This is the coverage the source-pattern tests in tests/*.test.js cannot give: they read the component as text, so they
// confirm markup exists, not that a person can use it.

/** The harness hands out a session cookie at /__login and redirects; take the cookie without following the redirect. */
async function signIn(page, context, { waitForBoot = true } = {}) {
  const res = await context.request.get('http://127.0.0.1:8788/__login', { maxRedirects: 0 });
  const raw = res.headers()['set-cookie'];
  expect(raw, 'the harness must issue a session cookie').toBeTruthy();
  const pair = raw.split(';')[0];
  const eq = pair.indexOf('=');
  // url, not domain: a Domain attribute may not be an IP literal, so Chromium would drop the cookie.
  await context.addCookies([{ name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim(), url: 'http://127.0.0.1:4173/' }]);
  await page.goto('/');
  // A valid session now enters the app on load, without a click on Sign in. No click here: pressing it as well would race
  // the quiet /api/auth/me check and could enter the app twice.
  await expect(page.locator('#app-container')).toBeVisible({ timeout: 60000 });
  // initializeApp() runs after the chart/map libraries load. Waiting for the Attention view's Quick actions heading means boot
  // has finished, so a later tab click cannot race it. Pass waitForBoot: false to click during boot deliberately.
  if (waitForBoot) await expect(page.getByRole('heading', { name: 'Quick actions' })).toBeVisible({ timeout: 60000 });
}

test.describe('Executive Briefing', () => {
  test.beforeEach(async ({ page, context }) => {
    // The first-run walkthrough is a modal dialog that overlays the briefing and intercepts clicks. Mark it seen so these
    // tests exercise the returning-user path; the tour itself is covered separately below.
    await page.addInitScript(() => { try { localStorage.setItem('prvail.dash.start.tour', '1'); } catch { /* storage blocked */ } });
    await signIn(page, context);
    // Today opens on the Attention view. The Executive Briefing is the second tab (modules.ts: dashboard-overview-view).
    await page.getByRole('tab', { name: 'This week' }).click();
    await expect(page.locator('#dash-export-content')).toBeVisible({ timeout: 60000 });
  });

  test('the briefing renders with the four key numbers and the live list', async ({ page }) => {
    await expect(page.locator('#landing-page')).toBeHidden();
    await expect(page.locator('[data-kpi-row]')).toBeVisible();
    await expect(page.locator('.dash-live')).toBeVisible();
    await expect(page.locator('#dash-region-map')).toBeVisible();
    // The charts are drawn by index.tsx after React commits, so wait for one to actually produce SVG.
    await expect(page.locator('#dash-trend-chart svg').first()).toBeVisible({ timeout: 60000 });
  });

  // Verifies 544b0e5 in a browser. tests/dashboard-order.test.js can only assert the source text is absent.
  test('the arranging controls are gone from the rendered page', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Arrange' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reset layout' })).toHaveCount(0);
    await expect(page.locator('[draggable]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export PDF' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Weekly report' })).toBeVisible();
  });

  // The tiles used to truncate these to one line, so the action was unreadable without a hover — which touch does not have.
  // Covers both the NOTE/WATCH action rows and the evidence call-to-action at the foot of each tile.
  test('every action and evidence label in the tiles is readable in full, not clipped', async ({ page }) => {
    const labels = page.locator('[data-kpi-row] span.line-clamp-2');
    await expect(labels.first()).toBeVisible();
    const n = await labels.count();
    expect(n).toBeGreaterThan(3);
    for (let i = 0; i < n; i++) {
      const m = await labels.nth(i).evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }));
      expect(m.sw, `label ${i} overflows horizontally`).toBeLessThanOrEqual(m.cw + 1);
      expect(m.sh, `label ${i} is clipped vertically`).toBeLessThanOrEqual(m.ch + 1);
    }
  });

  // The shortest tile used to carry ~126px of empty height; it now shows the sector mix, and each row opens its own coverage.
  test('the top sector tile fills its height with a clickable sector mix', async ({ page }) => {
    const tile = page.locator('[data-kpi-row] .kpi--alive').filter({ hasText: 'Top sector' });
    const rows = tile.locator('ul[data-goto] li button');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText('Banking & Finance');
    await expect(rows.first()).toContainText('%');
  });

  // The client-link loop: with no approved report it must say what is missing, not fail silently or share live data.
  test('the client link button explains what is missing when no report is approved', async ({ page }) => {
    await page.locator('#dash-client-link').click();
    await expect(page.getByText('No approved report yet.')).toBeVisible({ timeout: 15000 });
  });

  // Clipped to the first screen: the map below pulls live tiles, which would make a full-page baseline flaky.
  test('the briefing as a beta tester first sees it', async ({ page }) => {
    await page.locator('#dash-trend-chart svg').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    await expect(page).toHaveScreenshot('briefing-light.png', {
      fullPage: false,
      clip: { x: 0, y: 0, width: 1280, height: 900 },
    });
  });
});

// What a brand-new beta tester meets on their first sign-in, before they have seen anything.
test.describe('First run', () => {
  test('the walkthrough opens once, and Skip for now dismisses it for good', async ({ page, context }) => {
    await signIn(page, context);
    // The walkthrough lives in the briefing, not the Attention view that Today opens on.
    await page.getByRole('tab', { name: 'This week' }).click();
    await expect(page.locator('#dash-export-content')).toBeVisible({ timeout: 60000 });
    const skip = page.getByRole('button', { name: 'Skip for now' });
    await expect(skip).toBeVisible({ timeout: 60000 });
    await skip.click();
    await expect(skip).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('prvail.dash.start.tour'))).toBe('1');
    // It must not come back on the next visit.
    await page.reload();
    await expect(page.locator('#app-container')).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole('heading', { name: 'Quick actions' })).toBeVisible({ timeout: 60000 });
    await page.getByRole('tab', { name: 'This week' }).click();
    await expect(page.locator('#dash-export-content')).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole('button', { name: 'Skip for now' })).toHaveCount(0);
  });
});

// A click during boot must survive. initializeApp() used to call switchView('attention-view') unconditionally after
// fetchClients(), which redrew over a tab the person had already chosen and left the briefing rendered but hidden.
test.describe('Boot', () => {
  test('a tab chosen while the libraries load is not redrawn over', async ({ page, context }) => {
    await page.addInitScript(() => { try { localStorage.setItem('prvail.dash.start.tour', '1'); } catch { /* storage blocked */ } });
    // Hold /api/clients so fetchClients() inside initializeApp() is still pending when the tab is clicked. Left to real timing
    // the window is a few milliseconds wide and the click usually lands after boot, so the race would not reproduce.
    await page.route('**/api/clients**', async (route) => {
      await new Promise((r) => setTimeout(r, 2000));
      await route.continue();
    });
    // initializeApp() switches view immediately after fetchClients() resolves, so wait for that response before judging the
    // final state. Asserting straight after the click would pass even while broken: the clobber had not happened yet.
    const clientsDone = page.waitForResponse('**/api/clients**');
    await signIn(page, context, { waitForBoot: false });
    await page.getByRole('tab', { name: 'This week' }).click();
    await expect(page.locator('#dash-export-content')).toBeVisible({ timeout: 60000 });
    await clientsDone;
    await page.waitForTimeout(300);
    // The chosen view must still be the one on screen after boot, not just present in the DOM.
    await expect(page.locator('#dash-export-content')).toBeVisible();
    expect(await page.evaluate(() => document.querySelector('.sub-nav-item.active')?.getAttribute('data-view'))).toBe('dashboard-overview-view');
  });
});

test.describe('Brand', () => {
  // One teal primary across the landing and the app; indigo #6366F1 stays reserved for AI-assisted content.
  test('landing CTA, app active nav and the primary button share the brand teal; AI keeps indigo', async ({ page, context }) => {
    const TEAL = 'rgb(15, 118, 110)'; // #0F766E, the contrast-tested --brand-teal
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    expect(await page.locator('.nav-request').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(TEAL);
    // The wordmark V is teal on the landing too, not the old amber gradient.
    expect(await page.locator('.landing-logo .wm-v').evaluate((el) => getComputedStyle(el).color)).toBe(TEAL);

    await page.addInitScript(() => { try { localStorage.setItem('prvail.dash.start.tour', '1'); } catch { /* storage blocked */ } });
    await signIn(page, context);
    await page.getByRole('tab', { name: 'This week' }).click();
    await expect(page.locator('#dash-export-content')).toBeVisible({ timeout: 60000 });
    expect(await page.locator('.sub-nav-item.active').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(TEAL);
    expect(await page.locator('#dash-weekly-report').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(TEAL);
    // Tailwind v4 serialises indigo-500 as oklch; older builds as rgb. Both are #6366F1.
    const aiBorder = await page.locator('.dash-ai-card').evaluate((el) => getComputedStyle(el).borderTopColor);
    expect(['rgb(99, 102, 241)', 'oklch(0.585 0.233 277.117)']).toContain(aiBorder);
  });
});

test.describe('Layout', () => {
  test('no horizontal overflow at desktop, tablet or phone, and phone keeps the recommended actions', async ({ page, context }) => {
    await page.addInitScript(() => { try { localStorage.setItem('prvail.dash.start.tour', '1'); } catch { /* storage blocked */ } });
    await signIn(page, context);
    for (const w of [1280, 820, 390]) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.getByRole('tab', { name: 'This week' }).click();
      await expect(page.locator('#dash-export-content')).toBeVisible({ timeout: 60000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `overflow at ${w}px`).toBe(w);
    }
    // The actions used to vanish below 12rem, leaving phone users numbers with nothing to do.
    await expect(page.locator('[aria-label="Needs you"]').first()).toBeVisible();
  });

  test('the collapsed rail carries the brand mark, not a letter tile', async ({ page, context }) => {
    await signIn(page, context);
    await page.locator('#sidebar-collapse').click();
    await expect(page.locator('body')).toHaveClass(/sidebar-collapsed/);
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar__header'), '::before').backgroundImage);
    expect(bg).toContain('logo.png');
  });
});

test.describe('Invite blast', () => {
  test('the admin waitlist card offers Send invite and says plainly when outbound mail is unconfigured', async ({ page, context }) => {
    await page.addInitScript(() => { try { localStorage.setItem('prvail.wizard.done', '1'); } catch { /* storage blocked */ } });
    await context.request.post('http://127.0.0.1:4173/api/auth/waitlist', { data: { email: 'blast@example.com', role: 'PR agency', acceptTerms: true } });
    const res = await context.request.post('http://127.0.0.1:4173/api/auth/admin', { data: { passcode: 'harness-passcode-1' } });
    const pair = res.headers()['set-cookie'].split(';')[0];
    const eq = pair.indexOf('=');
    await context.addCookies([{ name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim(), url: 'http://127.0.0.1:4173/' }]);
    await page.goto('/');
    await expect(page.locator('#app-container')).toBeVisible({ timeout: 60000 });
    await page.evaluate(() => document.querySelector('.sub-nav-item[data-view="team-members-view"]').click());
    const card = page.locator('#team-access');
    await expect(card.locator('[data-access-invite]').first()).toBeVisible({ timeout: 30000 });
    await expect(card.locator('[data-access-invite-bulk]')).toBeVisible();
    // Data density: a sticky head and tightened desktop rows on the real table.
    expect(await card.locator('table thead th').first().evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
    expect(await card.locator('table tbody td').first().evaluate((el) => getComputedStyle(el).paddingTop)).toBe('8.8px');
    // The harness has no mail relay, so the honest outcome is a clear refusal, not a silent success.
    await card.locator('[data-access-invite]').first().click();
    await expect(page.getByText('Outbound email is not configured.')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Session', () => {
  test('a returning visitor with a valid session enters without pressing Sign in', async ({ page, context }) => {
    await signIn(page, context, { waitForBoot: false });
    await expect(page.locator('#landing-page')).toBeHidden();
    await expect(page.locator('#app-container')).toBeVisible();
  });

  test('a signed-out visitor keeps the landing page, with no sign-in dialog forced on them', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#landing-page')).toBeVisible();
    await expect(page.locator('#app-container')).toBeHidden();
    await expect(page.locator('#auth-overlay')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });
});
