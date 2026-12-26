import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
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
