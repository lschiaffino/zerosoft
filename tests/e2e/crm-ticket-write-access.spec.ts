import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: los niveles de editar y borrar de Ajustes › Acceso también valen para tickets. Los
 * members editan solo lo suyo y no borran nada: el member abre un ticket ajeno con todas las
 * propiedades de solo lectura y sin el menú de Borrar, y la API contesta 403 (el GET dice qué
 * puede, que es lo que usa la vista previa); su propio ticket lo edita. Después la ficha bloqueada en
 * los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll lateral. Workspace propio; datos
 * inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/ticket-write-shots' : '');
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

test('tickets: el member ve lo ajeno de solo lectura y sin Borrar; cinco aspectos', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const ownerEmail = `tw-owner-${tag}@crm-tw-e2e.test`;
  const repEmail = `tw-rep-${tag}@crm-tw-e2e.test`;
  const owner = await personContext(browser, ownerEmail);
  await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'TW', locale: 'en', apps: ['crm'] } }));
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(owner.request.post('/api/teams/invites', { data: { emails: [repEmail], role: 'member' } }));
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [repEmail]))[0]?.token);
  const accept = await personContext(browser, repEmail);
  await ok(accept.request.post('/api/teams/accept', { data: { token } }));
  await accept.close();
  // Sin onboarding hecho, /app lleva al onboarding y la ficha nunca aparece.
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [repEmail]);
  const repId = String((await sql('SELECT id FROM users WHERE email = ?', [repEmail]))[0]?.id);

  const theirs = await ok<{ id: string }>(owner.request.post('/api/crm/tickets', { data: { name: `Ajeno ${tag}` } }));
  const mine = await ok<{ id: string }>(owner.request.post('/api/crm/tickets', { data: { name: `Propio ${tag}`, ownerId: repId } }));
  await ok(owner.request.put('/api/crm/visibility', { data: { edit: 'mine', delete: 'none' } }));
  await owner.close();

  const errors: string[] = [];
  const rep = await personContext(browser, repEmail);
  await rep.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const rp = await rep.newPage();
  rp.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await rp.goto(`/en/app/crm/tickets/${theirs.id}`);
  await expect(rp.getByTestId('prop-readonly').first()).toBeVisible(NAV);
  await expect(rp.getByTestId('prop-edit')).toHaveCount(0);
  await expect(rp.getByTestId('record-more')).toHaveCount(0);
  // Su ticket: editable y con Borrar fuera del menú (no borra nada).
  await rp.goto(`/en/app/crm/tickets/${mine.id}`);
  await expect(rp.getByTestId('prop-edit').first()).toBeVisible(NAV);
  await expect(rp.getByTestId('record-more')).toHaveCount(0);

  // La API: 403 con lo ajeno, el GET dice qué puede.
  const denied = await rep.request.patch(`/api/crm/tickets/${theirs.id}`, { data: { name: 'Nope' } });
  expect(denied.status()).toBe(403);
  expect(((await denied.json()) as { error: string }).error).toBe('edit_not_allowed');
  const del = await rep.request.delete(`/api/crm/tickets/${mine.id}`);
  expect(del.status()).toBe(403);
  const got = await ok<{ access: { edit: boolean; delete: boolean } }>(rep.request.get(`/api/crm/tickets/${theirs.id}`));
  expect(got.access).toEqual({ edit: false, delete: false });
  await rep.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const label = `ticket-write ${look} ${theme} ${phone ? 390 : 1280}`;
        const c = await personContext(browser, repEmail, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        // A 390 la columna de propiedades no está en Resumen: va en la pestaña de propiedades.
        await p.goto(`/en/app/crm/tickets/${theirs.id}?tab=properties`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('prop-readonly').first();
        await expect(box).toBeVisible(NAV);
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, label).toBeLessThanOrEqual(0);
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
