import { test, expect } from '@playwright/test';

test.describe('Landing page visual regression', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
  });

  test('hero and stats - light mode', async ({ page }) => {
    await expect(page.locator('.landing-hero')).toBeVisible();
    await expect(page).toHaveScreenshot('landing-hero-light.png', {
      fullPage: false,
      clip: { x: 0, y: 0, width: 1280, height: 900 },
    });
  });

  test('infrastructure band - light mode', async ({ page }) => {
    const band = page.locator('.built-on');
    await band.scrollIntoViewIfNeeded();
    await expect(band).toBeVisible();
    await expect(band).toHaveScreenshot('landing-built-on-light.png');
  });

  test('full page - light mode', async ({ page }) => {
    await expect(page).toHaveScreenshot('landing-full-light.png', {
      fullPage: true,
    });
  });

  test('full page - dark mode', async ({ page }) => {
    await page.evaluate(() => document.body.classList.add('dark'));
    await page.waitForTimeout(100);
    await expect(page).toHaveScreenshot('landing-full-dark.png', {
      fullPage: true,
    });
  });

  test('stats cards are not clipped', async ({ page }) => {
    const stats = page.locator('.stats-strip');
    await expect(stats).toBeVisible();
    const box = await stats.boundingBox();
    expect(box.width).toBeGreaterThan(600);
    const cards = page.locator('.stats-strip .stat');
    expect(await cards.count()).toBe(4);
  });

  test('infrastructure band is full width', async ({ page }) => {
    const band = page.locator('.built-on');
    const box = await band.boundingBox();
    const viewport = page.viewportSize();
    expect(box.width).toBeGreaterThanOrEqual(viewport.width - 2);
  });
});
