import type { APIRequestContext, Page } from '@playwright/test';
import type { ROLES } from './routes';

// One login per role per worker (not per test): the token is reused and re-seeded into each page.
// Tokens expire after 15 idle minutes (inactivity logout), so a cached login older than 10 minutes
// is replaced with a fresh one.
const LOGIN_REUSE_MS = 10 * 60 * 1000;
const logins = new Map<string, { at: number; login: Promise<any> }>();

export async function loginAs(page: Page, request: APIRequestContext, role: (typeof ROLES)[number]) {
  const cached = logins.get(role.name);
  if (!cached || Date.now() - cached.at > LOGIN_REUSE_MS) {
    logins.set(role.name, { at: Date.now(), login: request.post('/api/auth/login', {
      data: { userId: process.env[role.user] ?? role.defaults[0], password: process.env[role.pass] ?? role.defaults[1] }
    }).then(r => r.json()) });
  }
  const login = await logins.get(role.name)!.login;
  // Admin and associate sessions use separate localStorage slots (auth.service.ts KEYS).
  const p = role.name === 'admin' ? 'plotchain.auth.admin.' : 'plotchain.auth.';
  const mustChange = role.name === 'admin' ? 'mustChange' : 'mustChangePassword';
  await page.addInitScript(l => {
    localStorage.setItem(l.p + 'token', l.token);
    localStorage.setItem(l.p + l.mustChange, 'false');
    localStorage.setItem(l.p + 'role', l.role);
  }, { ...login, p, mustChange });
}
