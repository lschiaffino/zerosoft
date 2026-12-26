import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM › Registro de auditoría con lo que faltaba contra HubSpot: una edición en masa, una edición
 * de un registro suelto (con link a su ficha), una fusión, un borrado de un registro, las propiedades
 * que cambia un workflow y los cambios de un workflow. Un admin los encuentra en la pestaña
 * Registros (y el borrado en Borrar), y la página se ve bien en los cinco aspectos, claro y oscuro,
 * a 1280 y 390. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Capturas: LOOKS_SHOTS local; en CI quedan en test-results (artefacto del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/audit-records-shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (r.status() === 204 ? {} : await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

/** Un workspace con una edición en masa, una de un registro, una fusión, un borrado, un workflow que cambia propiedades y otro creado y apagado. */
async function seed(browser: Browser, baseURL: string, email: string, tag: string): Promise<string[]> {
  const setup = await contextFor(browser, baseURL, email, false, 'light');
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Audit', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  // Un workflow que completa la ciudad de cada contacto nuevo: sus cambios quedan a nombre del workflow.
  await ok(r.post('/api/crm/workflows', { data: { name: `Fill in the city of every new contact ${tag}`, triggers: [{ type: 'contact_created' }], actions: [{ type: 'update_field', config: { entity: 'contact', field: 'city', value: 'Rosario' } }] } }));
  const ids: string[] = [];
  for (const first of ['Valentina', 'Valentina', 'Bartolomé']) {
    const c = await ok<{ id: string }>(r.post('/api/crm/contacts', { data: { firstName: first, lastName: `Rodríguez-Etcheverry ${tag}`, email: `${first.toLowerCase()}-${ids.length}-${tag}@audit.example` } }));
    ids.push(c.id);
  }
  // Una edición de un registro suelto, como desde la ficha.
  await ok(r.patch(`/api/crm/contacts/${ids[0]}`, { data: { jobTitle: 'Head of Revenue Operations', city: 'Mendoza' } }));
  await ok(r.post('/api/crm/contacts/bulk', { data: { action: 'set_lifecycle', ids, value: 'customer' } }));
  await ok(r.post('/api/crm/contacts/merge', { data: { keepId: ids[0], dropId: ids[1] } }));
  await ok(r.delete(`/api/crm/contacts/${ids[2]}`));
  const wf = await ok<{ id: string }>(r.post('/api/crm/workflows', { data: { name: `Onboarding sequence for new customers ${tag}`, triggers: [{ type: 'contact_created' }], actions: [{ type: 'notify_user', config: {} }] } }));
  await ok(r.post(`/api/crm/workflows/${wf.id}/toggle`, { data: { enabled: false } }));
  await setup.close();
  return ids;
}

test('records tab: bulk edit, merge, single delete and workflow changes', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `audrec-${tag}@crm-audit-records-e2e.test`;
  const ids = await seed(browser, baseURL!, email, tag);
  const c = await contextFor(browser, baseURL!, email, false, 'light');
  const page = await c.newPage();

  await page.goto('/en/app/crm/audit', { waitUntil: 'domcontentloaded' });
  const rows = page.getByTestId('crm-audit-row');
  await expect(rows.first()).toBeVisible({ timeout: 90_000 });
  const actions = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-action')));
  for (const a of ['records.edited', 'records.workflow_edited', 'records.bulk_edited', 'records.merged', 'delete.record', 'settings.workflow_created', 'settings.workflow_disabled']) expect(actions, a).toContain(a);

  // Pestaña Registros: solo ediciones (en masa, sueltas y de workflows) y fusiones.
  await page.getByTestId('crm-audit-tab-records').click();
  // La primera vez la página filtrada se compila (next dev) o carga en frío: más margen que el de un expect.
  await expect(page).toHaveURL(/category=records/, { timeout: 60_000 });
  await expect(page.getByTestId('crm-audit-tab-records')).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => rows.evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-category')))])).toEqual(['records']);
  const bulk = page.locator('[data-testid="crm-audit-row"][data-action="records.bulk_edited"]');
  await expect(bulk).toHaveCount(1);
  await expect(bulk.locator('td.num')).toHaveText('3');
  await expect(page.locator('[data-testid="crm-audit-row"][data-action="records.merged"]')).toHaveCount(1);
  // El workflow cambió la ciudad de los tres contactos nuevos, de a uno.
  await expect(page.locator('[data-testid="crm-audit-row"][data-action="records.workflow_edited"]')).toHaveCount(3);
  // La edición suelta nombra al contacto y lleva a su ficha.
  const edited = page.locator('[data-testid="crm-audit-row"][data-action="records.edited"]');
  await expect(edited).toHaveCount(1);
  await expect(edited).toContainText(tag);
  await edited.getByTestId('crm-audit-record').click();
  await expect(page).toHaveURL(new RegExp(`/app/crm/contacts/${ids[0]}`), { timeout: 60_000 });
  await page.goBack();

  // Borrar: el registro borrado de a uno, con su nombre.
  await page.getByTestId('crm-audit-tab-delete').click();
  await expect(page).toHaveURL(/category=delete/, { timeout: 60_000 });
  await expect(page.getByTestId('crm-audit-tab-delete')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-testid="crm-audit-row"][data-action="delete.record"]')).toContainText(tag);
  await c.close();
});

// Un test por aspecto: si uno falla se sabe cuál.
for (const look of LOOKS) test(`audit log with the new events in the ${look} look, light and dark, 1280 and 390`, async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `audrec-${look}-${tag}@crm-audit-records-e2e.test`;
  await seed(browser, baseURL!, email, tag);

  for (const theme of ['light', 'dark'] as const) {
    for (const phone of [false, true]) {
      const c = await contextFor(browser, baseURL!, email, phone, theme);
      await ok(c.request.put('/api/profile/look', { data: { look } }));
      const p = await c.newPage();
      const label = `audit ${look} ${theme} ${phone ? 390 : 1280}`;
      await p.goto('/en/app/crm/audit?category=records', { waitUntil: 'domcontentloaded' });
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      await expect(p.getByTestId('crm-audit-row').first()).toBeVisible({ timeout: 90_000 });
      await settle(p);
      await check(p, label, { tap: phone });
      const [sw, cw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(sw, `${label}: scroll lateral`).toBeLessThanOrEqual(cw + 1);
      await expect(p.getByTestId('crm-audit-tab-records')).toHaveAttribute('aria-current', 'page');
      if (!phone) {
        // A 1280 la acción larga (los nombres de la fusión) parte en líneas: la tabla entra entera.
        const [tsw, tcw] = await p.getByTestId('crm-audit').evaluate((el) => [el.scrollWidth, el.parentElement!.clientWidth]);
        expect(tsw, `${label}: la tabla se corta a la derecha`).toBeLessThanOrEqual(tcw + 1);
      }
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png`, fullPage: true });

      await p.goto('/en/app/crm/audit', { waitUntil: 'domcontentloaded' });
      await expect(p.getByTestId('crm-audit-row').first()).toBeVisible({ timeout: 90_000 });
      await settle(p);
      await check(p, `${label} all`, { tap: phone });
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}-all.png`, fullPage: true });
      await c.close();
    }
  }
});
