import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * CRM: historial de importaciones CSV (como Contactos › Importar en HubSpot).
 * Se importa un CSV chico con una fila mala, la importación aparece en la
 * lista con sus totales, se baja el archivo de errores (la fila original con
 * el motivo) y se deshace: los contactos creados van a la papelera y el que
 * ya existía (actualizado) queda. Workspace propio (la base es compartida).
 * Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser, width = 1280) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: 900 }, acceptDownloads: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `imphist-owner-${uid()}@crm-imphist-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'ImpHist', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function countByEmail(ctx: { request: import('@playwright/test').APIRequestContext }, email: string): Promise<number> {
  const res = await ok<{ rows: Array<{ email: string }> }>(ctx.request.get(`/api/crm/contacts?q=${encodeURIComponent(email)}`));
  return res.rows.filter((r) => r.email === email).length;
}

test('importar con una fila mala, ver el historial, bajar errores y deshacer', async ({ browser }) => {
  const ctx = await ownWorkspace(browser);
  const domain = `imphist-${uid()}.example`;
  try {
    // Un contacto que ya existe: el import lo actualiza y deshacer no lo toca.
    await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Kept', email: `kept@${domain}` } }));

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
    const history = page.getByTestId('crm-import-history');
    await expect(history).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('crm-import-history-empty')).toBeVisible();

    const csv = [
      'Email,First Name,Last Name',
      `kept@${domain},Kept,Again`,
      `ana@${domain},Ana,Uno`,
      `bruno@${domain},Bruno,Dos`,
      'not-an-email,Bad,Row',
    ].join('\n');
    await page.getByTestId('imp-textarea').fill(csv);
    await page.getByTestId('imp-parse').click();
    await page.getByTestId('imp-next').click();
    await page.locator('input[type="radio"][name="imp-mode"]').nth(1).check();
    await page.getByTestId('imp-run').click();
    await expect(page.getByTestId('imp-result')).toBeVisible({ timeout: 30_000 });

    // La importación aparece en la lista sin recargar, con sus totales.
    const row = history.getByTestId('crm-import-row');
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId('crm-import-created')).toHaveText('2');
    await expect(row.getByTestId('crm-import-updated')).toHaveText('1');
    await expect(row.getByTestId('crm-import-errors')).toHaveText('1');
    expect(await countByEmail(ctx, `ana@${domain}`)).toBe(1);

    // Archivo de errores: la fila original y el motivo.
    const [download] = await Promise.all([page.waitForEvent('download'), row.getByTestId('crm-import-download-errors').click()]);
    const text = await readFile((await download.path())!, 'utf8');
    const lines = text.trim().split(/\r?\n/);
    expect(lines[0]).toBe('Email,First Name,Last Name,Row,Status,Reason');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('not-an-email,Bad,Row,4,');

    // Deshacer con confirmación: Esc cancela sin borrar.
    await row.getByTestId('crm-import-undo').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await countByEmail(ctx, `ana@${domain}`)).toBe(1);

    await row.getByTestId('crm-import-undo').click();
    await dialog.getByTestId('confirm-dialog-confirm').click();
    await expect(page.getByTestId('crm-import-history-notice')).toBeVisible();
    await expect(row).toHaveAttribute('data-undone', 'true');
    await expect(row.getByTestId('crm-import-undo')).toHaveCount(0);

    // Los creados se fueron (a la papelera); el actualizado queda.
    expect(await countByEmail(ctx, `ana@${domain}`)).toBe(0);
    expect(await countByEmail(ctx, `bruno@${domain}`)).toBe(0);
    expect(await countByEmail(ctx, `kept@${domain}`)).toBe(1);
    const trash = await ok<{ rows: Array<{ entity: string }> }>(ctx.request.get('/api/crm/trash?entity=contact'));
    expect(trash.rows.filter((r) => r.entity === 'contact').length).toBeGreaterThanOrEqual(2);

    // Sobrevive a la recarga.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('crm-import-row').first()).toHaveAttribute('data-undone', 'true');

    // 390 px: sin scroll lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('crm-import-row').first().scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  } finally {
    await ctx.close();
  }
});
