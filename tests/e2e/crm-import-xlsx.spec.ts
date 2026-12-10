import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { buildXlsx } from '../../lib/crm-xlsx-fixture';

/**
 * CRM: importar un archivo de Excel (.xlsx) con el mismo asistente que el CSV, como en HubSpot. El libro tiene
 * dos hojas; se elige la de contactos, el mapeo se sugiere solo (también los campos propios por su etiqueta),
 * y las fechas, números y booleanos de Excel llegan bien: la fecha no se corre aunque el navegador esté en
 * otra zona horaria. La importación queda en el historial con el nombre del archivo y se puede deshacer
 * como cualquier otra. Un .xls viejo da un mensaje claro. Workspace propio (la base es compartida). Datos
 * inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser) {
  const baseURL = test.info().project.use.baseURL as string;
  // Un navegador al oeste de UTC: una fecha mal convertida caería el día anterior.
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, timezoneId: 'America/Chicago' });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `impxlsx-owner-${uid()}@crm-impxlsx-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'ImpXlsx', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

test('importar contactos desde un .xlsx de dos hojas, con fechas, números y booleanos', async ({ browser }) => {
  const ctx = await ownWorkspace(browser);
  const domain = `impxlsx-${uid()}.example`;
  try {
    await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'renewal_day', label: 'Renewal day', type: 'date' } }));
    await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'seats', label: 'Seats', type: 'number' } }));
    await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'is_partner', label: 'Is partner', type: 'boolean' } }));

    const file = buildXlsx([
      { name: 'Notes', rows: [['Owner', 'Comment'], ['Team', 'Read me first']] },
      {
        name: 'Contacts',
        rows: [
          ['Email', 'First Name', 'Last Name', 'Renewal day', 'Seats', 'Is partner'],
          [`ana@${domain}`, 'Ana', 'Uno', { date: '2026-03-15' }, 12, true],
          [`bruno@${domain}`, 'Bruno', { formula: 'UPPER("dos")', value: 'DOS' }, { date: '2027-01-01' }, { formula: '2*20', value: 40 }, false],
          [null, null, null, null, null, null],
          [`carla@${domain}`, 'Carla', 'Tres', null, null, null],
        ],
        trailingBlankRows: 20,
      },
    ]);

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('crm-import-history')).toHaveAttribute('data-state', 'ready');

    await page.getByTestId('imp-file').setInputFiles({
      name: 'contacts.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: file,
    });
    // Dos hojas: se elige la de contactos.
    const sheet = page.getByTestId('imp-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('option')).toHaveCount(2);
    await sheet.selectOption('1');
    await expect(page.getByTestId('imp-file-name')).toHaveText('contacts.xlsx');
    // Vista previa: tres filas (la vacía y las del final no cuentan), la fecha tal cual en Excel.
    const preview = page.locator('.imp-preview tbody tr');
    await expect(preview).toHaveCount(3);
    await expect(preview.first().locator('td').nth(3)).toHaveText('2026-03-15');

    await page.getByTestId('imp-next').click();
    await expect(page.getByTestId('imp-run')).toBeVisible();
    await page.getByTestId('imp-run').click();
    await expect(page.getByTestId('imp-result')).toBeVisible({ timeout: 30_000 });

    // En el historial con el nombre del archivo, tres creados.
    const row = page.getByTestId('crm-import-row');
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId('crm-import-created')).toHaveText('3');
    await expect(row).toContainText('contacts.xlsx');

    // Los valores llegaron convertidos.
    const found = await ok<{ rows: Array<{ id: string; email: string }> }>(ctx.request.get(`/api/crm/contacts?q=${encodeURIComponent(`@${domain}`)}`));
    const byEmail = new Map(found.rows.map((r) => [r.email, r.id]));
    expect([...byEmail.keys()].sort()).toEqual([`ana@${domain}`, `bruno@${domain}`, `carla@${domain}`]);
    const detail = async (email: string) => {
      const res = await ok<{ contact: { last_name: string | null; custom: string } }>(ctx.request.get(`/api/crm/contacts/${byEmail.get(email)}`));
      return { lastName: res.contact.last_name, custom: JSON.parse(res.contact.custom || '{}') as Record<string, unknown> };
    };
    const ana = await detail(`ana@${domain}`);
    expect(ana.custom).toMatchObject({ renewal_day: '2026-03-15', seats: 12, is_partner: true });
    const bruno = await detail(`bruno@${domain}`);
    expect(bruno.lastName).toBe('DOS');
    expect(bruno.custom).toMatchObject({ renewal_day: '2027-01-01', seats: 40, is_partner: false });

    // Un .xls viejo (binario de Office): mensaje claro, sin vista previa.
    await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
    const cfb = Buffer.alloc(1024);
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(cfb);
    await page.getByTestId('imp-file').setInputFiles({ name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: cfb });
    await expect(page.locator('.imp-body .form-error')).toBeVisible();
    await expect(page.getByTestId('imp-next')).toHaveCount(0);

    // 390 px: sin scroll lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  } finally {
    await ctx.close();
  }
});
