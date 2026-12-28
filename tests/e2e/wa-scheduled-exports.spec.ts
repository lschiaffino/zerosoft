import { expect, test, type Browser, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Exportaciones programadas de Lines e Inbox (lib/chat-exports.ts) como las usa una persona: Ajustes de Lines ›
 * Exportaciones y Ajustes de Inbox. Crear, editar, mandar ahora, borrar con confirmación, Esc cierra, la descarga en el
 * momento, sin scroll lateral a 1280 y 390, y capturas de los cinco aspectos en claro y oscuro (test-results/, que CI
 * sube como artefacto). Cada prueba con su persona (zs_e2e_as), dueña de su workspace.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS ?? 'test-results';
const shot = (p: Page, name: string) => p.screenshot({ path: `${SHOTS}/wa-scheduled-exports/${name}.png`, fullPage: true });

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function person(browser: Browser, opts: { width?: number; scheme?: 'light' | 'dark'; look?: string } = {}) {
  const baseURL = test.info().project.use.baseURL as string;
  const width = opts.width ?? 1280;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 }, colorScheme: opts.scheme ?? 'light' });
  const email = `exports-${uid()}@${uid()}.exports-e2e.test`;
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL },
    { name: 'zs_theme', value: opts.scheme ?? 'light', url: baseURL },
  ]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Exports', locale: 'en', apps: ['groups', 'inbox'] } });
  expect(onb.ok(), await onb.text()).toBe(true);
  if (opts.look) {
    const [row] = await sql('SELECT id FROM users WHERE email = ?', [email]);
    await sql('UPDATE users SET ui_look = ? WHERE id = ?', [opts.look, String(row.id)]);
    await ctx.addCookies([{ name: 'zs_look', value: opts.look, url: baseURL }]);
  }
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return { ctx, page, errors };
}

async function noSideScroll(page: Page) {
  const wide = await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth
      ? []
      : [...document.querySelectorAll<HTMLElement>('body *')]
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && el.getBoundingClientRect().width > 0)
          .slice(0, 8)
          .map((el) => `${el.tagName}.${String(el.className).slice(0, 60)} ${Math.round(el.getBoundingClientRect().right)}`),
  );
  expect(wide).toEqual([]);
}

for (const width of [1280, 390]) {
  test(`Lines: crear, editar, mandar y borrar una exportación programada (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const { ctx, page, errors } = await person(browser, { width });
    try {
      await page.goto('/en/app/lines/settings?tab=exports', { waitUntil: 'networkidle' });
      const panel = page.getByTestId('exports-panel');
      await expect(panel.getByTestId('exports-empty')).toBeVisible({ timeout: 60_000 });
      await expect(panel.getByTestId('export-download')).toHaveCount(3);
      await expect(panel.locator('[data-testid="export-download"][data-kind="tasks"]')).toHaveAttribute('href', '/api/groups/export?type=tasks');
      await noSideScroll(page);
      await shot(page, `lines-empty-${width}`);

      // Nueva: tickets cada semana, el lunes; quien la arma ya viene elegida. Esc cierra sin guardar.
      await panel.getByTestId('exports-new').click();
      const form = page.getByRole('dialog');
      await expect(form.getByTestId('export-form')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(form).toBeHidden();
      await expect(panel.getByTestId('exports-empty')).toBeVisible();

      await panel.getByTestId('exports-new').click();
      await form.getByTestId('export-kind').selectOption('tickets');
      await form.getByTestId('export-freq').selectOption('weekly');
      await form.getByTestId('export-weekday').selectOption('1');
      await form.getByTestId('export-time').fill('09:30');
      await expect(form.getByTestId('export-recipient')).toHaveCount(1);
      await expect(form.getByTestId('export-recipient')).toBeChecked();
      await noSideScroll(page);
      await shot(page, `lines-form-${width}`);
      // Sin nadie elegido no se guarda y lo dice.
      await form.getByTestId('export-recipient').uncheck();
      await form.getByTestId('export-save').click();
      await expect(form.getByTestId('export-form-error')).toBeVisible();
      await form.getByTestId('export-recipient').check();
      await form.getByTestId('export-save').click();
      await expect(form).toBeHidden();
      const row = panel.getByTestId('export-row');
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute('data-kind', 'tickets');
      await expect(row).toHaveAttribute('data-freq', 'weekly');
      await expect(row).toHaveAttribute('data-status', 'none');

      // Editar: tareas, el día 5 de cada mes.
      await row.getByTestId('export-edit').click();
      await expect(form.getByTestId('export-kind')).toHaveValue('tickets');
      await form.getByTestId('export-kind').selectOption('tasks');
      await form.getByTestId('export-freq').selectOption('monthly');
      await form.getByTestId('export-day').selectOption('5');
      // Enter en un campo de texto guarda (el formulario del diálogo).
      await form.getByTestId('export-time').press('Enter');
      await expect(form).toBeHidden();
      await expect(row).toHaveAttribute('data-kind', 'tasks');
      await expect(row).toHaveAttribute('data-freq', 'monthly');

      // Mandar ahora: sale con el CSV y queda dicho en la fila.
      await row.getByTestId('export-send').click();
      await expect(row).toHaveAttribute('data-status', 'sent', { timeout: 30_000 });
      await expect(row.getByTestId('export-last')).toBeVisible();
      await noSideScroll(page);
      await shot(page, `lines-list-${width}`);

      // Se mantiene al recargar.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(panel.getByTestId('export-row')).toHaveAttribute('data-kind', 'tasks');

      // Borrar: con confirmación; cancelar no borra.
      await panel.getByTestId('export-delete').click();
      await expect(page.getByTestId('export-delete-confirm')).toBeVisible();
      await shot(page, `lines-delete-${width}`);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('export-delete-confirm')).toBeHidden();
      await expect(panel.getByTestId('export-row')).toHaveCount(1);
      await panel.getByTestId('export-delete').click();
      await page.getByTestId('export-delete-confirm').click();
      await expect(panel.getByTestId('exports-empty')).toBeVisible();
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test(`Inbox: una exportación de mensajes a la propia persona (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const { ctx, page, errors } = await person(browser, { width });
    try {
      await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
      const section = page.locator('#exports');
      const panel = section.getByTestId('exports-panel');
      await expect(panel.getByTestId('exports-empty')).toBeVisible({ timeout: 60_000 });
      await expect(panel.locator('[data-testid="export-download"][data-kind="messages"]')).toHaveAttribute('href', '/api/inbox/export?type=messages&days=7');
      await panel.getByTestId('exports-new').click();
      const form = page.getByRole('dialog');
      // Inbox: chats o mensajes, y sin elegir a quién (va a la persona).
      await expect(form.getByTestId('export-kind').locator('option')).toHaveCount(2);
      await expect(form.getByTestId('export-recipient')).toHaveCount(0);
      await form.getByTestId('export-kind').selectOption('messages');
      await form.getByTestId('export-freq').selectOption('daily');
      await form.getByTestId('export-time').fill('07:00');
      await shot(page, `inbox-form-${width}`);
      await form.getByTestId('export-save').click();
      await expect(form).toBeHidden();
      const row = panel.getByTestId('export-row');
      await expect(row).toHaveAttribute('data-kind', 'messages');
      await expect(row).toHaveAttribute('data-freq', 'daily');
      await row.getByTestId('export-send').click();
      await expect(row).toHaveAttribute('data-status', 'sent', { timeout: 30_000 });
      await section.scrollIntoViewIfNeeded();
      await noSideScroll(page);
      await shot(page, `inbox-list-${width}`);
      // La descarga responde con un CSV.
      const csv = await page.request.get('/api/inbox/export?type=chats');
      expect(csv.ok()).toBe(true);
      expect(csv.headers()['content-type']).toContain('text/csv');
      await panel.getByTestId('export-delete').click();
      await page.getByTestId('export-delete-confirm').click();
      await expect(panel.getByTestId('exports-empty')).toBeVisible();
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('Lines › Exportaciones en los cinco aspectos, claro y oscuro, a 1280 y 390 (capturas)', async ({ browser }) => {
  test.setTimeout(600_000);
  for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      for (const width of [1280, 390]) {
        const { ctx, page, errors } = await person(browser, { width, scheme, look });
        try {
          const made = await page.request.post('/api/groups/exports', {
            data: { kind: 'chats', freq: 'weekly', weekday: 1, time: '09:00', timezone: 'UTC', recipients: [] },
          });
          // Sin destinatarios no se guarda: se arma desde la pantalla, como una persona.
          expect(made.status()).toBe(400);
          await page.goto('/en/app/lines/settings?tab=exports', { waitUntil: 'networkidle' });
          const panel = page.getByTestId('exports-panel');
          await panel.getByTestId('exports-new').click({ timeout: 60_000 });
          await page.getByRole('dialog').getByTestId('export-save').click();
          await expect(panel.getByTestId('export-row')).toHaveCount(1);
          await noSideScroll(page);
          await shot(page, `look-${look}-${scheme}-${width}`);
          expect(errors, errors.join('\n')).toEqual([]);
        } finally {
          await ctx.close();
        }
      }
    }
  }
});
