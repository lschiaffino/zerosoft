import { expect, test, type APIResponse, type Browser, type BrowserContext, type Locator } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: seguir un registro (como "Follow" en HubSpot). El owner sigue su
 * contacto por defecto y puede dejar de seguirlo (con el mouse y con el
 * teclado); un compañero lo sigue desde la ficha y recibe el aviso cuando el
 * owner registra una nota; la tabla sigue las filas elegidas. A 1280 y a 390,
 * y la ficha en los cinco aspectos, claro y oscuro: sin scroll lateral ni
 * errores del servidor. Un workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

/**
 * Aprieta el botón Seguir (con `act`) hasta que quede en `want`. El botón llega con el HTML del servidor y ya dice
 * su estado antes de que React lo hidrate: un clic que cae antes no hace nada, y esperar la respuesta del POST
 * dejaba el test colgado hasta el timeout. Se vuelve a apretar solo si no cambió y no hay un guardado en curso
 * (aria-busy), así un clic que sí llegó no se deshace. El botón cambia solo si el servidor respondió bien.
 */
async function pressFollow(toggle: Locator, want: boolean, act: () => Promise<void>) {
  await expect(async () => {
    if ((await toggle.getAttribute('aria-pressed')) !== String(want) && (await toggle.getAttribute('aria-busy')) !== 'true') await act();
    await expect(toggle).toHaveAttribute('aria-pressed', String(want), { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(toggle.page().getByTestId('crm-follow-error')).toHaveCount(0);
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark' = 'light'): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 860 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

/** Workspace propio con CRM y un compañero (member) adentro. */
async function workspace(browser: Browser, baseURL: string, label: string) {
  const owner = `follow-${label}-${uid()}@crm-follow-e2e.test`;
  const mate = `follow-mate-${label}-${uid()}@crm-follow-e2e.test`;
  const setup = await contextFor(browser, baseURL, owner, false);
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Follow ${label}`, locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const mateCtx = await contextFor(browser, baseURL, mate, false);
  await mateCtx.request.get('/api/notes');
  await mateCtx.close();
  const db = e2eDb();
  try {
    const team = (await db.execute({ sql: 'SELECT t.id FROM teams t JOIN users u ON u.id = t.owner_id WHERE u.email = ? LIMIT 1', args: [owner] })).rows[0]?.id;
    expect(team).toBeTruthy();
    await db.execute({ sql: "INSERT OR IGNORE INTO team_members (team_id, user_id, role) SELECT ?, id, 'member' FROM users WHERE email = ?", args: [String(team), mate] });
    await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now'), active_team_id = ?, name = 'Max Mate' WHERE email = ?", args: [String(team), mate] });
  } finally {
    db.close();
  }
  const tag = uid();
  const contact = await ok<{ id: string }>(setup.request.post('/api/crm/contacts', { data: { firstName: 'Fola', lastName: `Follow ${tag}`, email: `fola-${tag}@crm-follow-e2e.test` } }));
  const other = await ok<{ id: string }>(setup.request.post('/api/crm/contacts', { data: { firstName: 'Otto', lastName: `Follow ${tag}`, email: `otto-${tag}@crm-follow-e2e.test` } }));
  await setup.close();
  return { owner, mate, tag, contact, other };
}

for (const [name, phone] of [
  ['1280', false],
  ['390', true],
] as const) {
  test(`seguir un contacto y recibir el aviso de una nota a ${name}`, async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const w = await workspace(browser, baseURL!, `rec${name}`);
    const path = `/en/app/crm/contacts/${w.contact.id}`;

    // El owner lo sigue por defecto; deja de seguirlo y queda guardado.
    const ownerCtx = await contextFor(browser, baseURL!, w.owner, phone);
    const mateCtx = await contextFor(browser, baseURL!, w.mate, phone);
    try {
      const page = await ownerCtx.newPage();
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const toggle = page.getByTestId('crm-follow-toggle');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await pressFollow(toggle, false, () => toggle.click());
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      // Con el teclado: foco visible y Enter lo vuelve a seguir.
      await pressFollow(toggle, true, async () => {
        await toggle.focus();
        await page.keyboard.press('Enter');
      });
      await check(page, `crm follow record ${name}`, { tap: phone });

      // El compañero no lo sigue hasta que toca Seguir.
      const matePage = await mateCtx.newPage();
      await matePage.goto(path, { waitUntil: 'domcontentloaded' });
      const mateToggle = matePage.getByTestId('crm-follow-toggle');
      await expect(mateToggle).toHaveAttribute('aria-pressed', 'false');
      await pressFollow(mateToggle, true, () => mateToggle.click());
      expect((await ok<{ following: boolean }>(mateCtx.request.get(`/api/crm/follows?entity=contact&id=${w.contact.id}`))).following).toBe(true);

      // El owner registra una nota: el compañero recibe un aviso que lleva a la ficha, sin el texto de la nota.
      const before = await ok<{ rows: Array<{ href: string | null }> }>(mateCtx.request.get('/api/notifications?type=crm_follow&limit=50'));
      await ok(ownerCtx.request.post('/api/crm/activities', { data: { type: 'note', body: `Private follow detail ${w.tag}`, contactId: w.contact.id } }));
      const after = await ok<{ rows: Array<{ href: string | null; title: string; body: string | null }> }>(
        mateCtx.request.get('/api/notifications?type=crm_follow&limit=50'),
      );
      const fresh = after.rows.filter((r) => r.href === `/app/crm/contacts/${w.contact.id}`);
      expect(fresh.length).toBe(before.rows.filter((r) => r.href === `/app/crm/contacts/${w.contact.id}`).length + 1);
      expect(`${fresh[0].title} ${fresh[0].body ?? ''}`).not.toContain(`Private follow detail ${w.tag}`);
      // Quien escribió la nota no se avisa a sí mismo.
      const own = await ok<{ rows: Array<{ href: string | null }> }>(ownerCtx.request.get('/api/notifications?type=crm_follow&limit=50'));
      expect(own.rows.filter((r) => r.href === `/app/crm/contacts/${w.contact.id}`)).toHaveLength(0);
    } finally {
      // Sin tapar el error de verdad: con el test vencido el contexto ya está cerrado y close() también falla.
      await ownerCtx.close().catch(() => {});
      await mateCtx.close().catch(() => {});
    }
  });

  test(`seguir desde la tabla las filas elegidas a ${name}`, async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    const w = await workspace(browser, baseURL!, `bulk${name}`);
    const ctx = await contextFor(browser, baseURL!, w.mate, phone);
    try {
      const page = await ctx.newPage();
      await page.goto(`/en/app/crm/contacts?q=${w.tag}`, { waitUntil: 'networkidle' });
      const rows = page.locator('tbody tr').filter({ hasText: w.tag });
      await expect(rows).toHaveCount(2);
      for (const row of await rows.all()) await row.locator('input.row-check').check();
      await expect(page.getByTestId('crm-bulk-bar')).toBeVisible();
      await page.getByTestId('bulk-follow').click();
      const done = page.waitForResponse((r) => r.url().endsWith('/api/crm/contacts/bulk') && r.request().method() === 'POST');
      await page.getByTestId('bulk-follow-on').click();
      const res = await done;
      expect(res.ok()).toBe(true);
      expect(((await res.json()) as { count: number }).count).toBe(2);
      for (const id of [w.contact.id, w.other.id]) {
        expect((await ok<{ following: boolean }>(ctx.request.get(`/api/crm/follows?entity=contact&id=${id}`))).following).toBe(true);
      }
      // El filtro "Registros que sigo" del panel avanzado devuelve esos dos.
      const filters = encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules: [{ f: 'following', o: 'true' }] }] }));
      await page.goto(`/en/app/crm/contacts?q=${w.tag}&filters=${filters}`, { waitUntil: 'networkidle' });
      await expect(page.locator('tbody tr').filter({ hasText: w.tag })).toHaveCount(2);
      // Dejar de seguir uno: el filtro lo saca.
      await ok(ctx.request.post('/api/crm/follows', { data: { entity: 'contact', ids: [w.other.id], follow: false } }));
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.locator('tbody tr').filter({ hasText: w.tag })).toHaveCount(1);
      await check(page, `crm follow bulk ${name}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  });
}

test('el botón Seguir de la ficha en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(420_000);
  const w = await workspace(browser, baseURL!, 'looks');
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    const ctx = await contextFor(browser, baseURL!, w.owner, phone, theme);
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
      page.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      await page.goto(`/en/app/crm/contacts/${w.contact.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const toggle = page.getByTestId('crm-follow-toggle');
      await expect(toggle).toBeVisible();
      const box = (await toggle.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(phone ? PHONE.width : 1280);
      await check(page, `crm follow ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Líquido a 390: la cabecera de las listas en tarjetas no deja un bloque opaco junto a la casilla', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  test.slow(process.env.E2E_DEV === '1');
  const w = await workspace(browser, baseURL!, 'liquid');
  const setup = await contextFor(browser, baseURL!, w.owner, false);
  await ok(setup.request.post('/api/crm/activities', { data: { type: 'task', subject: `Liquid task ${w.tag}`, contactId: w.contact.id } }));
  await setup.close();
  for (const theme of ['light', 'dark'] as const) {
    const ctx = await contextFor(browser, baseURL!, w.owner, true, theme);
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look: 'liquid' } }));
      const page = await ctx.newPage();
      for (const path of [`/en/app/crm/contacts?q=${w.tag}`, '/en/app/crm/tasks']) {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('html')).toHaveAttribute('data-look', 'liquid');
        const head = page.getByRole('table').getByRole('columnheader').first();
        await expect(head.getByRole('checkbox')).toBeVisible();
        // Sin fondo propio: se ve el vidrio de la tabla, como en el resto de la cabecera.
        expect(await head.evaluate((el) => getComputedStyle(el).backgroundColor), `${path} ${theme}`).toBe('rgba(0, 0, 0, 0)');
        // Y detrás de la casilla de cada fila.
        const cell = page.getByRole('table').getByRole('row').nth(1).getByRole('cell').first();
        await expect(cell.getByRole('checkbox')).toBeVisible();
        expect(await cell.evaluate((el) => getComputedStyle(el).backgroundColor), `${path} ${theme} row`).toBe('rgba(0, 0, 0, 0)');
      }
    } finally {
      await ctx.close();
    }
  }
});
