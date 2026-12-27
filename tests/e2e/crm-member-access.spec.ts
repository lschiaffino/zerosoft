import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: excepciones por persona a qué ven, editan y borran los members (como los permisos por
 * usuario de HubSpot). Los members ven solo lo suyo; en Ajustes del CRM › Acceso el admin le da a
 * una persona "ve todo" y "no borra nada", y queda al recargar. Esa persona abre un contacto
 * ajeno y lo edita, pero la API no la deja borrarlo; la otra persona sigue sin verlo. Quitar la
 * excepción la saca de la lista. Después la sección en los cinco aspectos, claro y oscuro, a 1280
 * y 390, sin scroll lateral. Workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/member-access-shots' : '');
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

/** Invita, acepta y deja lista a una persona member; devuelve su id. */
async function addMember(browser: Browser, owner: BrowserContext, email: string): Promise<string> {
  await ok(owner.request.post('/api/teams/invites', { data: { emails: [email], role: 'member' } }));
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [email]))[0]?.token);
  const accept = await personContext(browser, email);
  await ok(accept.request.post('/api/teams/accept', { data: { token } }));
  await accept.close();
  // Sin onboarding hecho, /app lleva al onboarding y la ficha nunca aparece.
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [email]);
  return String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0]?.id);
}

const isMembersPut = (r: import('@playwright/test').Response) =>
  r.url().includes('/api/crm/visibility/members') && r.request().method() === 'PUT';

test.slow();

test('excepción por persona: ve todo y no borra; la otra persona sigue igual; cinco aspectos', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const ownerEmail = `ma-owner-${tag}@crm-ma-e2e.test`;
  const aEmail = `ma-a-${tag}@crm-ma-e2e.test`;
  const bEmail = `ma-b-${tag}@crm-ma-e2e.test`;
  const owner = await personContext(browser, ownerEmail);
  await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'MA', locale: 'en', apps: ['crm'] } }));
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const aId = await addMember(browser, owner, aEmail);
  await addMember(browser, owner, bEmail);
  await ok(owner.request.put('/api/crm/visibility', { data: { visibility: 'mine' } }));
  // Un contacto del dueño: los members no lo ven.
  const theirs = await ok<{ id: string }>(owner.request.post('/api/crm/contacts', { data: { firstName: 'Ajeno', lastName: tag, email: `theirs-${tag}@crm-ma-e2e.test` } }));

  const errors: string[] = [];
  const page = await owner.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await page.goto('/en/app/crm/settings?tab=access');
  const section = page.getByTestId('crm-access-people');
  await expect(section).toBeVisible(NAV);
  await expect(page.getByTestId('crm-access-people-empty')).toBeVisible();
  await page.getByTestId('crm-access-person-add').selectOption(aId);
  const row = page.locator(`[data-testid="crm-access-person"][data-person-id="${aId}"]`);
  await expect(row).toBeVisible();
  // Con "ve lo suyo" (el de todos) no se puede elegir editar todo; después de darle "ve todo", sí.
  await expect(row.getByTestId('crm-access-person-edit').locator('option[value="all"]')).toHaveJSProperty('disabled', true);
  const savedVis = page.waitForResponse(isMembersPut);
  await row.getByTestId('crm-access-person-visibility').selectOption('all');
  expect((await savedVis).ok()).toBe(true);
  await expect(row.getByTestId('crm-access-person-edit').locator('option[value="all"]')).toHaveJSProperty('disabled', false);
  const savedDel = page.waitForResponse(isMembersPut);
  await row.getByTestId('crm-access-person-delete').selectOption('none');
  expect((await savedDel).ok()).toBe(true);
  await page.reload();
  const again = page.locator(`[data-testid="crm-access-person"][data-person-id="${aId}"]`);
  await expect(again.getByTestId('crm-access-person-visibility')).toHaveValue('all', NAV);
  await expect(again.getByTestId('crm-access-person-delete')).toHaveValue('none');
  await expect(again.getByTestId('crm-access-person-edit')).toHaveValue('');
  await expect(page.getByTestId('crm-access-person')).toHaveCount(1);

  // A: ve y edita el contacto ajeno, pero no lo borra.
  const a = await personContext(browser, aEmail);
  await a.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const ap = await a.newPage();
  ap.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await ap.goto(`/en/app/crm/contacts/${theirs.id}`);
  await expect(ap.getByTestId('prop-edit').first()).toBeVisible(NAV);
  await ap.getByTestId('record-more').click();
  await expect(ap.getByRole('menu')).toBeVisible();
  await expect(ap.getByTestId('record-more-history')).toBeVisible();
  await expect(ap.getByTestId('record-more-delete')).toHaveCount(0);
  await ap.keyboard.press('Escape');
  const denied = await a.request.delete(`/api/crm/contacts/${theirs.id}`);
  expect(denied.status()).toBe(403);
  expect(((await denied.json()) as { error: string }).error).toBe('delete_not_allowed');
  await a.close();

  // B, sin excepción: sigue sin verlo.
  const b = await personContext(browser, bEmail);
  expect((await b.request.get(`/api/crm/contacts/${theirs.id}`)).status()).toBe(404);
  await b.close();

  // Quitar la excepción la saca de la lista y queda así al recargar.
  const removed = page.waitForResponse((r) => r.url().includes('/api/crm/visibility/members') && r.request().method() === 'DELETE');
  await again.getByTestId('crm-access-person-remove').click();
  expect((await removed).ok()).toBe(true);
  await expect(page.getByTestId('crm-access-person')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('crm-access-people-empty')).toBeVisible(NAV);
  await expect(page.getByTestId('crm-access-person')).toHaveCount(0);
  // Para los aspectos, de nuevo con la excepción.
  await ok(owner.request.put('/api/crm/visibility/members', { data: { personId: aId, visibility: 'all', delete: 'none' } }));
  await owner.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const label = `member-access ${look} ${theme} ${phone ? 390 : 1280}`;
        const c = await personContext(browser, ownerEmail, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        await p.goto('/en/app/crm/settings?tab=access', { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('crm-access-people');
        await expect(box).toBeVisible(NAV);
        await expect(p.getByTestId('crm-access-person')).toHaveCount(1);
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
