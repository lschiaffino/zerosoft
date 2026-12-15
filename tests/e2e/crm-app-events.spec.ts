import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * CRM: eventos de apps en el timeline (como los timeline events de HubSpot). Una app escribe con una API
 * key (POST /api/v1/crm/timeline-events) en un contacto por su email; la ficha lo muestra con el nombre de
 * la app, sus datos y el link de vuelta, sin menú de acciones (read-only). La casilla "App events" del
 * filtro lo esconde y queda recordada; el menú cierra con Esc. A 1280 y a 390, sin scroll lateral. Datos
 * inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

async function json<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

const panel = (page: Page) => page.getByTestId('record-panel-activity');
const appItems = (page: Page) => panel(page).locator('[data-testid="crm-timeline-item"][data-type="app"]');

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

async function seed(request: APIRequestContext) {
  const tag = uid();
  const email = `apps-${tag}@app-events-e2e.io`;
  const contact = await json<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Ada', lastName: `Events ${tag}`, email } }));
  const note = `Plain note ${tag}`;
  await json(request.post('/api/crm/activities', { data: { type: 'note', body: note, contactId: contact.id } }));
  const key = (await json<{ key: string }>(request.post('/api/keys', { data: { name: `events ${tag}`, scopes: ['crm:read', 'crm:write'] } }))).key;
  const headers = { authorization: `Bearer ${key}` };
  const title = `Invoice ${tag} paid`;
  const res = await request.post('/api/v1/crm/timeline-events', {
    headers,
    data: {
      objectType: 'contact',
      email,
      app: 'Billing',
      eventType: 'invoice.paid',
      title,
      body: 'Paid by card ending in a long reference number that should wrap instead of pushing the column wider than the screen',
      url: 'https://billing.example.com/invoices/1042',
      details: [
        { label: 'Amount', value: 'USD 1,200' },
        { label: 'Reference', value: `REF-${tag}-AVERYLONGIDENTIFIERWITHOUTSPACESTHATMUSTBREAKANYWHERE0123456789` },
      ],
      externalId: `inv-${tag}`,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return { contact, note, title, path: `/en/app/crm/contacts/${contact.id}?tab=activity` };
}

for (const [name, viewport] of [
  ['1280', DESKTOP],
  ['390', PHONE],
] as const) {
  test.describe(`eventos de apps en el timeline a ${name}`, () => {
    test.use({ viewport });

    test('se ven con la app, los datos y el link, y la casilla del filtro los esconde', async ({ page, request }) => {
      test.setTimeout(180_000);
      const s = await seed(request);
      await page.goto(s.path, { waitUntil: 'networkidle' });
      const ev = appItems(page).filter({ hasText: s.title });
      await expect(ev).toBeVisible();
      await expect(ev.getByTestId('timeline-app-event-details').locator('dt')).toHaveCount(2);
      const link = ev.getByTestId('timeline-app-event-link');
      await expect(link).toHaveAttribute('href', 'https://billing.example.com/invoices/1042');
      await expect(link).toHaveAttribute('target', '_blank');
      // Read-only: sin menú de acciones.
      await expect(ev.getByTestId('timeline-item-menu')).toHaveCount(0);
      await noSideScroll(page);

      // Contraer y expandir con el título.
      const toggle = ev.getByTestId('timeline-item-toggle');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(ev.getByTestId('timeline-app-event-body')).toHaveCount(0);
      await toggle.click();
      await expect(ev.getByTestId('timeline-app-event-body')).toBeVisible();

      // Solo en Toda la actividad: la pestaña Notas no lo muestra.
      await panel(page).getByTestId('timeline-tab-note').click();
      await expect(appItems(page)).toHaveCount(0);
      await panel(page).getByTestId('timeline-tab-all').click();

      const filter = panel(page).getByTestId('timeline-filter');
      await filter.click();
      const menu = panel(page).getByTestId('timeline-filter-menu');
      await expect(menu).toBeVisible();
      const box = (await menu.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      const check = menu.getByTestId('timeline-filter-apps');
      await expect(check).toHaveAttribute('aria-checked', 'true');
      await check.click();
      await expect(check).toHaveAttribute('aria-checked', 'false');
      await expect(appItems(page)).toHaveCount(0);
      await expect(panel(page).getByTestId('crm-timeline-item').filter({ hasText: s.note })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(filter).toBeFocused();

      // Queda recordado al volver; se prende de nuevo desde el mismo menú, que también cierra con un clic afuera.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(panel(page).getByTestId('crm-timeline-item').filter({ hasText: s.note })).toBeVisible();
      await expect(appItems(page)).toHaveCount(0);
      await filter.click();
      await menu.getByTestId('timeline-filter-apps').click();
      await page.mouse.click(5, viewport.height - 5);
      await expect(menu).toHaveCount(0);
      await expect(appItems(page).filter({ hasText: s.title })).toBeVisible();
      await noSideScroll(page);
    });
  });
}
