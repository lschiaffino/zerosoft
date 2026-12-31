import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: elegir varias tareas terminadas y archivarlas juntas, con Deshacer. Shift + clic elige un rango, "Elegir las N"
 * todas, Esc suelta. En Archivadas, lo mismo para desarchivar. Una persona propia (cookie zs_e2e_as) para cambiar el
 * aspecto sin tocar al usuario demo. Sin textos visibles en los selectores: testids, roles y atributos.
 */
test.setTimeout(600_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function newTask(request: APIRequestContext, title: string): Promise<string> {
  const { task } = await ok<{ task: { id: string } }>(request.post('/api/crew/tasks', { data: { repo: 'acme/web', title, prompt: 'Add a getting started section to the README.' } }));
  await expect
    .poll(async () => ((await (await request.get(`/api/crew/tasks/${task.id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 90_000 })
    .toBe('done');
  return task.id;
}

const row = (page: Page, title: string) => page.getByTestId('crew-row').filter({ hasText: title });
const archivedOnServer = async (request: APIRequestContext, id: string) =>
  ((await (await request.get(`/api/crew/tasks/${id}`)).json()) as { task?: { archivedAt: string | null } }).task?.archivedAt ?? null;

test('elegir varias tareas, archivarlas juntas, deshacer y desarchivar', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-bulk-${tag}@crew-bulk-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Bulk', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  const titles = [`One ${tag}`, `Two ${tag}`, `Three ${tag}`];
  const ids: string[] = [];
  for (const title of titles) ids.push(await newTask(r, title));
  await setup.close();

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  for (const title of titles) await expect(row(page, title)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crew-bulk')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('crew-bulk-before-1280-light.png') });

  // Un clic elige una; Shift + clic en otra elige el rango (la lista va de la más nueva a la más vieja).
  // Un clic antes de hidratar se pierde (next dev compila tarde): se repite hasta que aparece la barra.
  await expect(async () => {
    if (!(await row(page, titles[2]).getByTestId('crew-row-pick').isChecked())) await row(page, titles[2]).getByTestId('crew-row-pick').click();
    await expect(page.getByTestId('crew-bulk-count')).toHaveAttribute('data-n', '1', { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await row(page, titles[0]).getByTestId('crew-row-pick').click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('crew-bulk-count')).toHaveAttribute('data-n', '3');
  await expect(page.getByTestId('crew-bulk-all')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('crew-bulk-selected-1280-light.png') });

  // Esc suelta la selección.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crew-bulk')).toHaveCount(0);

  // Elegir una y "Elegir las 3", archivar: salen de Todas, aviso con Deshacer, el servidor lo guarda.
  await row(page, titles[1]).getByTestId('crew-row-pick').click();
  await page.getByTestId('crew-bulk-all').click();
  await expect(page.getByTestId('crew-bulk-count')).toHaveAttribute('data-n', '3');
  await page.getByTestId('crew-bulk-archive').click();
  for (const title of titles) await expect(row(page, title)).toHaveCount(0);
  await expect(page.getByTestId('crew-undo-toast')).toHaveAttribute('data-n', '3');
  await expect(page.getByTestId('crew-view-archived')).toBeVisible();
  await expect.poll(() => archivedOnServer(page.request, ids[0])).not.toBeNull();
  await page.screenshot({ path: test.info().outputPath('crew-bulk-toast-1280-light.png') });

  // Deshacer: vuelven las tres, también en el servidor.
  await page.getByTestId('crew-undo').click();
  await expect(page.getByTestId('crew-undo-toast')).toHaveCount(0);
  for (const title of titles) await expect(row(page, title)).toBeVisible();
  for (const id of ids) await expect.poll(() => archivedOnServer(page.request, id)).toBeNull();

  // El botón de la fila también deja Deshacer; cerrar el aviso deja la tarea archivada.
  await row(page, titles[0]).getByTestId('crew-row-archive').click();
  await expect(row(page, titles[0])).toHaveCount(0);
  await expect(page.getByTestId('crew-undo-toast')).toHaveAttribute('data-n', '1');
  await page.getByTestId('crew-undo-dismiss').click();
  await expect(page.getByTestId('crew-undo-toast')).toHaveCount(0);
  await expect.poll(() => archivedOnServer(page.request, ids[0])).not.toBeNull();

  // En Archivadas, elegir y desarchivar.
  await page.getByTestId('crew-view-archived').click();
  await expect(row(page, titles[0])).toBeVisible();
  await row(page, titles[0]).getByTestId('crew-row-pick').click();
  await page.getByTestId('crew-bulk-archive').click();
  await expect(page.getByTestId('crew-undo-toast')).toHaveAttribute('data-n', '1');
  await expect.poll(() => archivedOnServer(page.request, ids[0])).toBeNull();
  await page.getByTestId('crew-view-all').click();
  await expect(row(page, titles[0])).toBeVisible();
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: casillas de 40px, la barra baja de línea y nada corre de costado.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    await expect(row(p, titles[1])).toBeVisible({ timeout: 60_000 });
    const pick = row(p, titles[1]).locator('.cw-row-pick');
    const box = await pick.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(40);
    expect(box!.height).toBeGreaterThanOrEqual(40);
    await expect(async () => {
      if (!(await row(p, titles[1]).getByTestId('crew-row-pick').isChecked())) await pick.tap();
      await expect(p.getByTestId('crew-bulk')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await settle(p);
      await check(p, 'crew bulk 390 dark', { tap: true });
      await p.screenshot({ path: test.info().outputPath('crew-bulk-390-dark.png') });
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
});
