import { expect as baseExpect, test, type Browser, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * CRM: las notas con formato (negrita, listas, links) también en leads, tickets y objetos propios, como en HubSpot.
 * Antes solo las fichas de contactos, empresas y deals tenían el editor; en las demás la nota era texto plano.
 * Un workspace propio por test; nombres inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

test.describe.configure({ timeout: 180_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<{ ok(): boolean; text(): Promise<string>; json(): Promise<unknown> }>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

type Kind = 'lead' | 'ticket' | 'object';

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `${label}-${tag}@crm-rich-notes-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Rich notes ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const lead = await ok<{ id: string }>(ctx.request.post('/api/crm/leads', { data: { name: `Lead ${tag}` } }));
  const ticket = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Ticket ${tag}` } }));
  const obj = await ok<{ id: string; slug: string }>(ctx.request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }));
  const rec = await ok<{ id: string }>(ctx.request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `AB-${tag}` } }));
  const records: Record<Kind, { path: string; ref: Record<string, string> }> = {
    lead: { path: `/en/app/crm/leads/${lead.id}?tab=activity`, ref: { leadId: lead.id } },
    ticket: { path: `/en/app/crm/tickets/${ticket.id}?tab=activity`, ref: { ticketId: ticket.id } },
    object: { path: `/en/app/crm/objects/${obj.slug}/${rec.id}?tab=activity`, ref: { objectRecordId: rec.id } },
  };
  return { ctx, tag, records };
}

const panel = (page: Page) => page.getByTestId('record-panel-activity');

for (const kind of ['lead', 'ticket', 'object'] as const) {
  test(`${kind}: la nota se escribe con negrita y lista, se guarda con formato y una nota vieja se edita con el mismo editor`, async ({ browser, baseURL }) => {
    const ws = await workspace(browser, baseURL!, kind);
    const page = await ws.ctx.newPage();
    try {
      const { path, ref } = ws.records[kind];
      // Una nota de antes, en texto plano, con asteriscos que no son formato.
      const old = await ok<{ id: string }>(ws.ctx.request.post('/api/crm/activities', { data: { type: 'note', body: `Old plain ${ws.tag}: 2 * 3 * 4`, ...ref } }));

      await page.goto(path, { waitUntil: 'networkidle' });
      await panel(page).getByTestId('timeline-tab-note').click();
      await panel(page).getByTestId('timeline-create-note').click();
      const composer = panel(page).getByTestId('timeline-composer');
      const editor = composer.getByTestId('timeline-note-editor');
      await expect(editor).toBeFocused();
      const bar = composer.getByTestId('rte-fixed-toolbar');
      await expect(bar).toBeVisible();
      await editor.pressSequentially(`Kickoff ${ws.tag} `);
      await bar.locator('[data-format="bold"]').click();
      await editor.pressSequentially('agreed');
      await bar.locator('[data-format="bold"]').click();
      await editor.press('Enter');
      await bar.locator('[data-format="slash.bullet"]').click();
      await editor.pressSequentially('first item');
      await editor.press('Enter');
      await editor.pressSequentially('second item');
      const posted = page.waitForResponse((r) => r.url().endsWith('/api/crm/activities') && r.request().method() === 'POST');
      await composer.getByRole('button', { name: 'Save note' }).click();
      const res = await posted;
      expect(res.status()).toBe(201);
      const saved = (await res.json()) as { id: string; body: string; body_format: string };
      expect(saved.body_format).toBe('md');
      expect(saved.body).toContain('**agreed**');
      expect(saved.body).toMatch(/^- first item$/m);
      await expect(composer).toHaveCount(0);

      const card = panel(page).getByTestId('crm-timeline-item').filter({ hasText: `Kickoff ${ws.tag}` });
      const body = card.getByTestId('timeline-item-body');
      await expect(body.locator('strong')).toHaveText('agreed');
      await expect(body.locator('ul > li')).toHaveCount(2);
      // Sigue así al recargar.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(panel(page).getByTestId('crm-timeline-item').filter({ hasText: `Kickoff ${ws.tag}` }).getByTestId('timeline-item-body').locator('strong')).toHaveText('agreed');

      // La nota vieja se lee igual (los asteriscos no se vuelven cursiva) y se edita con el editor con formato.
      const oldCard = panel(page).getByTestId('crm-timeline-item').filter({ hasText: `Old plain ${ws.tag}` });
      await expect(oldCard.getByTestId('timeline-item-body')).toContainText('2 * 3 * 4');
      await expect(oldCard.getByTestId('timeline-item-body').locator('em')).toHaveCount(0);
      await oldCard.getByTestId('timeline-item-menu').click();
      await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
      const edit = oldCard.getByTestId('timeline-note-edit');
      await expect(edit).toBeFocused();
      await expect(edit).toContainText('2 * 3 * 4');
      await edit.press('ControlOrMeta+End');
      await edit.pressSequentially(' done');
      const patched = page.waitForResponse((r) => r.url().includes(`/api/crm/activities/${old.id}`) && r.request().method() === 'PATCH');
      await edit.press('ControlOrMeta+Enter');
      expect((await patched).ok()).toBe(true);
      await expect(oldCard.getByTestId('timeline-note-edit')).toHaveCount(0);
      await expect(panel(page).getByTestId('crm-timeline-item').filter({ hasText: `Old plain ${ws.tag}` }).getByTestId('timeline-item-body')).toContainText('2 * 3 * 4 done');
    } finally {
      await ws.ctx.close();
    }
  });
}

test('el editor de notas del ticket en los cinco aspectos a 390: sin scroll lateral y la barra de formato mide 40px', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const ws = await workspace(browser, baseURL!, 'looks', true);
  try {
    const page = await ws.ctx.newPage();
    for (const look of LOOKS) {
      await switchLook(page, look, ws.ctx.request);
      for (const kind of ['ticket', 'lead'] as const) {
        await page.goto(ws.records[kind].path, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await panel(page).getByTestId('timeline-tab-note').click();
        await panel(page).getByTestId('timeline-create-note').click();
        const composer = panel(page).getByTestId('timeline-composer');
        await expect(composer.getByTestId('timeline-note-editor')).toBeVisible();
        const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
        expect(view.scroll, `${look} ${kind}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
        const bar = composer.getByTestId('rte-fixed-toolbar');
        for (const b of await bar.getByRole('button').all()) {
          const box = (await b.boundingBox())!;
          expect(box.height, `${look} ${kind}: un botón de la barra mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
        }
        const save = (await composer.getByRole('button', { name: 'Save note' }).boundingBox())!;
        expect(save.x + save.width, `${look} ${kind}: Guardar se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
      }
    }
  } finally {
    await ws.ctx.close();
  }
});
