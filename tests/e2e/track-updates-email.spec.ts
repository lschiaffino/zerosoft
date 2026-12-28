import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, settle } from './responsive-audit';

/**
 * Resumen de updates de Track por email: se elige en Ajustes › Avisos
 * (apagado, cada mañana, los lunes) y se da de baja sin sesión desde el link
 * del email (la página confirma; el clic único del cliente de correo apaga).
 * A 390 sin scroll lateral; capturas en los cinco aspectos.
 */

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function me(request: APIRequestContext): Promise<string> {
  expect((await request.get('/api/track-updates-email')).ok()).toBe(true);
  const [u] = await sql("SELECT id FROM users WHERE email = 'demo@zerosoft.ai'");
  return String(u.id);
}

const frequency = async (id: string) => String((await sql('SELECT frequency FROM track_updates_email_prefs WHERE user_id = ?', [id]))[0]?.frequency ?? 'off');
/** Si le llega por email (la baja apaga solo eso; el aviso en la bandeja sigue). */
const byEmail = async (id: string) => Number((await sql('SELECT email FROM track_updates_email_prefs WHERE user_id = ?', [id]))[0]?.email ?? 1) === 1;

test.beforeEach(() => {
  test.slow();
});

test('Ajustes › Avisos: el resumen de updates de Track se elige y queda', async ({ page, request }) => {
  const id = await me(request);
  await sql('DELETE FROM track_updates_email_prefs WHERE user_id = ?', [id]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/settings/notifications', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="notifications-track-updates"]');
  const select = page.getByTestId('track-updates-email');
  // Quien nunca eligió sigue lo del workspace.
  await expect(select).toHaveValue('default');
  await select.selectOption('weekly');
  await section.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => frequency(id)).toBe('weekly');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-updates-email')).toHaveValue('weekly');
  await section.scrollIntoViewIfNeeded();
  await shot(page, 'settings-track-updates-1280');
  // La zona del navegador queda guardada (sale a su mañana).
  expect(String((await sql('SELECT time_zone FROM track_updates_email_prefs WHERE user_id = ?', [id]))[0]?.time_zone ?? '')).not.toBe('');
});

test('390: la sección de Ajustes sin scroll lateral, en los cinco aspectos', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    await page.goto('/en/app/settings/notifications', { waitUntil: 'networkidle' });
    const select = page.getByTestId('track-updates-email');
    await expect(select).toBeVisible();
    await select.scrollIntoViewIfNeeded();
    expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await shot(page, `settings-track-updates-390-${look}-${scheme}`);
      }
    }
  } finally {
    await ctx.close();
  }
});

test('la baja sin sesión: la página confirma, el clic único apaga y un token de otra baja no sirve', async ({ page, request }) => {
  const id = await me(request);
  // El servidor de los e2e firma con este secreto (playwright.config.ts); los tokens salen de las mismas funciones.
  const before = process.env.NEXTAUTH_SECRET;
  let token = '';
  let briefToken = '';
  try {
    process.env.NEXTAUTH_SECRET = 'e2e-secret';
    token = (await import('../../lib/track-updates-email-unsub')).updatesUnsubscribeToken(id)!;
    briefToken = (await import('../../lib/daily-brief-unsub')).briefUnsubscribeToken(id)!;
  } finally {
    if (before === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = before;
  }
  await sql("INSERT INTO track_updates_email_prefs (user_id, frequency, time_zone, updated_at, email) VALUES (?, 'daily', '', '2026-11-29', 1) ON CONFLICT(user_id) DO UPDATE SET frequency = 'daily', email = 1", [id]);

  // Abrir el link no apaga nada; el botón confirma.
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await page.goto(`/en/email/unsubscribe?t=${encodeURIComponent(token)}`, { waitUntil: 'networkidle' });
    const card = page.getByTestId('email-unsubscribe');
    await expect(card).toContainText('the Track updates summary email');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, `unsubscribe-track-updates-${width}`);
  }
  expect(await byEmail(id)).toBe(true);
  await page.getByTestId('email-unsubscribe').getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(page.getByRole('status')).toContainText('the Track updates summary email');
  expect(await byEmail(id)).toBe(false);
  // Solo el email: el resumen sigue en la bandeja de Track.
  expect(await frequency(id)).toBe('daily');

  // Clic único (RFC 8058): con la firma cambiada o con el token del resumen del día, nada.
  await sql("UPDATE track_updates_email_prefs SET frequency = 'weekly', email = 1 WHERE user_id = ?", [id]);
  const oneClick = (t: string) => request.post(`/api/track-updates-email/unsubscribe?t=${encodeURIComponent(t)}`, { form: { 'List-Unsubscribe': 'One-Click' } });
  // Firma con un carácter cambiado (siempre distinto del real).
  expect((await oneClick(`${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`)).status()).toBe(400);
  expect((await oneClick(briefToken)).status()).toBe(400);
  expect(await byEmail(id)).toBe(true);
  expect((await oneClick(token)).ok()).toBe(true);
  expect(await byEmail(id)).toBe(false);
  expect(await frequency(id)).toBe('weekly');
});
