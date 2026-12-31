import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: lo escrito en el seguimiento de una tarea no se pierde al salir de ella (la lista, J/K, recargar), como las
 * notas del diff. Vive en el navegador por tarea y ronda: mandarlo lo borra y la ronda nueva arranca vacía. Otra
 * tarea no lo ve. Con el corredor falso. Una persona propia.
 */
test.setTimeout(300_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const statusOf = async (r: APIRequestContext, id: string) => ((await (await r.get(`/api/crew/tasks/${id}`)).json()) as { task?: { status: string; round: number } }).task;

async function makeDone(r: APIRequestContext, title: string, prompt: string): Promise<string> {
  const { task } = await ok<{ task: { id: string } }>(r.post('/api/crew/tasks', { data: { repo: 'acme/web', title, prompt } }));
  await expect.poll(async () => (await statusOf(r, task.id))?.status, { timeout: 90_000 }).toBe('done');
  return task.id;
}

test('el borrador del seguimiento sobrevive a salir de la tarea y se va al mandarlo', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-followdraft-${tag}@crew-followdraft-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Follow draft', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  const login = await makeDone(r, `Login ${tag}`, 'Fix the login redirect.');
  const docs = await makeDone(r, `Docs ${tag}`, 'Add a getting started section to the README.');

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto(`/en/app/crew/t/${login}`, { waitUntil: 'networkidle' });
  const input = page.getByTestId('crew-follow-up-input');
  await expect(input).toBeVisible({ timeout: 60_000 });
  const text = 'Also keep the query string\nafter the redirect';
  await input.fill(text);

  // A la lista y de vuelta: sigue ahí. Otra tarea no lo ve.
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await page.goto(`/en/app/crew/t/${docs}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-follow-up-input')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crew-follow-up-input')).toHaveValue('');
  await page.goto(`/en/app/crew/t/${login}`, { waitUntil: 'networkidle' });
  await expect(input).toHaveValue(text, { timeout: 30_000 });
  await expect(page.getByTestId('crew-follow-up-send')).toBeEnabled();
  // Recargar tampoco lo tira.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(input).toHaveValue(text, { timeout: 30_000 });
  await input.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('crew-follow-draft-1280-light.png') });

  // Borrarlo a mano lo borra también al volver.
  await input.fill('');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(input).toHaveValue('', { timeout: 30_000 });

  // Mandarlo: la ronda nueva arranca vacía, también después de recargar.
  await input.fill(text);
  await page.getByTestId('crew-follow-up-send').click();
  await expect.poll(async () => (await statusOf(r, login))?.round, { timeout: 30_000 }).toBe(1);
  await expect.poll(async () => (await statusOf(r, login))?.status, { timeout: 90_000 }).toBe('done');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(input).toBeVisible({ timeout: 60_000 });
  await expect(input).toHaveValue('');
  expect(await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`crew-follow:${id}:`)), login)).toEqual([]);
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: el borrador vuelve y el cuadro entra sin scroll de costado.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  await p.goto(`/en/app/crew/t/${docs}`, { waitUntil: 'networkidle' });
  await p.getByTestId('crew-follow-up-input').fill('Link it from the sidebar too');
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto(`/en/app/crew/t/${docs}`, { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    const box = p.getByTestId('crew-follow-up-input');
    await expect(box).toHaveValue('Link it from the sidebar too', { timeout: 30_000 });
    const send = p.getByTestId('crew-follow-up-send');
    await send.scrollIntoViewIfNeeded();
    expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await settle(p);
      await p.screenshot({ path: test.info().outputPath('crew-follow-draft-390-dark.png') });
      await check(p, 'crew follow-up draft 390 dark', { tap: true });
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
});
