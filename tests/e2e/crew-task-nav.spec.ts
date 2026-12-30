import { expect, test, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew › una tarea: anterior / siguiente por la lista de la que se vino (‹ 2 de 3 ›, K y J), como Track y el CRM.
 * La lista guarda lo que muestra con su búsqueda; sin lista (link directo a una tarea que no estaba) no aparece nada.
 * J/K no hacen nada mientras se escribe ni con un diálogo abierto. Una persona propia (cookie zs_e2e_as).
 */
test.setTimeout(300_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const row = (page: Page, title: string) => page.getByTestId('crew-row').filter({ hasText: title });
const taskUrl = (id: string) => new RegExp(`/app/crew/t/${id}$`);

test('pasar a la tarea anterior y a la siguiente desde una tarea', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-nav-${tag}@crew-nav-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Nav', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  const make = async (title: string, prompt: string) => (await ok<{ task: { id: string } }>(r.post('/api/crew/tasks', { data: { repo: 'acme/web', title, prompt } }))).task.id;
  // La lista va de la más nueva a la más vieja: Hook, Docs, Login.
  const login = await make(`Login ${tag}`, 'Fix the login redirect.');
  const docs = await make(`Docs ${tag}`, 'Add a getting started section to the README.');
  const hook = await make(`Hook ${tag}`, 'Retry the webhook on 5xx.');
  await setup.close();

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();

  // Link directo, sin pasar por la lista: no hay anterior / siguiente.
  await page.goto(`/en/app/crew/t/${docs}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-title')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crew-task-nav')).toHaveCount(0);

  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, `Docs ${tag}`)).toBeVisible({ timeout: 60_000 });
  await row(page, `Docs ${tag}`).locator('a.cw-row-main').click();
  await expect(page).toHaveURL(taskUrl(docs), { timeout: 60_000 });
  const pos = page.getByTestId('crew-task-nav-pos');
  await expect(pos).toHaveText('2 of 3', { timeout: 30_000 });
  await page.screenshot({ path: test.info().outputPath('crew-task-nav-1280-light.png') });

  // J: la siguiente (más vieja). Es la última: › deshabilitado.
  await page.locator('body').press('j');
  await expect(page).toHaveURL(taskUrl(login), { timeout: 60_000 });
  await expect(pos).toHaveText('3 of 3', { timeout: 30_000 });
  await expect(page.getByTestId('crew-task-nav-next')).toBeDisabled();
  // K: vuelve.
  await page.locator('body').press('k');
  await expect(page).toHaveURL(taskUrl(docs), { timeout: 60_000 });
  await expect(pos).toHaveText('2 of 3', { timeout: 30_000 });
  // ‹ con el mouse: la primera; ‹ deshabilitado.
  await page.getByTestId('crew-task-nav-prev').click();
  await expect(page).toHaveURL(taskUrl(hook), { timeout: 60_000 });
  await expect(pos).toHaveText('1 of 3', { timeout: 30_000 });
  await expect(page.getByTestId('crew-task-nav-prev')).toBeDisabled();

  // Escribiendo (renombrar) la J es una letra, no un salto.
  await page.getByTestId('crew-rename').click();
  const input = page.getByTestId('crew-rename-input');
  await input.press('End');
  await input.press('j');
  await expect(input).toHaveValue(`Hook ${tag}j`);
  await input.press('Escape');
  // Con el diálogo de borrar abierto, tampoco.
  await page.getByTestId('crew-delete').click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('j');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(taskUrl(hook));
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);

  // La búsqueda de la lista manda: con una sola tarea a la vista, no hay nada que recorrer.
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await page.getByRole('search').locator('input').fill(`Login ${tag}`);
  await expect(page.getByTestId('crew-row')).toHaveCount(1);
  await row(page, `Login ${tag}`).locator('a.cw-row-main').click();
  await expect(page).toHaveURL(taskUrl(login), { timeout: 60_000 });
  await expect(page.getByTestId('crew-title')).toBeVisible();
  await expect(page.getByTestId('crew-task-nav')).toHaveCount(0);
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: el grupo entra sin correr la página de costado y se puede tocar.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  await p.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(p, `Docs ${tag}`)).toBeVisible({ timeout: 60_000 });
  await row(p, `Docs ${tag}`).locator('a.cw-row-main').click();
  await expect(p).toHaveURL(taskUrl(docs), { timeout: 60_000 });
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.reload({ waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    await expect(p.getByTestId('crew-task-nav-pos')).toHaveText('2 of 3', { timeout: 60_000 });
    for (const dir of ['prev', 'next']) {
      const box = await p.getByTestId(`crew-task-nav-${dir}`).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(40);
      expect(box!.width).toBeGreaterThanOrEqual(40);
    }
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') await p.screenshot({ path: test.info().outputPath('crew-task-nav-390-dark.png') });
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await p.reload({ waitUntil: 'networkidle' });
  await settle(p);
  await check(p, 'crew task nav 390 dark', { tap: true });
  await phone.close();
});
