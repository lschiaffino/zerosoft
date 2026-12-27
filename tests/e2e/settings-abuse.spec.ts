import fs from 'fs';
import { e2eDb } from './helpers/db';
import { expect, test, type Browser, type BrowserContext } from '@playwright/test';

/**
 * Admin › Abuso y cuentas suspendidas: el staff (usuario demo, en ADMIN_EMAILS en el e2e) suspende una cuenta por
 * email y la reactiva; una cuenta suspendida no entra con el código por email, su sesión no abre la app y el inicio
 * de sesión muestra el aviso. Los emails se leen del archivo de captura (EMAIL_CAPTURE_FILE).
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

function mailsTo(email: string): Array<{ subject: string; text: string }> {
  const file = process.env.E2E_MAIL_FILE!;
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; subject: string; text: string })
    .filter((m) => m.to === email);
}

async function context(browser: Browser, as: string, opts: Parameters<Browser['newContext']>[0] = {}): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, ...opts });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: as, url: baseURL }]);
  return ctx;
}

/** Crea la cuenta (la primera visita con la identidad de prueba la da de alta). */
async function makeAccount(browser: Browser, email: string): Promise<void> {
  const ctx = await context(browser, email);
  const page = await ctx.newPage();
  await page.goto('/en/app/welcome', { waitUntil: 'domcontentloaded' });
  await expect.poll(async () => (await sql('SELECT 1 AS x FROM users WHERE email = ?', [email])).length).toBe(1);
  await ctx.close();
}

test('el staff suspende y reactiva una cuenta desde Admin › Abuso', async ({ page, browser }) => {
  const email = `bad-${uid()}@abuse-e2e.io`;
  await makeAccount(browser, email);

  await page.goto('/en/app/settings/abuse', { waitUntil: 'networkidle' });
  await page.getByLabel('Email or user id').fill(email);
  await page.getByLabel('Internal note').fill('e2e');
  await page.getByTestId('abuse-suspend').click();
  await expect(page.getByTestId('abuse-done')).toBeVisible();
  const item = page.getByTestId('abuse-suspended-item').filter({ hasText: email });
  await expect(item).toBeVisible();
  expect((await sql('SELECT suspended_at FROM users WHERE email = ?', [email]))[0].suspended_at).toBeTruthy();

  // Suspender dos veces dice que ya está.
  await page.getByLabel('Email or user id').fill(email);
  await page.getByTestId('abuse-suspend').click();
  await expect(page.getByTestId('abuse-error')).toBeVisible();

  // 390 px: sin scroll lateral y botones de al menos 40 px.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await item.getByRole('button', { name: `Reactivate ${email}` }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(40);

  await item.getByRole('button', { name: `Reactivate ${email}` }).click();
  await expect(page.getByTestId('abuse-suspended-item').filter({ hasText: email })).toHaveCount(0);
  expect((await sql('SELECT suspended_at FROM users WHERE email = ?', [email]))[0].suspended_at).toBeNull();
});

test('una cuenta suspendida no entra con el código por email ni con su sesión', async ({ browser }) => {
  test.setTimeout(120_000);
  const email = `blocked-${uid()}@abuse-e2e.io`;
  await makeAccount(browser, email);
  await sql('UPDATE users SET suspended_at = ?, suspended_reason = ? WHERE email = ?', [new Date().toISOString(), 'e2e', email]);

  // Su identidad ya no abre la app: va al inicio de sesión.
  const asUser = await context(browser, email);
  const userPage = await asUser.newPage();
  await userPage.goto('/en/app', { waitUntil: 'domcontentloaded' });
  await expect(userPage).toHaveURL(/\/auth\/signin/);
  await asUser.close();

  // Con el código correcto, el aviso de cuenta suspendida (no "código equivocado").
  const ctx = await context(browser, 'session');
  const page = await ctx.newPage();
  try {
    await page.goto('/en/auth/signin', { waitUntil: 'networkidle' });
    const before = mailsTo(email).length;
    await page.getByLabel('Work email').fill(email);
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await expect.poll(() => mailsTo(email).length).toBe(before + 1);
    const code = /\b(\d{6})\b/.exec(mailsTo(email).pop()!.text)![1];
    await page.getByLabel('Code', { exact: true }).fill(code);
    await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.locator('.ui-error[role=alert]')).toContainText('suspended');
    await expect(page).toHaveURL(/\/auth\/signin/);

    // Google y SSO vuelven con ?error=suspended: el aviso arriba.
    await page.goto('/en/auth/signin?error=suspended', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('signin-suspended')).toBeVisible();
  } finally {
    await ctx.close();
  }
});
