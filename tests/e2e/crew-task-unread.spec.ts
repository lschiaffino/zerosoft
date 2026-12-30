import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew › lista: las tareas que terminaron desde la última vez que las miraste se marcan (cuadrado + título más fuerte),
 * como el no leído de Codex. Abrir la tarea la deja vista; "Marcar N como vistas" limpia las que se ven. Lo que terminó
 * antes de la primera visita no se prende. Una persona propia (cookie zs_e2e_as).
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

test('las tareas que terminaron desde que miraste se marcan hasta abrirlas', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-unread-${tag}@crew-unread-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Unread', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  // Terminó antes de la primera visita de este navegador: no se marca.
  await makeDone(r, `Old ${tag}`, 'Bump the lockfile.');

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, `Old ${tag}`)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crew-row-new')).toHaveCount(0);
  await expect(page.getByTestId('crew-mark-seen')).toHaveCount(0);

  // Dos que terminan después: las dos salen nuevas.
  const login = await makeDone(r, `Login ${tag}`, 'Fix the login redirect.');
  await makeDone(r, `Docs ${tag}`, 'Add a getting started section to the README.');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(row(page, `Login ${tag}`)).toHaveAttribute('data-new', 'true', { timeout: 60_000 });
  await expect(row(page, `Docs ${tag}`)).toHaveAttribute('data-new', 'true');
  await expect(row(page, `Old ${tag}`)).not.toHaveAttribute('data-new', 'true');
  await expect(page.getByTestId('crew-row-new')).toHaveCount(2);
  await expect(page.getByTestId('crew-mark-seen')).toHaveText('Mark 2 new tasks as seen');
  await page.screenshot({ path: test.info().outputPath('crew-unread-1280-light.png') });

  // Abrir una la deja vista.
  await row(page, `Login ${tag}`).locator('a.cw-row-main').click();
  await expect(page).toHaveURL(new RegExp(`/app/crew/t/${login}$`), { timeout: 60_000 });
  await expect(page.getByTestId('crew-title')).toBeVisible({ timeout: 60_000 });
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, `Docs ${tag}`)).toHaveAttribute('data-new', 'true', { timeout: 60_000 });
  await expect(row(page, `Login ${tag}`)).not.toHaveAttribute('data-new', 'true');
  await expect(page.getByTestId('crew-mark-seen')).toHaveText('Mark 1 new task as seen');

  // Marcar todo: se van la marca y el botón, y siguen así al recargar.
  await page.getByTestId('crew-mark-seen').click();
  await expect(page.getByTestId('crew-row-new')).toHaveCount(0);
  await expect(page.getByTestId('crew-mark-seen')).toHaveCount(0);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(row(page, `Docs ${tag}`)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crew-row-new')).toHaveCount(0);
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: la marca y el botón entran sin correr la página y se pueden tocar.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  await p.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(p, `Docs ${tag}`)).toBeVisible({ timeout: 60_000 });
  await makeDone(phone.request, `Webhook retry with a long title so it wraps on a phone ${tag}`, 'Retry the webhook on 5xx.');
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.reload({ waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    await expect(p.getByTestId('crew-row-new')).toHaveCount(1, { timeout: 60_000 });
    const box = await p.getByTestId('crew-mark-seen').boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') await p.screenshot({ path: test.info().outputPath('crew-unread-390-dark.png') });
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await p.reload({ waitUntil: 'networkidle' });
  await settle(p);
  await check(p, 'crew unread 390 dark', { tap: true });
  await phone.close();
});
