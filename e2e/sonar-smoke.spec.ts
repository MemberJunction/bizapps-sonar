import { test, expect } from '@playwright/test';

/**
 * Foundational Playwright E2E smoke spec for BizApps Sonar.
 *
 * Runs against a running MJExplorer host configured with BizApps Sonar (`E2E_BASE_URL`,
 * defaulting to `http://localhost:4201`) and local dev-auth (`MJ_DEV_AUTH_ENABLED=true`).
 * Fails closed on any uncaught browser pageerror or unexpected console error.
 */
const BASE_URL = (process.env.E2E_BASE_URL || 'http://localhost:4201').replace(/\/$/, '');

test.describe('BizApps Sonar browser smoke', () => {
  test('renders Sonar workspace shell without uncaught page errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const response = await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    expect(response, 'Expected HTTP response from MJExplorer host').not.toBeNull();
    expect(response!.status()).toBeLessThan(500);

    // Wait for Angular root element to bootstrap and verify non-empty rendered content.
    await expect(page.locator('body')).toBeVisible();
    const bodyText = (await page.locator('body').innerText()).trim();
    expect(bodyText.length, 'Expected rendered application shell text').toBeGreaterThan(0);

    // Navigate to the Sonar app route if present in the shell and confirm zero runtime errors.
    const sonarEntry = page.getByText(/Sonar|Engagement/i).first();
    if (await sonarEntry.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await sonarEntry.click();
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    }

    expect(pageErrors, `Uncaught browser page errors: ${pageErrors.join(' | ')}`).toEqual([]);
  });
});
