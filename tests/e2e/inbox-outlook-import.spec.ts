import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox: todo el correo de una cuenta de Outlook, como con Gmail, contra el Graph simulado (MS_GRAPH_FAKE=1 con
 * INBOX_FAKE_HISTORY=1: correo viejo en Archivo y uno en Eliminados). Conectar deja la importación en marcha; con
 * Ajustes abierto avanza, el correo viejo queda en Archivados (no lo de Eliminados) y después se puede volver a
 * correr sin duplicar. La sección se mira en los cinco aspectos, claro y oscuro, en 1280 y 390, sin scroll lateral.
 * Con OUTLOOK_SHOTS=<carpeta> guarda las capturas. Datos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `oli-${uid()}@${uid()}.outlook-e2e.test`, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Outlook', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage() };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(target: Page | Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.OUTLOOK_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

/** Conecta el Outlook simulado desde Ajustes (ida y vuelta de OAuth simulada). */
async function connectOutlook(page: Page) {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const card = page.getByTestId('inbox-outlook-card');
  await card.getByTestId('inbox-outlook-connect').click();
  await page.waitForURL(/[?&]outlook=connected/, { timeout: 60_000 });
  await expect(page.getByTestId('inbox-outlook-result')).toHaveAttribute('data-result', 'connected', { timeout: 30_000 });
}

/** La fila de un hilo de Outlook (punto de Outlook) con ese nombre de contacto (dato del buzón simulado). */
const outlookRow = (page: Page, name: string) => page.locator('.ib-item', { has: page.locator('[data-ch="outlook"]') }).filter({ hasText: name }).first();

test('Outlook: conectar trae todo el correo viejo a Archivados, sin lo de Eliminados, y se puede volver a correr sin duplicar (1280)', async ({ browser }) => {
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await connectOutlook(page);
  // La importación arrancó sola al conectar; con Ajustes abierto avanza de a pasos hasta terminar.
  const jobs = page.getByTestId('inbox-import-job').and(page.locator('[data-kind="outlook"]'));
  await expect(jobs).toHaveCount(1, { timeout: 30_000 });
  await expect(jobs.first()).toHaveAttribute('data-status', 'done', { timeout: 120_000 });
  await jobs.first().scrollIntoViewIfNeeded();
  await shot(page.locator('[data-setting="inbox-import"]'), 'import-done-1280');
  // Con la importación terminada se puede volver a correr.
  const again = page.getByTestId('inbox-import-outlook');
  await expect(again).toBeEnabled();

  // El correo viejo está en Archivados; lo de Eliminados no.
  await page.goto('/en/app/inbox/v/done', { waitUntil: 'networkidle' });
  await expect(outlookRow(page, 'Contacto Viejo 1')).toBeVisible({ timeout: 30_000 });
  await expect(outlookRow(page, 'Contacto Viejo 12')).toBeVisible();
  await expect(page.locator('.ib-item', { hasText: 'borrado@fake-outlook.test' })).toHaveCount(0);
  const before = await page.locator('.ib-item').filter({ has: page.locator('[data-ch="outlook"]') }).count();

  // Otra vez desde Ajustes: termina sin traer nada repetido.
  await page.goto('/en/app/inbox/settings#import', { waitUntil: 'networkidle' });
  const started = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/inbox/import') && r.status() === 201);
  await page.getByTestId('inbox-import-outlook').click();
  await started;
  await expect(jobs).toHaveCount(2);
  await expect(jobs.first()).toHaveAttribute('data-status', 'done', { timeout: 120_000 });
  await page.goto('/en/app/inbox/v/done', { waitUntil: 'networkidle' });
  await expect(outlookRow(page, 'Contacto Viejo 1')).toBeVisible({ timeout: 30_000 });
  expect(await page.locator('.ib-item').filter({ has: page.locator('[data-ch="outlook"]') }).count()).toBe(before);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('Outlook: la sección de importar en los cinco aspectos, claro y oscuro, en 1280 y 390, sin scroll lateral', async ({ browser }) => {
  test.slow();
  const baseURL = test.info().project.use.baseURL as string;
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await connectOutlook(page);
  const job = page.getByTestId('inbox-import-job').and(page.locator('[data-kind="outlook"]')).first();
  await expect(job).toHaveAttribute('data-status', 'done', { timeout: 120_000 });
  for (const [i, look] of LOOKS.entries()) {
    for (const theme of ['light', 'dark'] as const) {
      const width = (i + (theme === 'dark' ? 1 : 0)) % 2 === 0 ? 1280 : 390;
      await test.step(`${look}/${theme}/${width}`, async () => {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        // Ir a la misma URL con el mismo #import solo mueve el scroll: se sale antes para que cargue con el aspecto y el tema nuevos.
        await page.goto('about:blank');
        await page.goto('/en/app/inbox/settings#import', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const section = page.locator('[data-setting="inbox-import"]');
        await page.getByTestId('inbox-import-outlook').scrollIntoViewIfNeeded();
        await expect(job).toBeVisible();
        await noSideScroll(page);
        await shot(section, `import-${look}-${theme}-${width}`);
      });
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});
