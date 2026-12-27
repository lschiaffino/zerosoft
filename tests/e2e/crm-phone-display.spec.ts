import { expect, test } from '@playwright/test';

/**
 * Teléfonos de otros países en el CRM: un número de España guardado como
 * "+34 número" (como lo deja el import) se ve con los grupos de España, igual
 * que en Lines e Inbox, en el listado y en la ficha; uno de un país sin formato
 * propio queda con los grupos que escribió la persona. Números inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test('teléfonos de España y Perú bien agrupados en el listado y la ficha', async ({ page, request }) => {
  const last = `Phone ${uid()}`;
  const es = await request.post('/api/crm/contacts', { data: { firstName: 'Spain', lastName: last, phone: '+34 600000001' } });
  expect(es.ok()).toBe(true);
  const spain = (await es.json()) as { id: string };
  const pe = await request.post('/api/crm/contacts', { data: { firstName: 'Peru', lastName: last, phone: '+51 900 000 001' } });
  expect(pe.ok()).toBe(true);

  await page.goto(`/en/app/crm/contacts?q=${encodeURIComponent(last)}`);
  const row = (first: string) => page.locator('tbody tr').filter({ hasText: `${first} ${last}` });
  await expect(row('Spain').locator('.card-contact-phone')).toContainText('+34 600 00 00 01');
  await expect(row('Peru').locator('.card-contact-phone')).toContainText('+51 900 000 001');

  await page.goto(`/en/app/crm/contacts/${spain.id}?tab=properties`);
  await expect(page.getByTestId('record-about').getByText('+34 600 00 00 01')).toBeVisible();
});
