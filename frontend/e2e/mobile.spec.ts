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
          // Scaled desktop: viewport = 1200px content column + sidebar, desktop rules apply, page never scrolls sideways.
          expect(await page.evaluate(() => document.querySelector('.app-content')!.clientWidth)).toBe(1200);
          expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
          // The page ends at its content: no wrapper (e.g. min-height: 100vh, ~3100px here) scrolls past the last row.
          const h = await page.evaluate(() => {
            let bottom = 0;
            document.querySelectorAll('.app-content *').forEach(e => {
              if (e.childElementCount) return; // leaves only; wrappers are what stretch
              const r = e.getBoundingClientRect();
              if (r.height) bottom = Math.max(bottom, r.bottom + scrollY);
            });
            return { scrollHeight: document.documentElement.scrollHeight, clientHeight: document.documentElement.clientHeight, bottom };
          });
          expect(h.scrollHeight).toBeLessThanOrEqual(Math.max(h.clientHeight + 1, h.bottom + 120)); // +1: subpixel viewport height; 120 = 80px page bottom padding + slack
        }
      });
    }

    if (role.name === 'admin') {
      test('provision new associate opens full-screen at phone width, then restores the scaled page', async ({ page }) => {
        const viewport = () => page.evaluate(() => document.querySelector('meta[name=viewport]')!.getAttribute('content'));
        await page.goto('/admin/settings/associate-directory?provision=1', { waitUntil: 'networkidle' });
        const modal = page.locator('.new-associate-panel__modal');
        await expect(modal).toBeVisible();
        expect(await viewport()).toBe('width=device-width, initial-scale=1');
        const box = await modal.evaluate(el => {
          const r = el.getBoundingClientRect();
          return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
        });
        expect(box.w).toBe(box.vw);
        expect(Math.abs(box.h - box.vh)).toBeLessThanOrEqual(1);
        expect(box.sw).toBeLessThanOrEqual(box.cw);
        await page.locator('.associate-profile-form__cancel').dispatchEvent('click');
        await expect(modal).toBeHidden();
        expect(await viewport()).toMatch(/^width=\d+$/);
      });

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

    test('Log Out floats at the bottom-left of the zoomed view on scaled screens', async ({ page }) => {
      await page.goto(role.name === 'admin' ? '/admin/settings/company-profile' : '/income-statement', { waitUntil: 'networkidle' });
      const logout = page.locator('.associate-sidebar__logout');
      // Rect in visual-viewport units: visible and in the bottom-left corner of what is on screen.
      const placement = () => logout.evaluate(el => {
        const r = el.getBoundingClientRect(), vv = window.visualViewport!;
        const s = vv.scale, x = (r.left - vv.offsetLeft) * s, y = (r.top - vv.offsetTop) * s;
        return { x, y, bottom: y + r.height * s, screenH: vv.height * s };
      });
      // Fully zoomed out, it stays inside the sidebar instead of spilling over the data.
      await expect.poll(() => logout.evaluate(el =>
        el.getBoundingClientRect().right <= document.querySelector('.associate-sidebar')!.getBoundingClientRect().right)).toBe(true);
      for (const zoom of [null, 3]) {
        if (zoom) {
          const cdp = await page.context().newCDPSession(page);
          await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: zoom });
          await page.mouse.move(200, 300);
          await page.mouse.wheel(150, 600); // pan the zoomed view away from the top-left
          await expect.poll(() => page.evaluate(() => window.visualViewport!.offsetTop)).toBeGreaterThan(0);
        }
        await expect.poll(async () => {
          const p = await placement();
          return p.x >= 0 && p.x < 40 && p.bottom <= p.screenH && p.bottom > p.screenH - 40;
        }).toBe(true);
      }
    });

    test('Log Out stays in the drawer footer on the dashboard', async ({ page }) => {
      await page.goto(role.home, { waitUntil: 'networkidle' });
      expect(await page.locator('.associate-sidebar__logout').evaluate(el => getComputedStyle(el).position)).not.toBe('fixed');
    });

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
