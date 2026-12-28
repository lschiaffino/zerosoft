import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: archivar una tarea terminada la saca de Todas/Terminadas y la deja en Archivadas; desarchivar la devuelve.
 * Desde el botón de la fila y desde la página de la tarea. Una persona propia (cookie zs_e2e_as) para cambiar el
 * aspecto sin tocar al usuario demo. Sin textos visibles en los selectores: testids, roles y atributos.
 */
test.setTimeout(300_000);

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
    .poll(async () => ((await (await request.get(`/api/crew/tasks/${task.id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 60_000 })
    .toBe('done');
  return task.id;
}

const row = (page: Page, title: string) => page.getByTestId('crew-row').filter({ hasText: title });

test('archivar y desarchivar una tarea desde la lista y desde la tarea', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-archive-${tag}@crew-archive-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Archive', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  const keep = `Keep ${tag}`;
  const old = `Old ${tag}`;
  await newTask(r, keep);
  const oldId = await newTask(r, old);
  await setup.close();

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, old)).toBeVisible({ timeout: 60_000 });
  // Sin archivadas no hay pestaña Archivadas.
  await expect(page.getByTestId('crew-view-archived')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('crew-archive-before-1280-light.png') });

  // Desde la fila: sale de Todas y aparece la pestaña con 1.
  const save = page.waitForResponse((res) => res.url().endsWith(`/api/crew/tasks/${oldId}`) && res.request().method() === 'PATCH');
  await row(page, old).getByTestId('crew-row-archive').click();
  expect((await save).ok()).toBe(true);
  await expect(row(page, old)).toHaveCount(0);
  await expect(row(page, keep)).toBeVisible();
  await expect(page.getByTestId('crew-view-archived')).toContainText('1');
  await page.getByTestId('crew-view-finished').click();
  await expect(row(page, old)).toHaveCount(0);
  await page.getByTestId('crew-view-archived').click();
  await expect(page.getByTestId('crew-view-archived')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, old)).toBeVisible();
  await expect(row(page, keep)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('crew-archive-archived-1280-light.png') });

  // Sobrevive a recargar (está guardado).
  await page.reload({ waitUntil: 'networkidle' });
  await expect(row(page, old)).toHaveCount(0);
  await page.getByTestId('crew-view-archived').click();
  await expect(row(page, old)).toBeVisible();

  // En la tarea: dice que está archivada; Desarchivar la devuelve a la lista.
  await row(page, old).locator('a').click();
  await expect(page.getByTestId('crew-task-archived')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('crew-archive').click();
  await expect(page.getByTestId('crew-task-archived')).toHaveCount(0);
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, old)).toBeVisible();
  await expect(page.getByTestId('crew-view-archived')).toHaveCount(0);

  // Y archivar desde la tarea también la saca de la lista.
  await page.goto(`/en/app/crew/t/${oldId}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-archive').click();
  await expect(page.getByTestId('crew-task-archived')).toBeVisible();
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, old)).toHaveCount(0);
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: la fila con su botón no corre la página de costado y se puede tocar.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    await expect(row(p, keep)).toBeVisible({ timeout: 60_000 });
    const box = await row(p, keep).getByTestId('crew-row-archive').boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(40);
    expect(box!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') await p.screenshot({ path: test.info().outputPath('crew-archive-390-dark.png') });
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await settle(p);
  await check(p, 'crew archive 390 dark', { tap: true });
  // La tarea archivada: los botones (con Desarchivar) bajan de línea sin correr la página.
  await p.goto(`/en/app/crew/t/${oldId}`, { waitUntil: 'networkidle' });
  await expect(p.getByTestId('crew-task-archived')).toBeVisible({ timeout: 60_000 });
  await settle(p);
  await check(p, 'crew archived task 390 dark', { tap: true });
  await p.screenshot({ path: test.info().outputPath('crew-archive-task-390-dark.png') });
  await phone.close();
});
