import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, settle } from './responsive-audit';

/**
 * El resumen de updates (Pulse de Linear) como aviso en la bandeja de Track: va en Other, con el ícono de projects y
 * la línea de qué projects trae; abrirlo lleva a Track › Updates (Para mí) y lo marca leído. En Ajustes › Avisos se
 * elige por dónde llega (bandeja y/o email). A 390 sin scroll lateral; capturas en los cinco aspectos, claro y oscuro.
 * El aviso se siembra en la base (lo arma el tick horario; la lógica está en tests/unit/track-updates-email.test.ts).
 */

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un resumen sin leer de la cuenta demo, en su propio workspace (source_id `<team>:<dueño>@<hasta>`). */
async function seedPulse(): Promise<string> {
  const id = crypto.randomUUID();
  const until = new Date(Date.now() - 60_000).toISOString();
  await sql(
    'INSERT INTO notifications (id, user_id, type, title, body, href, read_at, source_type, source_id, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      id,
      'demo',
      'track_pulse',
      'Pulse: 4 new updates on what you follow',
      'Website relaunch with a long project name, Mobile app, Billing migration and 1 more',
      '/app/track/updates',
      null,
      'track_pulse',
      `:demo@${until}`,
      JSON.stringify({ kind: 'pulse', frequency: 'daily', count: 4, ownerId: 'demo', teamId: null }),
      new Date().toISOString(),
    ],
  );
  return id;
}

const row = (page: Page, id: string) => page.locator(`[data-testid="track-inbox-item"][data-id="${id}"]`);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.beforeEach(async ({ page }) => {
  test.slow();
  await page.addInitScript(() => window.localStorage.removeItem('zs:track-inbox-view'));
});

test('el resumen está en Other, dice de qué projects es y abre Track › Updates', async ({ page }) => {
  const id = await seedPulse();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/track/inbox?tab=other&kind=project', { waitUntil: 'networkidle' });
  const item = row(page, id);
  await expect(item).toBeVisible();
  await expect(item).toHaveAttribute('data-reason', 'pulse');
  await expect(item).toHaveAttribute('data-tab', 'other');
  await expect(item).toHaveAttribute('data-read', 'false');
  // Sin persona: el avatar es el ícono, sin insignia.
  await expect(item.getByTestId('track-inbox-badge')).toHaveCount(0);
  await expect(item.getByTestId('track-inbox-reason')).not.toBeEmpty();
  await shot(page, 'track-pulse-inbox-1280');

  await item.locator('.track-inbox-link').click();
  await expect(page).toHaveURL(/\/en\/app\/track\/updates$/);
  await expect(page.getByTestId('tp-pulse-tab-for_me')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(async () => (await sql('SELECT read_at FROM notifications WHERE id = ?', [id]))[0]?.read_at ?? null).not.toBeNull();
});

test('390: la fila del resumen sin scroll lateral en los cinco aspectos, claro y oscuro; Enter la abre', async ({ browser, baseURL }) => {
  const id = await seedPulse();
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    await page.addInitScript(() => window.localStorage.removeItem('zs:track-inbox-view'));
    await page.goto('/en/app/track/inbox?tab=other&kind=project', { waitUntil: 'networkidle' });
    const item = row(page, id);
    await expect(item).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        expect(await noSideScroll(page)).toBe(true);
        // El texto largo no se sale de la fila.
        const box = (await item.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width + 1);
        await shot(page, `track-pulse-inbox-390-${look}-${scheme}`);
      }
    }
    await item.locator('.track-inbox-link').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/en\/app\/track\/updates$/);
  } finally {
    await ctx.close();
  }
});

test('Ajustes › Avisos: se elige si llega a la bandeja y por email', async ({ page, request }) => {
  expect((await request.get('/api/track-updates-email')).ok()).toBe(true);
  // Sin frecuencia por defecto en el workspace y sin una propia.
  expect((await request.put('/api/track/pulse-default', { data: { frequency: 'off' } })).ok()).toBe(true);
  await sql('DELETE FROM track_updates_email_prefs WHERE user_id = ?', ['demo']);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/settings/notifications', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="notifications-track-updates"]');
  // toBeDisabled no mira el <fieldset> en sí: se mira la casilla de adentro, que hereda el disabled.
  const channels = page.getByTestId('track-updates-channels').getByTestId('track-updates-inbox');
  // Lo del workspace, que está apagado: no se elige por dónde.
  await expect(page.getByTestId('track-updates-email')).toHaveValue('default');
  await expect(channels).toBeDisabled();
  await page.getByTestId('track-updates-email').selectOption('daily');
  await expect(channels).toBeEnabled();
  // Quien nunca eligió arranca solo en la bandeja.
  await expect(page.getByTestId('track-updates-inbox')).toBeChecked();
  await expect(page.getByTestId('track-updates-by-email')).not.toBeChecked();
  await page.getByTestId('track-updates-by-email').check();
  await page.getByTestId('track-updates-inbox').uncheck();
  await section.getByRole('button', { name: 'Save' }).click();
  const prefs = async () => {
    const r = (await sql('SELECT frequency, inbox, email FROM track_updates_email_prefs WHERE user_id = ?', ['demo']))[0];
    return r ? `${r.frequency}|${Number(r.inbox)}|${Number(r.email)}` : '';
  };
  await expect.poll(prefs).toBe('daily|0|1');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-updates-inbox')).not.toBeChecked();
  await expect(page.getByTestId('track-updates-by-email')).toBeChecked();
  await section.scrollIntoViewIfNeeded();
  await shot(page, 'settings-track-pulse-channels-1280');
  // Lo deja como estaba (otros specs miran la frecuencia de la cuenta demo).
  await sql('DELETE FROM track_updates_email_prefs WHERE user_id = ?', ['demo']);
});

test('Track › Ajustes › Avisos: un admin elige el resumen por defecto del workspace y la persona lo ve en sus ajustes', async ({ page, request }) => {
  await sql('DELETE FROM track_updates_email_prefs WHERE user_id = ?', ['demo']);
  expect((await request.put('/api/track/pulse-default', { data: { frequency: 'off' } })).ok()).toBe(true);
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
    const section = page.locator('[data-setting="track-pulse-default"]');
    const select = page.getByTestId('track-pulse-default-frequency');
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue('off');
    await select.selectOption('weekly');
    await section.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => ((await (await request.get('/api/track/pulse-default')).json()) as { frequency: string }).frequency)
      .toBe('weekly');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('track-pulse-default-frequency')).toHaveValue('weekly');
    await section.scrollIntoViewIfNeeded();
    await shot(page, 'track-pulse-default-1280');
    // El link lleva a los ajustes propios, que siguen lo del workspace y dejan elegir dónde llega. Se ve como link
    // (subrayado) dentro de la ayuda gris.
    const own = page.getByTestId('track-pulse-default-own-link');
    await expect(own).toHaveCSS('text-decoration-line', 'underline');
    await own.click();
    await expect(page).toHaveURL(/\/en\/app\/settings\/notifications/);
    await expect(page.getByTestId('track-updates-email')).toHaveValue('default');
    await expect(page.getByTestId('track-updates-channels').getByTestId('track-updates-inbox')).toBeEnabled();

    // 390: sin scroll lateral en los cinco aspectos, claro y oscuro.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
    await page.getByTestId('track-pulse-default-frequency').scrollIntoViewIfNeeded();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        expect(await noSideScroll(page)).toBe(true);
        await shot(page, `track-pulse-default-390-${look}-${scheme}`);
      }
    }
  } finally {
    await request.put('/api/track/pulse-default', { data: { frequency: 'off' } });
  }
});
