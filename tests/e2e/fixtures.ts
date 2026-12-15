/** Shared by the smoke tests: the guarded target, and a signed-in page. */
import { test as base, expect, type Page } from '@playwright/test';
import { loadStagingEnv } from '../integration/_env-guard';

// Refuses anything that is not the local stack. Same file Vite reads.
process.env.STAGING_ENV_FILE ??= '.env.teststack.local';
export const env = loadStagingEnv();

const LOCAL = new Set(['localhost', '127.0.0.1']);

export async function signIn(page: Page, password = env.DEMO_PASSWORD!) {
  await page.goto('/login');
  await page.locator('input[type=email]').fill(env.DEMO_EMAIL!);
  await page.locator('input[type=password]').fill(password);
  await page.locator('form button[type=submit]').click();
}

export const test = base.extend<{ app: Page; problems: string[] }>({
  // Everything the page complained about; each test ends by checking it is empty.
  problems: [async ({ page }, run) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    // Anything the live site's Content-Security-Policy would block.
    page.on('console', (m) => { if (m.text().includes('Content Security Policy')) problems.push(m.text()); });
    page.on('response', (r) => {
      if (r.status() >= 500 || (r.status() === 404 && r.url().includes('/rest/'))) problems.push(`${r.status()} ${r.url()}`);
    });
    await page.route((url) => url.protocol.startsWith('http') && !LOCAL.has(url.hostname), (route) => route.abort());
    await run(problems);
    expect(problems, 'the page reported problems').toEqual([]);
  }, { auto: true }],
  app: async ({ page }, run) => {
    await signIn(page);
    await expect(page).toHaveURL(/\/dashboard/);
    await run(page);
  },
});
export { expect };
