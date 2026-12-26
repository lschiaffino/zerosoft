import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';

/**
 * "Borrados hace poco" (como Linear): un issue borrado sale de las listas y queda 30 días en la vista de su team,
 * desde donde se restaura (con sus sub-issues) o se borra del todo.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string; slug: string }>(request.post('/api/track/projects', { data: { name: `Trash ${tag}` } }));
  const parent = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Parent ${tag}` } }));
  const child = await ok<{ id: string; identifier: string }>(
    request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Child ${tag}`, parentId: parent.id } }),
  );
  const stays = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Stays ${tag}` } }));
  return { tag, team, parent, child, stays, key: team.slug.toUpperCase() };
}

async function noSidewaysScroll(page: Page, label: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), label).toBeLessThanOrEqual(0);
}

test.afterEach(async ({ request }) => {
  await request.put('/api/profile/look', { data: { look: 'current' } });
});

test('un issue borrado sale de las listas, se ve en Borrados hace poco y Restaurar lo trae con su sub-issue', async ({ page, request }) => {
  test.slow();
  const s = await seed(request);
  await ok(request.delete(`/api/track/issues/${s.parent.id}`));

  // Fuera de la API, de la búsqueda y de la lista del team.
  expect((await request.get(`/api/track/issues/${s.parent.id}`)).status()).toBe(404);
  expect((await request.get(`/api/track/issues/${s.child.id}`)).status()).toBe(404);
  const found = (await (await request.get(`/api/track/issues?q=${s.tag}`)).json()) as { rows: Array<{ id: string }> };
  expect(found.rows.map((r) => r.id)).toEqual([s.stays.id]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/en/app/track/team/${s.key}`, { waitUntil: 'networkidle' });
  await expect(page.locator('tr[data-issue-row]')).toHaveCount(1);
  await expect(page.locator('tr[data-issue-row]')).toContainText(`Stays ${s.tag}`);

  // La página del issue borrado no es un 404: dice que se borró y lleva a la papelera del team.
  await page.goto(`/en/app/track/issues/${s.parent.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-issue-deleted')).toContainText('This issue was deleted');
  await expect(page.getByTestId('track-issue-deleted')).toContainText(s.parent.identifier);
  await expect(page.getByTestId('track-issue-deleted').getByRole('link', { name: 'Open Recently deleted' })).toHaveAttribute('href', `/en/app/track/team/${s.key}/deleted`);
  await page.goto(`/en/app/track/team/${s.key}`, { waitUntil: 'networkidle' });

  // Desde el encabezado del team a la papelera.
  await page.getByTestId('track-team-deleted').click();
  await page.waitForURL(new RegExp(`/en/app/track/team/${s.key}/deleted$`));
  const rows = page.getByTestId('track-trash-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(s.parent.identifier);
  await expect(rows.first()).toContainText(`Parent ${s.tag}`);
  await expect(rows.first()).toContainText('1 sub-issue');
  await expect(rows.first()).toContainText('30 days left');

  // Restaurar con el teclado: la fila se va sin recargar y queda el estado vacío.
  await page.getByTestId('track-trash-restore').focus();
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(0);
  await expect(page.getByTestId('track-trash-notice')).toContainText(s.parent.identifier);
  await expect(page.getByTestId('track-trash')).toContainText('Nothing deleted');

  // De vuelta en el team, con su sub-issue.
  expect((await request.get(`/api/track/issues/${s.parent.id}`)).status()).toBe(200);
  const kids = (await (await request.get(`/api/track/issues/${s.parent.id}/children`)).json()) as Array<{ id: string }> | { rows: Array<{ id: string }> };
  expect(JSON.stringify(kids)).toContain(s.child.id);
  await page.getByRole('link', { name: /Back to/ }).click();
  await page.waitForURL(new RegExp(`/en/app/track/team/${s.key}$`));
  await expect(page.locator('tr[data-issue-row]', { hasText: `Parent ${s.tag}` })).toHaveCount(1);
});

test('Borrar del todo pide confirmación, Esc la cierra, y confirmado no vuelve', async ({ page, request }) => {
  test.slow();
  const s = await seed(request);
  await ok(request.delete(`/api/track/issues/${s.stays.id}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/en/app/track/team/${s.key}/deleted`, { waitUntil: 'networkidle' });
  const rows = page.getByTestId('track-trash-row');
  await expect(rows).toHaveCount(1);

  await page.getByTestId('track-trash-purge').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(rows).toHaveCount(1);

  await page.getByTestId('track-trash-purge').click();
  await dialog.getByRole('button', { name: 'Delete forever' }).click();
  await expect(rows).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  // Ya no está en la papelera ni se puede restaurar.
  const left = (await (await request.get(`/api/track/projects/${s.team.id}/deleted-issues`)).json()) as { total: number };
  expect(left.total).toBe(0);
  expect((await request.post(`/api/track/projects/${s.team.id}/deleted-issues`, { data: { issueId: s.stays.id } })).status()).toBe(404);
  // Un team que no existe o un issue vivo: 404.
  expect((await request.get('/api/track/projects/nope/deleted-issues')).status()).toBe(404);
  expect((await request.delete(`/api/track/projects/${s.team.id}/deleted-issues?issueId=${s.parent.id}`)).status()).toBe(404);
  expect((await request.get(`/api/track/issues/${s.parent.id}`)).status()).toBe(200);
});

test('Borrados hace poco en los cinco aspectos, claro y oscuro, y a 390 px sin scroll al costado', async ({ page, request }) => {
  test.slow();
  const s = await seed(request);
  await ok(request.delete(`/api/track/issues/${s.parent.id}`));
  await ok(request.delete(`/api/track/issues/${s.stays.id}`));

  await page.setViewportSize({ width: 390, height: 844 });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      const at = `${look} ${scheme}`;
      await switchLook(page, look, request);
      await page.goto(`/en/app/track/team/${s.key}/deleted`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('track-trash-row'), at).toHaveCount(2);
      await noSidewaysScroll(page, at);
      // Botones para el dedo: 40 px o más.
      for (const id of ['track-trash-restore', 'track-trash-purge']) {
        const box = await page.getByTestId(id).first().boundingBox();
        expect(box?.height ?? 0, `${id} ${at}`).toBeGreaterThanOrEqual(40);
      }
      await expect(page.getByTestId('track-trash-row').first().locator('.tp-issue-title'), at).toBeVisible();
      // Cuántos sub-issues se van con él se ve también en el teléfono.
      await expect(page.locator('.track-trash-subs'), at).toBeVisible();
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // El ícono del encabezado del team también se alcanza a 390 px.
  await switchLook(page, 'current', request);
  await page.goto(`/en/app/track/team/${s.key}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-team-deleted')).toBeVisible();
  await noSidewaysScroll(page, 'team');
});

// ---------- ⌘K › Recently deleted in <team> ----------

/** Abre ⌘K sin tipear: en Track lista las acciones de Track (la de atajos siempre está y sirve de señal). */
async function openPalette(page: Page) {
  const palette = page.locator('.cmdk');
  await expect(async () => {
    if (!(await palette.isVisible())) await page.keyboard.press('ControlOrMeta+k');
    await expect(palette).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(palette.getByRole('option', { name: 'Track: keyboard shortcuts' })).toBeVisible();
  return palette;
}

test('⌘K ofrece Borrados hace poco del team abierto, desde el team y desde un issue; Esc cierra', async ({ page, request }, info) => {
  test.slow();
  const s = await seed(request);
  const command = `Recently deleted in Trash ${s.tag}`;
  await ok(request.delete(`/api/track/issues/${s.parent.id}`));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.key}`, { waitUntil: 'networkidle' });

  // El team abierto sale de los teams del sidebar: aparece apenas cargan. Esc cierra sin ir a ningún lado.
  let palette = await openPalette(page);
  await expect(palette.getByRole('option', { name: command })).toBeVisible({ timeout: 30_000 });
  await info.attach('cmdk-recently-deleted-1280', { body: await page.screenshot(), contentType: 'image/png' });
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/en/app/track/team/${s.key}(\\?|$)`));

  // Tipeando el nombre queda primera, y Enter va a la papelera del team.
  palette = await openPalette(page);
  await page.keyboard.type('recently del');
  await expect(palette.getByRole('option', { name: command })).toBeVisible();
  await expect(palette.getByRole('option').first()).toContainText(command);
  await page.keyboard.press('Enter');
  await page.waitForURL(new RegExp(`/en/app/track/team/${s.key}/deleted$`));
  await expect(page.getByTestId('track-trash-row')).toHaveCount(1);

  // Ya en la papelera no se ofrece a sí misma.
  palette = await openPalette(page);
  await expect(palette.getByRole('option', { name: command })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  // Desde la página de un issue del team, con un clic.
  await page.goto(`/en/app/track/issues/${s.stays.id}`, { waitUntil: 'networkidle' });
  // "trash" la encuentra por palabra clave.
  palette = await openPalette(page);
  await page.keyboard.type('trash');
  await expect(palette.getByRole('option', { name: command })).toBeVisible({ timeout: 30_000 });
  await palette.getByRole('option', { name: command }).click();
  await page.waitForURL(new RegExp(`/en/app/track/team/${s.key}/deleted$`));

  // Fuera de un team (Mis issues) no hay team abierto: no aparece.
  await page.goto('/en/app/track/my-tasks', { waitUntil: 'networkidle' });
  palette = await openPalette(page);
  await expect(palette.getByRole('option', { name: /^Recently deleted in / })).toHaveCount(0);
  // Clic afuera cierra.
  await page.mouse.click(5, 5);
  await expect(palette).toBeHidden();
});

test('⌘K › Borrados hace poco a 390 px: se toca con el dedo y no hay scroll al costado', async ({ browser, request, baseURL }, info) => {
  test.slow();
  const s = await seed(request);
  const command = `Recently deleted in Trash ${s.tag}`;
  for (const scheme of ['light', 'dark'] as const) {
    // Un teléfono de verdad: pantalla táctil (pointer: coarse), donde las filas de ⌘K miden 44 px.
    const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: scheme });
    const page = await ctx.newPage();
    try {
      await page.goto(`/en/app/track/team/${s.key}`, { waitUntil: 'networkidle' });
      const palette = await openPalette(page);
      const option = palette.getByRole('option', { name: command });
      await expect(option).toBeVisible({ timeout: 30_000 });
      expect((await option.boundingBox())?.height ?? 0, scheme).toBeGreaterThanOrEqual(40);
      await noSidewaysScroll(page, scheme);
      await info.attach(`cmdk-recently-deleted-390-${scheme}`, { body: await page.screenshot(), contentType: 'image/png' });
      await page.keyboard.press('Escape');
      await expect(palette).toBeHidden();
    } finally {
      await ctx.close();
    }
  }
});

test('⌘K no ofrece Borrados hace poco de un team privado a quien no es miembro', async ({ page, request, browser, baseURL }) => {
  test.setTimeout(180_000);
  const s = await seed(request);
  const command = `Recently deleted in Trash ${s.tag}`;
  expect((await request.post('/api/track/access', { data: { action: 'visibility', projectId: s.team.id, visibility: 'private' } })).ok()).toBe(true);

  // Otra persona entra al workspace como miembro; no es del team privado.
  const leo = `leo-trash-${s.tag}@darwin-e2e.io`;
  const invite = await request.post('/api/teams/invites', { data: { emails: [leo], role: 'member' } });
  expect(invite.ok(), await invite.text()).toBe(true);
  const sql = async (statement: string, args: string[]) => {
    const db = e2eDb();
    try {
      return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
    } finally {
      db.close();
    }
  };
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [leo]))[0]?.token);
  const leoCtx = await browser.newContext({ baseURL });
  await leoCtx.addCookies([{ name: 'zs_e2e_as', value: leo, url: baseURL! }]);
  try {
    const accepted = await leoCtx.request.post('/api/teams/accept', { data: { token } });
    expect(accepted.ok(), await accepted.text()).toBe(true);
    await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [leo]);
    // Ni la API ni la página le dan la papelera.
    expect((await leoCtx.request.get(`/api/track/projects/${s.team.id}/deleted-issues`)).status()).toBe(404);
    const leoPage = await leoCtx.newPage();
    await leoPage.setViewportSize({ width: 1280, height: 800 });
    await leoPage.goto(`/en/app/track/team/${s.key}/deleted`, { waitUntil: 'networkidle' });
    await expect(leoPage.getByTestId('track-trash')).toHaveCount(0);
    // En Track, con sus teams ya cargados en el sidebar (el privado no está entre ellos), ⌘K no la ofrece.
    await leoPage.goto('/en/app/track/issues', { waitUntil: 'networkidle' });
    await expect(leoPage.locator('[data-testid="track-branch"]:not([aria-busy])')).toBeVisible({ timeout: 30_000 });
    await expect(leoPage.getByTestId('track-branch')).not.toContainText(`Trash ${s.tag}`);
    const leoPalette = await openPalette(leoPage);
    await expect(leoPalette.getByRole('option', { name: /^Recently deleted in / })).toHaveCount(0);
    await leoPage.keyboard.type('recently deleted');
    // La búsqueda terminó (la acción de atajos ya no coincide) y sigue sin aparecer.
    await expect(leoPalette.getByRole('option', { name: 'Track: keyboard shortcuts' })).toHaveCount(0);
    await expect(leoPalette.getByRole('option', { name: /^Recently deleted in / })).toHaveCount(0);
    await expect(leoPalette).not.toContainText(`Trash ${s.tag}`);
    await leoPage.keyboard.press('Escape');
    await expect(leoPalette).toBeHidden();
  } finally {
    await leoCtx.close();
  }

  // Quien sí es del team privado lo tiene.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.key}`, { waitUntil: 'networkidle' });
  const palette = await openPalette(page);
  await expect(palette.getByRole('option', { name: command })).toBeVisible({ timeout: 30_000 });
});
