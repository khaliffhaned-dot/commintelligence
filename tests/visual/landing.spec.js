import { test, expect } from '@playwright/test';

// Real browser checks on the landing page. These replaced six screenshot tests, three of which asserted on
// .built-on and .stats-strip: elements deleted from index.html whose CSS was left behind, so they could only time out.
test.describe('Landing page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
  });

  test('hero renders', async ({ page }) => {
    await expect(page.locator('.landing-hero')).toBeVisible();
    await expect(page).toHaveScreenshot('landing-hero-light.png', {
      fullPage: false,
      clip: { x: 0, y: 0, width: 1280, height: 900 },
    });
  });

  test('full page', async ({ page }) => {
    // The hero canvas animates, so a full-page capture needs headroom on a loaded machine.
    await expect(page).toHaveScreenshot('landing-full-light.png', { fullPage: true, timeout: 20000 });
  });

  // public/theme.js forces the landing light whatever the saved choice is, and keeps that choice for the app.
  // The old test added body.dark by hand, which produced a half-dark state no visitor can reach: theme.js sets
  // the class and data-theme together, and syncLanding() overrides both while #landing-page is visible.
  test('stays light even when the saved choice is dark, and keeps that choice for the app', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('prvail-theme', 'dark'));
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#landing-page')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('light');
    expect(await page.evaluate(() => document.body.classList.contains('dark'))).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('prvail-theme'))).toBe('dark');
  });

  // The whole early-access path, against the real middleware in the harness: dialog, consent, POST /api/auth/waitlist.
  test('requesting early access stores the request and says thank you', async ({ page }) => {
    await page.locator('[data-request-access]').first().click();
    const dlg = page.locator('#access-dialog');
    await expect(dlg).toBeVisible();
    await expect(page.locator('#access-email')).toBeFocused();

    await page.locator('#access-email').fill('beta.tester@example.com.my');
    await page.locator('#access-role').selectOption({ label: 'PR agency' });
    await page.locator('#access-consent').check();
    await page.locator('#access-submit').click();

    await expect(page.locator('#access-done')).toBeVisible();
    await expect(page.locator('#access-done-email')).toHaveText('beta.tester@example.com.my');
  });

  test('the invite-code tab carries the code into sign-up', async ({ page }) => {
    await page.locator('[data-request-access]').first().click();
    await page.locator('#access-tab-code').click();
    await expect(page.locator('#access-code-panel')).toBeVisible();
    await page.locator('#access-code').fill('T-PRVAIL-23456-789AB-CDEFG');
    await page.locator('#access-code-go').click();
    // showAuthOverlay consumes the sessionStorage key to prefill the field (index.tsx:7407), so assert the outcome:
    // the sign-up form opens with the code already in it, shown outright rather than folded behind "Have an invite code?".
    await expect(page.locator('#auth-overlay')).toBeVisible();
    await expect(page.locator('#auth-code')).toBeVisible();
    await expect(page.locator('#auth-code')).toHaveValue('T-PRVAIL-23456-789AB-CDEFG');
  });
});
