import { expect, test } from '@playwright/test';
import { loginAs } from './login';
import { ROLES, isDashboard } from './routes';
import { audit } from './table-audit';

// Project rule (CLAUDE.md): tables scroll sideways inside themselves on phones (<=1199px) and never on desktop.
// At every width the page must not scroll sideways and no table's container may overflow; from 1200px the table itself must fit.
// Needs the full stack up: npm run test:mobile

// Phones render every screen except the dashboards as the desktop layout at a 1200px viewport, so only the
// dashboards are checked narrower than 1200px.
for (const role of ROLES) for (const width of [390, 800, 1200, 1280]) {
  test.describe(`${role.name} tables at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test.beforeEach(({ page, request }) => loginAs(page, request, role));

    for (const route of role.routes.filter(r => width >= 1200 || isDashboard(r))) {
      test(`${route} tables fit`, async ({ page }) => {
        await page.goto(route, { waitUntil: 'networkidle' });
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        expect(await page.evaluate(audit)).toEqual([]);
      });
    }
  });
}

// The two screens fixed for "card instead of table": with a realistic row they must stay real tables on a laptop.
// Rows carry passwords + login-able role so every action button and every column is rendered, and each cell
// (notably the last, Actions column) must have room for its content -- a column missing from the th widths once
// gave Actions 0px and flipped the whole table into cards.
for (const width of [1280, 1366, 1440]) {
  test.describe(`admin directory + register stay tables at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test.beforeEach(({ page, request }) => loginAs(page, request, ROLES[0]));

    for (const screen of ['sales-register', 'associate-directory', 'kyc-queue']) {
      test(`${screen} stays a real table`, async ({ page }) => {
        await page.route('**/api/admin/sales?*', r => r.fulfill({ json: {
          sales: [{ id: 's1', projectName: 'A Residential Project With A Rather Long Name', associateUserId: 'VP00001', associateName: 'Sponsor With A Longer Display Name', plotNo: 'A-101', buyerAssociateUserId: 'VP00002', buyerPlacementUserId: 'VP00003', buyerName: 'Buyer With A Longer Display Name',
            buyerPhone: '9876543210', amount: 1500000, legCredited: 'L', note: 'A long note', status: 'RECORDED', recordedAt: '2026-10-01T12:00:00Z' }],
          page: 0, size: 20, totalElements: 1 } }));
        await page.route('**/api/admin/associates?*', r => r.fulfill({ json: {
          associates: [{ id: 'a1', userId: 'VP00001', name: 'Associate With A Longer Display Name', phone: '9876543210', sponsorUserId: 'VP00002',
            position: 'L', status: 'ACTIVE', kycStatus: 'VERIFIED', role: 'ASSOCIATE', plotBuyer: true,
            loginPassword: 'Ab3dEf9hJk', transactionPassword: 'Xy7zQw2mNp', joinedAt: '2026-10-01T12:00:00Z' }],
          // deletableIds renders the Delete button too, so the Actions cell carries all four buttons.
          page: 0, size: 20, totalElements: 1, deletableIds: ['a1'] } }));
        await page.route('**/api/admin/kyc?*', r => r.fulfill({ json: {
          entries: [{ id: 'k1', userId: 'VP00001', name: 'Associate With A Longer Display Name', kycStatus: new URL(r.request().url()).searchParams.get('status') ?? 'PENDING',
            joinedAt: '2026-10-01T12:00:00Z' }],
          totalElements: 1, page: 0, size: 20 } }));
        await page.route('**/api/admin/kyc/counts', r => r.fulfill({ json: { pending: 1, verified: 1, rejected: 1 } }));
        await page.goto(`/admin/settings/${screen}`, { waitUntil: 'networkidle' });
        await expect(page.locator(`.${screen} .editable-table tbody tr`)).toHaveCount(1);
        if (screen === 'associate-directory') await expect(page.locator('.associate-directory__delete')).toHaveCount(1);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const cramped = await page.locator(`.${screen} .editable-table tbody tr:first-child td`).evaluateAll(tds =>
          tds.map((td, i) => ({ i, w: td.clientWidth, over: td.scrollWidth - td.clientWidth }))
            .filter(c => c.w === 0 || c.over > 1));
        expect(cramped).toEqual([]);
        expect(await page.evaluate(audit)).toEqual([]);
      });
    }
  });
}

// Associate My Team (/my-tree/team): Mobile column was added; with a realistic row it must stay a real
// table on laptops and in the 800px tablet range's card fallback must keep the page free of sideways scroll.
for (const width of [1280, 1366, 1440]) {
  test.describe(`my-team stays a table at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test.beforeEach(({ page }) => page.addInitScript(() => {
      localStorage.setItem('plotchain.auth.token', 'e30.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.x'); // fake JWT, exp year 2100
      localStorage.setItem('plotchain.auth.mustChangePassword', 'false');
      localStorage.setItem('plotchain.auth.role', 'ASSOCIATE');
    }));

    test('stays a real table', async ({ page }) => {
      await page.route('**/api/**', r => r.fulfill({ json: { name: 'Associate' } }));
      await page.route('**/api/company/setup-state', r => r.fulfill({ json: { launchedAt: '2026-01-01T00:00:00Z' } }));
      await page.route('**/api/associates/me/downline?*', r => r.fulfill({ json: {
        associates: [{ id: 'a1', userId: 'VP00001', name: 'Associate With A Longer Display Name', phone: '9876543210',
          sponsorUserId: 'VP00002', sponsorName: 'Sponsor With A Longer Display Name', position: 'L', status: 'ACTIVE', kycStatus: 'VERIFIED',
          role: 'ASSOCIATE', plotBuyer: true, joinedAt: '2026-10-01T12:00:00Z' }],
        page: 0, size: 100, totalElements: 1 } }));
      await page.goto('/my-tree/team', { waitUntil: 'networkidle' });
      await expect(page.locator('.associate-directory .editable-table tbody tr')).toHaveCount(1);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const cramped = await page.locator('.associate-directory .editable-table tbody tr:first-child td').evaluateAll(tds =>
        tds.map((td, i) => ({ i, w: td.clientWidth, over: td.scrollWidth - td.clientWidth }))
          .filter(c => c.w === 0 || c.over > 1));
      expect(cramped).toEqual([]);
      expect(await page.evaluate(audit)).toEqual([]);
    });
  });
}

// My Downline Income Report gained a Sponsor Income column; with a long name and lakh-size amounts it must still
// fit at desktop widths (phones get the 1200px scaled desktop layout). Crore-size amounts in every column don't fit.
for (const width of [1200, 1280, 1366]) {
  test.describe(`downline income fits at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test.beforeEach(({ page }) => page.addInitScript(() => {
      localStorage.setItem('plotchain.auth.token', 'e30.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.x'); // fake JWT, exp year 2100
      localStorage.setItem('plotchain.auth.mustChangePassword', 'false');
      localStorage.setItem('plotchain.auth.role', 'ASSOCIATE');
    }));

    test('table fits', async ({ page }) => {
      await page.route('**/api/**', r => r.fulfill({ json: { name: 'Associate' } }));
      await page.route('**/api/company/setup-state', r => r.fulfill({ json: { launchedAt: '2026-01-01T00:00:00Z' } }));
      await page.route('**/api/associates/me/downline-income*', r => r.fulfill({ json: [{
        associateId: 'a1', associateUserId: 'VP00001', associateName: 'Associate With A Longer Display Name',
        cycleId: 'c1', cyclePeriodStart: '2026-10-01', cyclePeriodEnd: '2026-10-15',
        gross: { DIRECT: 125000, MATCHING: 95000, SPONSOR_MATCHING: 35000, ROYALTY: 18500 },
        totalGross: 273500, tds: 13675, adminCharges: 13675, totalNet: 246150,
        entryCount: 4, paidCount: 2, paidAt: '2026-10-20T10:00:00Z' }] }));
      await page.goto('/income-statement/downline', { waitUntil: 'networkidle' });
      await expect(page.locator('table tbody tr')).toHaveCount(2); // row + Total
      await expect(page.locator('table thead')).toContainText('Sponsor Income');
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      expect(await page.evaluate(audit)).toEqual([]);
    });
  });
}

// Advance Loans used to stack into cards below 1512px; with a realistic, fully populated row it must stay a table on laptops.
for (const width of [1280, 1366, 1440]) {
  test.describe(`advance-loans stays a table at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test.beforeEach(({ page }) => page.addInitScript(() => {
      localStorage.setItem('plotchain.auth.admin.token', 'e30.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.x'); // fake JWT, exp year 2100
      localStorage.setItem('plotchain.auth.admin.mustChange', 'false');
      localStorage.setItem('plotchain.auth.admin.role', 'ADMIN');
    }));

    test('stays a real table', async ({ page }) => {
      await page.route('**/api/**', r => r.fulfill({ json: { name: 'Admin' } }));
      await page.route('**/api/company/setup-state', r => r.fulfill({ json: { launchedAt: '2026-01-01T00:00:00Z' } }));
      await page.route('**/api/admin/advance-loans', r => r.fulfill({ json: [{
        id: 'l1', associateId: 'a1', associateUserId: 'VP00001', associateName: 'Associate With A Longer Display Name',
        loanDate: '2026-10-01', amount: 12500000, previousDues: 9500000, repaid: 3500000, outstanding: 18500000,
        payMode: 'CASH', bankName: 'State Bank Of India', instrumentNo: 'INSTR-0012345', remarks: 'A fairly long remark for this loan' }] }));
      await page.route('**/api/associates', r => r.fulfill({ json: [] }));
      await page.goto('/admin/settings/advance-loans', { waitUntil: 'networkidle' });
      await expect(page.locator('.invoice-loans .editable-table tbody tr')).toHaveCount(1);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      // The fixed-width layout (one line per row, ellipsis) is what keeps the real, longer data from overflowing into cards.
      await expect(page.locator('.invoice-loans .editable-table')).toHaveCSS('table-layout', 'fixed');
      const cramped = await page.locator('.invoice-loans .editable-table tbody tr:first-child td').evaluateAll(tds =>
        tds.map((td, i) => ({ i, w: td.clientWidth })).filter(c => c.w === 0));
      expect(cramped).toEqual([]);
      expect(await page.evaluate(audit)).toEqual([]);
    });
  });
}

// Payment Details used to stack into cards below 1440px; with a populated row it must stay a table on laptops.
for (const width of [1280, 1366, 1440]) {
  test.describe(`payment-details stays a table at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test.beforeEach(({ page }) => page.addInitScript(() => {
      localStorage.setItem('plotchain.auth.admin.token', 'e30.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.x'); // fake JWT, exp year 2100
      localStorage.setItem('plotchain.auth.admin.mustChange', 'false');
      localStorage.setItem('plotchain.auth.admin.role', 'ADMIN');
    }));

    test('stays a real table', async ({ page }) => {
      await page.route('**/api/**', r => r.fulfill({ json: { name: 'Admin' } }));
      await page.route('**/api/company/setup-state', r => r.fulfill({ json: { launchedAt: '2026-01-01T00:00:00Z' } }));
      await page.route('**/api/admin/loan-repayments*', r => r.fulfill({ json: [{
        id: 'r1', loanId: 'l1', receiptNo: 'RCPT-000123', paymentDate: '2026-10-01', associateId: 'a1', associateUserId: 'VP00001',
        associateName: 'Associate With A Longer Display Name', associatePhone: '9876543210', amount: 12500000, payMode: 'CASH',
        bankName: 'State Bank Of India', txnNo: 'TXN-0012345678', recordedAt: '2026-10-01T12:34:56Z' }] }));
      await page.goto('/admin/settings/payment-details', { waitUntil: 'networkidle' });
      await expect(page.locator('.invoice-payments .editable-table tbody tr')).toHaveCount(1);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expect(page.locator('.invoice-payments .editable-table')).toHaveCSS('table-layout', 'fixed');
      const cramped = await page.locator('.invoice-payments .editable-table tbody tr:first-child td').evaluateAll(tds =>
        tds.map((td, i) => ({ i, w: td.clientWidth })).filter(c => c.w === 0));
      expect(cramped).toEqual([]);
      expect(await page.evaluate(audit)).toEqual([]);
    });
  });
}
