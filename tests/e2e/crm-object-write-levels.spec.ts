import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: nivel de edición y borrado por objeto (como los permisos por objeto de HubSpot). En
 * Ajustes del CRM › Acceso › Por objeto el admin deja que los members editen solo sus deals,
 * mientras los contactos siguen con el nivel de todos; queda al recargar. El member abre un
 * deal ajeno y lo ve de solo lectura, pero un contacto ajeno lo edita; la API contesta 403
 * con el deal. Después la sección en los cinco aspectos, claro y oscuro, a 1280 y 390, sin
 * scroll lateral. Workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/object-write-levels-shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function personContext(browser: Browser, email: string, phone = false, theme: 'light' | 'dark' = 'light'): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

const isAccessPut = (r: import('@playwright/test').Response) => r.url().includes('/api/crm/visibility') && r.request().method() === 'PUT';

test.slow();

test('nivel por objeto: deals solo los propios, contactos todos; cinco aspectos', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const ownerEmail = `ow-owner-${tag}@crm-ow-e2e.test`;
  const repEmail = `ow-rep-${tag}@crm-ow-e2e.test`;
  const owner = await personContext(browser, ownerEmail);
  await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'OW', locale: 'en', apps: ['crm'] } }));
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(owner.request.post('/api/teams/invites', { data: { emails: [repEmail], role: 'member' } }));
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [repEmail]))[0]?.token);
  const accept = await personContext(browser, repEmail);
  await ok(accept.request.post('/api/teams/accept', { data: { token } }));
  await accept.close();
  // Sin onboarding hecho, /app lleva al onboarding y la ficha nunca aparece.
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [repEmail]);

  const contact = await ok<{ id: string }>(owner.request.post('/api/crm/contacts', { data: { firstName: 'Ajeno', lastName: tag, email: `c-${tag}@crm-ow-e2e.test` } }));
  const pipeline = await ok<{ id: string }>(owner.request.post('/api/crm/pipelines', { data: { name: `OW ${tag}` } }));
  const stage = await ok<{ id: string }>(owner.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Open' } }));
  const deal = await ok<{ id: string }>(owner.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id, amount: 100 } }));

  const errors: string[] = [];
  const page = await owner.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await page.goto('/en/app/crm/settings?tab=access');
  const dealRow = page.getByTestId('crm-access-object').and(page.locator('[data-entity="deal"]'));
  const dealEdit = dealRow.getByTestId('crm-access-object-edit');
  await expect(dealEdit).toHaveValue('', NAV);
  await expect(page.getByTestId('crm-access-object')).toHaveCount(5);
  const saved = page.waitForResponse(isAccessPut);
  await dealEdit.selectOption('mine');
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('crm-access-object').and(page.locator('[data-entity="deal"]')).getByTestId('crm-access-object-edit')).toHaveValue('mine', NAV);
  // Los demás objetos siguen con el de todos.
  await expect(page.getByTestId('crm-access-object').and(page.locator('[data-entity="contact"]')).getByTestId('crm-access-object-edit')).toHaveValue('');
  // Un objeto nunca pasa de lo que ven: con "solo lo suyo", "todos" no se elige.
  const savedMine = page.waitForResponse(isAccessPut);
  await page.getByTestId('visibility-mine').check();
  expect((await savedMine).ok()).toBe(true);
  await expect(dealRow.getByTestId('crm-access-object-edit').locator('option[value="all"]')).toHaveJSProperty('disabled', true);
  await ok(owner.request.put('/api/crm/visibility', { data: { visibility: 'all' } }));
  const access = await ok<{ objects: Record<string, { edit: string | null }> }>(owner.request.get('/api/crm/visibility'));
  expect(access.objects.deal?.edit).toBe('mine');
  await owner.close();

  // El member: el deal ajeno de solo lectura; el contacto ajeno, editable.
  const rep = await personContext(browser, repEmail);
  await rep.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const rp = await rep.newPage();
  rp.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await rp.goto(`/en/app/crm/deals/${deal.id}`);
  await expect(rp.getByTestId('prop-readonly').first()).toBeVisible(NAV);
  await expect(rp.getByTestId('prop-edit')).toHaveCount(0);
  await rp.goto(`/en/app/crm/contacts/${contact.id}`);
  await expect(rp.getByTestId('prop-edit').first()).toBeVisible(NAV);
  const denied = await rep.request.patch(`/api/crm/deals/${deal.id}`, { data: { name: 'Nope' } });
  expect(denied.status()).toBe(403);
  expect(((await denied.json()) as { error: string }).error).toBe('edit_not_allowed');
  expect((await rep.request.patch(`/api/crm/contacts/${contact.id}`, { data: { jobTitle: 'Ok' } })).ok()).toBe(true);
  await rep.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const label = `object-write-levels ${look} ${theme} ${phone ? 390 : 1280}`;
        const c = await personContext(browser, ownerEmail, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        await p.goto('about:blank');
        await p.goto('/en/app/crm/settings?tab=access', { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('crm-access-objects');
        await expect(box).toBeVisible(NAV);
        await expect(p.getByTestId('crm-access-object').and(p.locator('[data-entity="deal"]')).getByTestId('crm-access-object-edit')).toHaveValue('mine');
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, label).toBeLessThanOrEqual(0);
        if (SHOTS) await box.screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
