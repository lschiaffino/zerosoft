import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Sign en pausa (lib/workspace-apps.ts, PLATFORM_GATED_APPS): un workspace nuevo no lo abre y ve el aviso en el inicio;
 * el staff (usuario demo, en ADMIN_EMAILS) lo habilita desde Admin › Abuso y entonces abre. Las cuentas @soon-e2e.io
 * no son staff en el e2e (lib/workspace-apps.ts), como una cuenta real.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function context(browser: Browser, as: string): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: as, url: baseURL }]);
  return ctx;
}

test('Sign: un workspace nuevo no lo abre hasta que el staff lo habilita', async ({ page, browser }) => {
  const email = `gate-${uid()}@soon-e2e.io`;
  const ctx = await context(browser, email);
  const p = await ctx.newPage();
  try {
    await p.goto('/en/app/welcome', { waitUntil: 'domcontentloaded' });
    await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [email]);

    await p.goto('/en/app/sign', { waitUntil: 'networkidle' });
    await expect(p).toHaveURL(/\/en\/app\?blocked=sign/);
    await expect(p.getByTestId('home-blocked')).toContainText("Sign isn't available in this workspace");
    expect((await p.request.get('/api/sign/envelopes')).status()).toBe(403);

    // El staff lo habilita.
    await page.goto('/en/app/settings/abuse', { waitUntil: 'networkidle' });
    await page.getByLabel('Workspace owner email or id').fill(email);
    await page.getByTestId('abuse-sign-on').click();
    await expect(page.getByTestId('abuse-done')).toBeVisible();

    await p.goto('/en/app/sign', { waitUntil: 'networkidle' });
    await expect(p).toHaveURL(/\/en\/app\/sign/);
    expect((await p.request.get('/api/sign/envelopes')).ok()).toBe(true);
  } finally {
    await ctx.close();
  }
});
