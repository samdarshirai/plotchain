import type { APIRequestContext, Page } from '@playwright/test';
import type { ROLES } from './routes';

// One login per role per worker (not per test): the token is reused and re-seeded into each page.
const logins = new Map<string, Promise<any>>();

export async function loginAs(page: Page, request: APIRequestContext, role: (typeof ROLES)[number]) {
  if (!logins.has(role.name)) {
    logins.set(role.name, request.post('/api/auth/login', {
      data: { userId: process.env[role.user] ?? role.defaults[0], password: process.env[role.pass] ?? role.defaults[1] }
    }).then(r => r.json()));
  }
  const login = await logins.get(role.name)!;
  // Admin and associate sessions use separate localStorage slots (auth.service.ts KEYS).
  const p = role.name === 'admin' ? 'plotchain.auth.admin.' : 'plotchain.auth.';
  const mustChange = role.name === 'admin' ? 'mustChange' : 'mustChangePassword';
  await page.addInitScript(l => {
    localStorage.setItem(l.p + 'token', l.token);
    localStorage.setItem(l.p + l.mustChange, 'false');
    localStorage.setItem(l.p + 'role', l.role);
  }, { ...login, p, mustChange });
}
