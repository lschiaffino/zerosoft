import { expect, test, type Page } from '@playwright/test';

/**
 * CRM: los tickets y los leads borrados van a la papelera (como en HubSpot) y
 * se restauran desde ahí con sus notas y tareas. 390px sin scroll lateral.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };

test.describe.configure({ timeout: 120_000 });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return errors;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
}

/** Borra el registro desde su ficha: menú "Más", la acción de borrar y el nombre para confirmar. */
async function deleteFromRecord(page: Page, path: string, name: string) {
  await page.goto(path, { waitUntil: 'networkidle' });
  await page.getByTestId('record-more').click();
  await page.getByRole('menuitem').last().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill(name);
  const confirm = dialog.locator('.danger-delete').getByRole('button');
  await expect(confirm).toBeEnabled();
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes(path.replace('/en/app', '/api')), NAV), confirm.click()]);
}

for (const kind of ['ticket', 'lead'] as const) {
  test(`${kind}: borrar lo manda a la papelera y restaurar lo devuelve con su nota`, async ({ page }) => {
    const errors = watchErrors(page);
    const tag = uid();
    const name = `Trash ${kind} ${tag}`;
    const base = kind === 'ticket' ? 'tickets' : 'leads';
    const created = (await (await page.request.post(`/api/crm/${base}`, { data: { name } })).json()) as { id: string };
    const note = await page.request.post('/api/crm/activities', {
      data: { type: 'note', subject: `Note ${tag}`, [kind === 'ticket' ? 'ticketId' : 'leadId']: created.id },
    });
    expect(note.ok()).toBe(true);

    await deleteFromRecord(page, `/en/app/crm/${base}/${created.id}`, name);
    await page.waitForURL(new RegExp(`/app/crm/${base}(\\?|$)`), NAV);
    expect((await page.request.get(`/api/crm/${base}/${created.id}`)).status()).toBe(404);

    // Papelera, pestaña de la entidad, buscado por nombre.
    await page.goto(`/en/app/crm/trash?entity=${kind}&q=${encodeURIComponent(tag)}`, { waitUntil: 'networkidle' });
    const row = page.locator(`[data-testid="trash-row"][data-entity="${kind}"]`);
    await expect(row).toHaveCount(1, NAV);
    await row.getByTestId('trash-restore').click();
    await expect(page.getByRole('status')).toBeVisible(NAV);
    await expect(row).toHaveCount(0, NAV);

    // Vuelve con su nota.
    await page.getByRole('status').getByRole('link').click();
    await page.waitForURL(new RegExp(`/app/crm/${base}/${created.id}`), NAV);
    expect((await page.request.get(`/api/crm/${base}/${created.id}`)).ok()).toBe(true);
    // La nota vive en la pestaña Actividades (la vista general solo muestra comunicaciones).
    await page.goto(`/en/app/crm/${base}/${created.id}?tab=activity`, { waitUntil: 'networkidle' });
    await expect(page.locator('[data-testid="crm-timeline-item"][data-type="note"]')).toHaveCount(1, NAV);

    await page.request.delete(`/api/crm/${base}/${created.id}`);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

test('papelera a 390px: pestañas con leads y tickets sin scroll lateral', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const t = (await (await page.request.post('/api/crm/tickets', { data: { name: `Narrow ${uid()}` } })).json()) as { id: string };
  await page.request.delete(`/api/crm/tickets/${t.id}`);
  await page.goto('/en/app/crm/trash?entity=ticket', { waitUntil: 'networkidle' });
  await expect(page.locator('[data-testid="trash-row"][data-entity="ticket"]').first()).toBeVisible(NAV);
  await noHorizontalScroll(page);
});
