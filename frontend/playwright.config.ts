import { defineConfig } from '@playwright/test';

// Phone-width regression suite. Needs the full stack up (see .claude/skills/run): npm run test:mobile
export default defineConfig({
  testDir: 'e2e',
  // Specs are read-only against the stack (API data is mocked via page.route), so run them in parallel.
  fullyParallel: true,
  retries: 1, // a parallel run occasionally loses a page to a navigation race ("Execution context was destroyed")
  workers: Number(process.env['E2E_WORKERS'] ?? 6),
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: process.env['BASE_URL'] ?? 'http://localhost:4200' }
});
