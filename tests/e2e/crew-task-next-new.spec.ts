import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew › siguiente nueva (N, como "Next chat needing attention" de Codex). En la lista, N abre la primera nueva; en la
 * tarea, N y el botón "Next new (k)" siguen con la próxima que no abriste, en el orden de la lista. Cuando no queda
 * ninguna, el botón no está. Todo en el navegador, sin servidor. Una persona propia.
 */
test.setTimeout(360_000);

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

/** Lista → elegir todas → "Mark as unread": las tres salen nuevas (terminaron antes de la primera visita). */
async function allUnread(page: Page, n: number) {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-row')).toHaveCount(n, { timeout: 60_000 });
  await page.getByTestId('crew-row-pick').first().check();
  await page.getByTestId('crew-bulk-all').click();
  await page.getByTestId('crew-bulk-unread').click();
  await expect(page.getByTestId('crew-row-new')).toHaveCount(n);
  await page.getByTestId('crew-bulk-clear').click();
}

const taskId = (page: Page) => new URL(page.url()).pathname.split('/').pop()!;

test('N abre la siguiente tarea nueva, desde la lista y desde la tarea', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-nextnew-${tag}@crew-nextnew-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Next new', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  const ids = [
    await makeDone(r, `Login ${tag}`, 'Fix the login redirect.'),
    await makeDone(r, `Docs ${tag}`, 'Add a getting started section to the README.'),
    await makeDone(r, `Footer ${tag}`, 'Update the footer year.'),
  ];
  await setup.close();

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await allUnread(page, 3);

  // En la lista, N abre la primera nueva.
  await page.keyboard.press('n');
  await expect(page).toHaveURL(/\/app\/crew\/t\//, { timeout: 60_000 });
  const visited = [taskId(page)];
  const next = page.getByTestId('crew-next-new');
  await expect(next).toHaveText('Next new (2)', { timeout: 60_000 });
  await expect(next).toHaveAttribute('aria-keyshortcuts', 'N');
  await page.screenshot({ path: test.info().outputPath('crew-next-new-task-1280-light.png') });

  // N en la tarea: la siguiente; después, el botón.
  await page.keyboard.press('n');
  await expect.poll(() => taskId(page), { timeout: 60_000 }).not.toBe(visited[0]);
  visited.push(taskId(page));
  await expect(next).toHaveText('Next new (1)', { timeout: 60_000 });
  await next.click();
  await expect.poll(() => taskId(page), { timeout: 60_000 }).not.toBe(visited[1]);
  visited.push(taskId(page));
  expect([...visited].sort()).toEqual([...ids].sort());
  // No queda ninguna: sin botón, y N no hace nada.
  await expect(page.getByTestId('crew-mark-unread')).toBeVisible({ timeout: 60_000 });
  await expect(next).toHaveCount(0);
  const here = page.url();
  await page.keyboard.press('n');
  await page.waitForTimeout(500);
  expect(page.url()).toBe(here);
  // Mientras se escribe en la búsqueda, N es una letra.
  await allUnread(page, 3);
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-row')).toHaveCount(3, { timeout: 60_000 });
  await expect(page.getByTestId('crew-row-new')).toHaveCount(3);
  await page.getByTestId('crew-search').focus();
  await page.keyboard.press('n');
  await expect(page.getByTestId('crew-search')).toHaveValue('n');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/app\/crew\/tasks$/);
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: el botón entra en la cabecera y se puede tocar.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  await allUnread(p, 3);
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
    await expect(p.getByTestId('crew-row')).toHaveCount(3, { timeout: 60_000 });
    await p.goto(`/en/app/crew/t/${ids[0]}`, { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    const btn = p.getByTestId('crew-next-new');
    await expect(btn).toHaveText('Next new (2)', { timeout: 60_000 });
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await settle(p);
      await p.screenshot({ path: test.info().outputPath('crew-next-new-task-390-dark.png') });
      await check(p, 'crew next new 390 dark', { tap: true });
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
});
