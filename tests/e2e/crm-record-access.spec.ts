import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: editar y borrar aparte de ver (HubSpot View / Edit / Delete). En Ajustes del CRM ›
 * Acceso el admin elige que los members editen solo lo suyo y no borren nada; queda al
 * recargar. El member abre un contacto ajeno: lo ve con todas las propiedades de solo
 * lectura y sin "Borrar" en el menú; el suyo lo edita. La API contesta 403 con lo ajeno.
 * Después la sección y la ficha bloqueada en los cinco aspectos, claro y oscuro, a 1280 y
 * 390, sin scroll lateral. Workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/record-access-shots' : '');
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

test.slow();

test('editar y borrar por nivel: el admin lo elige, el member ve lo ajeno de solo lectura; cinco aspectos', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const ownerEmail = `ra-owner-${tag}@crm-ra-e2e.test`;
  const repEmail = `ra-rep-${tag}@crm-ra-e2e.test`;
  const owner = await personContext(browser, ownerEmail);
  await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'RA', locale: 'en', apps: ['crm'] } }));
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(owner.request.post('/api/teams/invites', { data: { emails: [repEmail], role: 'member' } }));
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [repEmail]))[0]?.token);
  const accept = await personContext(browser, repEmail);
  await ok(accept.request.post('/api/teams/accept', { data: { token } }));
  await accept.close();
  // Sin onboarding hecho, /app lleva al onboarding y la ficha nunca aparece.
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [repEmail]);
  const repId = String((await sql('SELECT id FROM users WHERE email = ?', [repEmail]))[0]?.id);

  const theirs = await ok<{ id: string }>(owner.request.post('/api/crm/contacts', { data: { firstName: 'Ajeno', lastName: tag, email: `theirs-${tag}@crm-ra-e2e.test` } }));
  const mine = await ok<{ id: string }>(owner.request.post('/api/crm/contacts', { data: { firstName: 'Propio', lastName: tag, email: `mine-${tag}@crm-ra-e2e.test`, ownerId: repId } }));

  const errors: string[] = [];
  const page = await owner.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await page.goto('/en/app/crm/settings?tab=access');
  const edit = page.getByTestId('crm-access-edit');
  const del = page.getByTestId('crm-access-delete');
  await expect(edit).toHaveValue('all', NAV);
  await expect(del).toHaveValue('all');
  const savedEdit = page.waitForResponse((r) => r.url().includes('/api/crm/visibility') && r.request().method() === 'PUT');
  await edit.selectOption('mine');
  expect((await savedEdit).ok()).toBe(true);
  const savedDelete = page.waitForResponse((r) => r.url().includes('/api/crm/visibility') && r.request().method() === 'PUT');
  await del.selectOption('none');
  expect((await savedDelete).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('crm-access-edit')).toHaveValue('mine', NAV);
  await expect(page.getByTestId('crm-access-delete')).toHaveValue('none');
  // Con "ven solo lo suyo", "todos" y "del equipo" no se pueden elegir para editar.
  // El radio guarda solo: esperar ese PUT para que no llegue después del que vuelve a "all".
  const savedMine = page.waitForResponse((r) => r.url().includes('/api/crm/visibility') && r.request().method() === 'PUT');
  await page.getByTestId('visibility-mine').check();
  expect((await savedMine).ok()).toBe(true);
  await expect(page.getByTestId('crm-access-edit').locator('option[value="all"]')).toHaveJSProperty('disabled', true);
  await expect(page.getByTestId('crm-access-edit').locator('option[value="team"]')).toHaveJSProperty('disabled', true);
  await ok(owner.request.put('/api/crm/visibility', { data: { visibility: 'all' } }));
  const vis = await ok<{ visibility: string }>(owner.request.get('/api/crm/visibility'));
  expect(vis.visibility).toBe('all');
  await owner.close();

  // El member: lo ajeno de solo lectura y sin Borrar; lo suyo editable.
  const rep = await personContext(browser, repEmail);
  await rep.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const rp = await rep.newPage();
  rp.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await rp.goto(`/en/app/crm/contacts/${theirs.id}`);
  await expect(rp.getByTestId('prop-readonly').first()).toBeVisible(NAV);
  await expect(rp.getByTestId('prop-edit')).toHaveCount(0);
  await rp.getByTestId('record-more').click();
  await expect(rp.getByRole('menu')).toBeVisible();
  await expect(rp.getByTestId('record-more-history')).toBeVisible();
  await expect(rp.getByTestId('record-more-delete')).toHaveCount(0);
  await rp.keyboard.press('Escape');
  await rp.goto(`/en/app/crm/contacts/${mine.id}`);
  await expect(rp.getByTestId('prop-edit').first()).toBeVisible(NAV);
  // La API también: 403 con lo ajeno.
  const denied = await rep.request.patch(`/api/crm/contacts/${theirs.id}`, { data: { jobTitle: 'Nope' } });
  expect(denied.status()).toBe(403);
  expect(((await denied.json()) as { error: string }).error).toBe('edit_not_allowed');
  await rep.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const label = `record-access ${look} ${theme} ${phone ? 390 : 1280}`;
        // Ajustes (owner) y la ficha bloqueada (member).
        for (const who of [ownerEmail, repEmail]) {
          const c = await personContext(browser, who, phone, theme);
          await ok(c.request.put('/api/profile/look', { data: { look } }));
          const p = await c.newPage();
          p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
          const isOwner = who === ownerEmail;
          // A 390 la columna de propiedades no está en Resumen: va en la pestaña "Acerca de".
          await p.goto(isOwner ? '/en/app/crm/settings?tab=access' : `/en/app/crm/contacts/${theirs.id}?tab=properties`, { waitUntil: 'domcontentloaded' });
          await expect(p.locator('html')).toHaveAttribute('data-look', look);
          const box = isOwner ? p.getByTestId('crm-access-write') : p.getByTestId('prop-readonly').first();
          await expect(box).toBeVisible(NAV);
          if (isOwner) await expect(p.getByTestId('crm-access-edit')).toHaveValue('mine');
          await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await settle(p);
          await check(p, `${label} ${isOwner ? 'settings' : 'record'}`, { tap: phone });
          const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow, label).toBeLessThanOrEqual(0);
          if (SHOTS && isOwner) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
          await c.close();
        }
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
