import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: un seguimiento que deshace todos los cambios (corredor falso: un pedido con "[revert]" termina sin cambios).
 * Antes, la pestaña Cambios seguía mostrando el diff de la ronda anterior, el seguimiento siguiente volvía a poner lo
 * deshecho y el PR lo subía. Sin textos visibles en los selectores: testids, roles e ids.
 */
test.setTimeout(180_000);

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function connect(request: APIRequestContext, repo = 'acme/web') {
  const { connections } = await ok<{ connections: Array<{ kind: string; selected: string[] }> }>(request.get('/api/fleet/connections'));
  if (connections.some((c) => c.kind === 'github' && c.selected.includes(repo))) return;
  await ok(request.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${uid()}`, repos: [repo] } }));
}

test('un seguimiento que deshace todo deja la pestaña Cambios vacía y nada para el PR', async ({ page, baseURL }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const { task } = await ok<{ task: { id: string } }>(page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', title: `Crew revert ${uid()}`, prompt: 'Add a getting started section to the README.' } }));
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff-file')).toHaveCount(1);
  await expect(page.getByTestId('crew-open-pr')).toBeVisible();

  await page.getByTestId('crew-follow-up-input').fill('Undo all of that [revert]');
  await page.getByTestId('crew-follow-up-send').click();
  await expect(page.getByTestId('crew-follow-up')).toHaveCount(0);
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });

  // Sin cambios: la pestaña lo dice, sin el diff viejo, y no hay PR para abrir.
  await page.getByTestId('crew-tab-changes').click();
  const panel = page.locator('#cw-panel-changes');
  await expect(panel.locator('.ui-empty')).toBeVisible();
  await expect(page.getByTestId('crew-diff-file')).toHaveCount(0);
  await expect(page.getByTestId('crew-open-pr')).toHaveCount(0);
  const diff = await ok<{ patch: string; files: unknown[] }>(page.request.get(`/api/crew/tasks/${task.id}/diff`));
  expect(diff).toMatchObject({ patch: '', files: [] });
  // Ni por la API: no queda nada guardado que subir.
  const pr = await page.request.post(`/api/crew/tasks/${task.id}/pr`, { data: {} });
  expect(pr.status()).toBe(400);
  expect(((await pr.json()) as { error?: string }).error).toBe('no_changes');

  // A 390 y en oscuro, la pestaña vacía tampoco scrollea de costado.
  await setTheme(page.context(), baseURL!, 'dark');
  await page.setViewportSize(PHONE);
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await settle(page);
  await page.getByTestId('crew-tab-changes').click();
  await expect(panel.locator('.ui-empty')).toBeVisible();
  await check(page, 'crew revert 390 dark', { tap: true });
});
