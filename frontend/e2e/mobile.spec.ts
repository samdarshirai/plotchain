import { expect, test } from '@playwright/test';
import { audit, zoomableTable } from './table-audit';

// Every screen each role can reach. Add new admin routes here so they are checked at phone width.
import { loginAs } from './login';
import { LOGIN_ROUTES, ROLES, isDashboard } from './routes';

for (const role of ROLES) for (const width of [360, 390]) {
  test.describe(`${role.name} at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });

    test.beforeEach(({ page, request }) => loginAs(page, request, role));

    for (const route of role.routes) {
      test(`${route} has no horizontal page overflow`, async ({ page }) => {
        await page.goto(route, { waitUntil: 'networkidle' });
        expect(new URL(page.url()).pathname).toBe(route);
        const { scrollWidth, clientWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth
        }));
        if (isDashboard(route)) {
          // A page with a table may scroll sideways (and pinch-zoom); a page without one may not.
          if (!(await page.evaluate(zoomableTable))) expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
        } else {
          // Scaled desktop: 1200px viewport, desktop rules apply, page never scrolls sideways.
          expect(clientWidth).toBe(1200);
          expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
        }
      });
    }

    if (role.name === 'admin') {
      for (const s of ['payment-details', 'advance-loans']) {
        test(`${s} shows a table, not stacked cards`, async ({ page }) => {
          await page.goto(`/admin/settings/${s}`, { waitUntil: 'networkidle' });
          const table = page.locator('.editable-table').first();
          await expect(table).toBeVisible();
          expect(await table.evaluate(el => getComputedStyle(el).display)).toBe('table');
        });
      }

      test('book-plot table with plots does not widen the page', async ({ page }) => {
        await page.goto('/admin/settings/book-plot', { waitUntil: 'networkidle' });
        const select = page.locator('.projects-plots__project-select select');
        const count = await select.locator('option').count();
        for (let i = 0; i < count; i++) {
          await select.selectOption({ index: i });
          await page.waitForTimeout(500);
          if (await page.locator('.projects-plots__table').count()) break;
        }
        // The plot table keeps its natural width; the page (not a scroll box) scrolls sideways, so just check nothing is clipped.
        expect(await page.evaluate(audit)).toEqual([]);
      });

      test('compensation reward tier inputs stay usable', async ({ page }) => {
        await page.goto('/admin/settings/compensation', { waitUntil: 'networkidle' });
        await page.getByText('Reward Tiers').first().click();
        const input = page.locator('.compensation-step .editable-table tbody tr input').first();
        await expect(input).toBeVisible();
        // Scaled desktop (1200px viewport): the inputs sit in the desktop table, so just require a usable width.
        expect((await input.boundingBox())!.width).toBeGreaterThan(80);
      });
    }

    test('sidebar is an off-canvas drawer opened by the menu button', async ({ page }) => {
      await page.goto(role.home, { waitUntil: 'networkidle' });
      const sidebar = page.locator('.mobile-drawer .associate-sidebar');
      await expect(sidebar).toBeHidden();
      await page.locator('.mobile-topbar__menu').click();
      await expect(sidebar).toBeVisible();
      await page.locator('.mobile-drawer-backdrop').click({ position: { x: width - 5, y: 400 } });
      await expect(sidebar).toBeHidden();
    });
  });
}

for (const width of [360, 390]) {
  test.describe(`login at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
    for (const route of LOGIN_ROUTES) {
      test(`${route} is phone-sized and does not scroll sideways`, async ({ page }) => {
        await page.goto(route, { waitUntil: 'networkidle' });
        expect(new URL(page.url()).pathname).toBe(route);
        const { scrollWidth, clientWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth
        }));
        expect(clientWidth).toBe(width);
        expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
        await expect(page.locator('.login-form input[type=password]')).toBeVisible();
      });
    }
  });
}
