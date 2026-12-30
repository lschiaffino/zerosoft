import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew › marcar como no leída (como Gmail y Codex). Desde la tarea, el botón o Shift+U vuelve a la lista con la marca
 * puesta, también en una tarea que terminó antes de la primera visita. Abrirla de nuevo la limpia. En la lista, las
 * elegidas se marcan como no leídas o como leídas. Todo en el navegador, sin servidor. Una persona propia.
 */
test.setTimeout(300_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function makeDone(r: APIRequestContext, title: string, prompt: string): Promise<string> {
  const { task } = await ok<{ task: { id: string } }>(r.post('/api/crew/tasks', { data: { repo: 'acme/web', title, prompt } }));
  await expect
    .poll(async () => ((await (await r.get(`/api/crew/tasks/${task.id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 90_000 })
    .toBe('done');
  return task.id;
}

const row = (page: Page, title: string) => page.getByTestId('crew-row').filter({ hasText: title });

test('marcar como no leída desde la tarea y desde la lista', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-markunread-${tag}@crew-markunread-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Mark unread', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  // Las dos terminan antes de la primera visita: no salen nuevas hasta marcarlas.
  const login = await makeDone(r, `Login ${tag}`, 'Fix the login redirect.');
  await makeDone(r, `Docs ${tag}`, 'Add a getting started section to the README.');

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, `Login ${tag}`)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crew-row-new')).toHaveCount(0);

  // Shift+U en la tarea: vuelve a la lista con la marca.
  await page.goto(`/en/app/crew/t/${login}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-mark-unread')).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Shift+U');
  await expect(page).toHaveURL(/\/app\/crew\/tasks$/, { timeout: 60_000 });
  await expect(row(page, `Login ${tag}`)).toHaveAttribute('data-new', 'true', { timeout: 60_000 });
  await expect(row(page, `Docs ${tag}`)).not.toHaveAttribute('data-new', 'true');
  await page.screenshot({ path: test.info().outputPath('crew-mark-unread-list-1280-light.png') });

  // Abrirla de nuevo la limpia; el botón hace lo mismo que la tecla.
  await page.goto(`/en/app/crew/t/${login}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-mark-unread')).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: test.info().outputPath('crew-mark-unread-task-1280-light.png') });
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, `Login ${tag}`)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crew-row-new')).toHaveCount(0);
  await page.goto(`/en/app/crew/t/${login}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-mark-unread').click();
  await expect(page).toHaveURL(/\/app\/crew\/tasks$/, { timeout: 60_000 });
  await expect(row(page, `Login ${tag}`)).toHaveAttribute('data-new', 'true', { timeout: 60_000 });

  // En la lista: elegir las dos. Una no está marcada → "Marcar como no leídas"; después, "Marcar como leídas".
  await row(page, `Login ${tag}`).getByTestId('crew-row-pick').check();
  await row(page, `Docs ${tag}`).getByTestId('crew-row-pick').check();
  const bulk = page.getByTestId('crew-bulk-unread');
  await expect(bulk).toHaveText('Mark as unread');
  await bulk.click();
  await expect(page.getByTestId('crew-row-new')).toHaveCount(2);
  await expect(bulk).toHaveText('Mark as read');
  await expect(bulk).toHaveAttribute('data-unread', 'true');
  await bulk.click();
  await expect(page.getByTestId('crew-row-new')).toHaveCount(0);
  await expect(bulk).toHaveText('Mark as unread');
  // Sigue igual al recargar (en el navegador).
  await bulk.click();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(row(page, `Docs ${tag}`)).toHaveAttribute('data-new', 'true', { timeout: 60_000 });
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: la barra de elegidas y el botón de la tarea entran y se pueden tocar.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto(`/en/app/crew/t/${login}`, { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    const btn = p.getByTestId('crew-mark-unread');
    await expect(btn).toBeVisible({ timeout: 60_000 });
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') await p.screenshot({ path: test.info().outputPath('crew-mark-unread-task-390-dark.png') });
    await p.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
    await row(p, `Login ${tag}`).getByTestId('crew-row-pick').check();
    const b = p.getByTestId('crew-bulk-unread');
    await expect(b).toBeVisible();
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await settle(p);
      await p.screenshot({ path: test.info().outputPath('crew-mark-unread-list-390-dark.png') });
      await check(p, 'crew mark unread 390 dark', { tap: true });
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
});
