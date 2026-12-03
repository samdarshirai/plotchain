# Plotchain project rules

## Phones: dashboards responsive, everything else scaled desktop (decided 2026-11-29)

- Only the two dashboards (`/dashboard`, `/admin/dashboard`), the two login screens (`/login`, `/admin/login`, added 2026-11-29) and the e-Pin Join screen (`/e-pins/join/:pinId`, added 2026-12-03: a full-screen dialog on phones, form and Congratulations alike) get the real phone layout (`width=device-width, initial-scale=1`). Every other screen is the desktop layout squeezed onto the phone (`width=1200 + sidebar width`: 1448 pinned, 1268 rail, so the content column is always 1200px). `AppComponent.updateViewport` swaps the viewport meta on each navigation and pin toggle. Supersedes the 2026-11-28 all-device-width rule.
- Exception (2026-12-02): the admin `app-new-associate-panel` in create mode (not edit) also gets the real phone layout and opens full-screen while open (`PhoneFormViewportService.open`); `html.phone-form-open` clips the page under it so a wide table can't stretch the layout viewport.
- Dashboard, login and e-Pin Join changes must work at 360-390px (drawer <768px, `minmax(0, 1fr)` in collapsing grids). Other screens are designed and checked at desktop width; the phone breakpoints are dormant there.
- No page may scroll sideways (`scrollWidth <= clientWidth`; non-dashboard pages' `.app-content` is 1200px wide).
- Scaled-desktop pages end at their content: no `min-height: 100vh` there (100vh is ~3100px on a phone); scope it to the one screen that needs it (see `.settings-shell--full` in `_settings.scss`). e2e checks it per route. e2e: `npm run test:mobile`, `isDashboard` in `frontend/e2e/routes.ts`.

## Tables: zoomable page on phones (dashboards only), fit on desktop

- Phones and narrow windows (<=1199px CSS px): a table keeps its natural column widths and is NOT in a scroll box. The page itself scrolls sideways and pinch-zooms, and the rest of the screen (header, tabs, filters, top bar) is sized to the table so every box is as wide as the page. `frontend/src/styles/_tables.scss` does this for every `table`; no wrapper div needed.
- Exempt (still display:block, scroll inside themselves): tables inside dialogs/popups/drawers, `data-scroll` tables (view-cancelled-plot, 23 columns), and the card-restacking tables listed in `$card-tables` in `_tables.scss`. Add new card-restack tables to that list.
- A page with no zoomable table must still not scroll sideways (`scrollWidth <= clientWidth`). e2e: use `zoomableTable` / `pageOverflow` / `audit` from `frontend/e2e/table-audit.ts`, not a raw scrollWidth check. They test `matchMedia('(max-width: 1199px)')`, not `innerWidth` (that is the window width under mobile emulation).
- Under Playwright mobile emulation, real clicks on controls far to the right of a wide page can hit the wrong element; use `dispatchEvent('click')` there.
- Desktop (>=1200px): no table may need a horizontal scrollbar. Don't give tables or cells a fixed `min-width` or wrap them in `overflow-x: auto`; text wraps and padding tightens (see the desktop block in `_tables.scss`).
- Write tables as a normal `<thead>` + `<tbody>` (or use `app-editable-table`). Keep money and IDs on one line.
- Check every new or changed table at 1280px (table container `scrollWidth <= clientWidth`) and at 390px (table `display:table`, nothing clipped by an ancestor).

## New-associate Congratulations card (decided 2026-12-03)

- `app-associate-welcome` (e-Pin Join + admin Add Associate) is a certificate: company name/tagline/logo from branding, first-name greeting, the three credentials with Copy, then Copy all / WhatsApp / done. No sponsor/side/pin line.
- The optional photo is picked on the add form itself (`app-associate-profile-form [showPhoto]`, create only, not edit) and uploaded right after the associate is created. The card shows no photo or initial, only a "not saved" note if the upload failed. It saves the new associate's real profile photo: admin via `POST /api/admin/associates/{id}/photo`; the e-Pin joiner via `POST /api/associates/me/epins/{pinId}/joined-photo`, only for the member that pin registered and only within `EPinService.JOINED_PHOTO_WINDOW` (30 min) of the join.

## Rewards are paid separately (decided 2026-11-29)

- Reward amounts never appear in, or get added to, income tables and totals: Income Statement All tab and My Downline Income Report (`LedgerEntryRepository#summarise` / `#summariseDownline` exclude REWARD), admin Ledger Register Summary tab. They show only on the dedicated Reward screens: `/income-statement/reward`, admin Ledger Register Reward tab, My Account rank tiers. Cycle Management keeps its own separate Reward column (its Total Income excludes Reward).

## Inactivity logout: 15 minutes (decided 2026-12-03)

- Admin, associate and impersonation sessions end after 15 idle minutes (no mouse/keyboard/scroll/touch in any tab of that login). A warning with a "Stay logged in" button shows 60s before.
- Server-enforced: `jwt.expiration-minutes` defaults to 15, and `IdleTimeoutService` renews the token via `POST /api/auth/refresh` while the user is active (at most once a minute). The deadline is stored per realm as `expiresAt` on the browser clock (`AuthService.sessionDeadline`). Don't add long-lived tokens.
- e2e: a cached login is reused for at most 10 minutes (`frontend/e2e/login.ts`).
