import { expect as baseExpect, test, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * CRM: los eventos de apps (POST /api/v1/crm/timeline-events) también en leads, tickets y registros de objetos
 * propios, como los timeline events de HubSpot, que van en cualquier objeto. Una app escribe con su API key en
 * cada uno; la ficha lo muestra en Actividad con el nombre de la app, sus datos y el link, read-only, mezclado
 * con las notas por fecha, y la casilla del filtro lo esconde. A 1280 y 390, en claro y oscuro, y la ficha del
 * lead en los cinco aspectos. Un workspace propio por test; datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const DESKTOP = { width: 1280, height: 900 };

test.describe.configure({ timeout: 240_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

type Kind = 'lead' | 'ticket' | 'object_record';

async function workspace(browser: Browser, baseURL: string, phone: boolean, theme: 'light' | 'dark') {
  const tag = uid();
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : DESKTOP, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `events-${tag}@crm-app-events-records-e2e.test`, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'App events', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const lead = await ok<{ id: string }>(ctx.request.post('/api/crm/leads', { data: { name: `Lead ${tag}` } }));
  const ticket = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Ticket ${tag}` } }));
  const obj = await ok<{ id: string; slug: string }>(ctx.request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }));
  const rec = await ok<{ id: string }>(ctx.request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `AB-${tag}` } }));
  const key = (await ok<{ key: string }>(ctx.request.post('/api/keys', { data: { name: `events ${tag}`, scopes: ['crm:read', 'crm:write'] } }))).key;
  const records: Record<Kind, { id: string; path: string; ref: Record<string, string> }> = {
    lead: { id: lead.id, path: `/en/app/crm/leads/${lead.id}?tab=activity`, ref: { leadId: lead.id } },
    ticket: { id: ticket.id, path: `/en/app/crm/tickets/${ticket.id}?tab=activity`, ref: { ticketId: ticket.id } },
    object_record: { id: rec.id, path: `/en/app/crm/objects/${obj.slug}/${rec.id}?tab=activity`, ref: { objectRecordId: rec.id } },
  };
  // Un evento por registro, con un dato largo sin espacios que tiene que cortarse y no ensanchar la columna.
  for (const kind of Object.keys(records) as Kind[]) {
    const res = await ctx.request.post('/api/v1/crm/timeline-events', {
      headers: { authorization: `Bearer ${key}` },
      data: {
        objectType: kind,
        recordId: records[kind].id,
        app: 'Fleet',
        eventType: 'service.done',
        title: `Service ${tag} done`,
        body: 'Brakes and tyres checked by the workshop, next visit in six months',
        url: 'https://fleet.example.com/services/77',
        details: [
          { label: 'Workshop', value: 'North' },
          { label: 'Reference', value: `REF-${tag}-AVERYLONGIDENTIFIERWITHOUTSPACESTHATMUSTBREAKANYWHERE0123456789` },
        ],
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    await ok(ctx.request.post('/api/crm/activities', { data: { type: 'note', body: `Plain note ${tag}`, ...records[kind].ref } }));
  }
  return { ctx, tag, records };
}

const panel = (page: Page) => page.getByTestId('record-panel-activity');
const appItems = (page: Page) => panel(page).locator('[data-testid="crm-timeline-item"][data-type="app"]');

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const [name, phone, theme] of [
  ['1280 claro', false, 'light'],
  ['390 oscuro', true, 'dark'],
] as const) {
  test(`a ${name}: el evento de la app sale en la ficha del lead, el ticket y el objeto propio, y el filtro lo esconde`, async ({ browser, baseURL }, info) => {
    const ws = await workspace(browser, baseURL!, phone, theme);
    const page = await ws.ctx.newPage();
    try {
      for (const kind of ['lead', 'ticket', 'object_record'] as const) {
        await page.goto(ws.records[kind].path, { waitUntil: 'networkidle' });
        const ev = appItems(page).filter({ hasText: `Service ${ws.tag} done` });
        await expect(ev).toBeVisible();
        await expect(ev.getByTestId('timeline-app-event-details').locator('dt')).toHaveCount(2);
        await expect(ev.getByTestId('timeline-app-event-link')).toHaveAttribute('href', 'https://fleet.example.com/services/77');
        // Read-only: sin menú de acciones.
        await expect(ev.getByTestId('timeline-item-menu')).toHaveCount(0);
        await expect(panel(page).getByTestId('crm-timeline-item').filter({ hasText: `Plain note ${ws.tag}` })).toBeVisible();
        await noSideScroll(page);
        await settle(page);
        // Tamaño de toque solo con puntero grueso: a 1280 la barra lateral tiene filas de 36px, como en el resto.
        await check(page, `app events ${kind} ${name}`, { tap: phone });
        await page.screenshot({ path: info.outputPath(`${kind}-${phone ? '390' : '1280'}-${theme}.png`), fullPage: true });

        // La casilla del filtro lo esconde y deja la nota; Esc cierra el menú.
        const filter = panel(page).getByTestId('timeline-filter');
        await filter.click();
        const menu = panel(page).getByTestId('timeline-filter-menu');
        const box = (await menu.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(phone ? PHONE.width : DESKTOP.width);
        const apps = menu.getByTestId('timeline-filter-apps');
        await expect(apps).toHaveAttribute('aria-checked', 'true');
        await apps.click();
        await expect(apps).toHaveAttribute('aria-checked', 'false');
        await expect(appItems(page)).toHaveCount(0);
        await expect(panel(page).getByTestId('crm-timeline-item').filter({ hasText: `Plain note ${ws.tag}` })).toBeVisible();
        // Se vuelve a prender (la casilla queda recordada para el resto de las fichas).
        await apps.click();
        await expect(apps).toHaveAttribute('aria-checked', 'true');
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
        await expect(filter).toBeFocused();
        await expect(appItems(page)).toHaveCount(1);
      }
    } finally {
      await ws.ctx.close();
    }
  });
}

test('la ficha del lead con un evento de app en los cinco aspectos', async ({ browser, baseURL }, info) => {
  const ws = await workspace(browser, baseURL!, false, 'light');
  const page = await ws.ctx.newPage();
  try {
    for (const look of LOOKS) {
      await switchLook(page, look);
      await page.goto(ws.records.lead.path, { waitUntil: 'networkidle' });
      await expect(appItems(page).filter({ hasText: `Service ${ws.tag} done` })).toBeVisible();
      await noSideScroll(page);
      await settle(page);
      await check(page, `app events lead ${look}`, { tap: false });
      await page.screenshot({ path: info.outputPath(`lead-${look}.png`), fullPage: true });
    }
  } finally {
    await switchLook(page, 'current').catch(() => {});
    await ws.ctx.close();
  }
});
