import { expect, test, type APIRequestContext } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: "Use on your computer" arriba del diff. Baja el diff como .patch (el mismo texto que guarda la tarea), lo copia,
 * muestra `git apply <archivo>` y, con el PR abierto, el comando para traer la rama. Esc cierra el panel y devuelve el
 * foco al botón. A 390 en oscuro y en los cinco aspectos: sin scroll de costado y botones de 40px.
 */
test.setTimeout(300_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const statusOf = async (r: APIRequestContext, id: string) => ((await (await r.get(`/api/crew/tasks/${id}`)).json()) as { task?: { status: string } }).task?.status;

test('los cambios de una tarea se bajan como .patch y la rama se trae con un comando', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-patch-${tag}@crew-patch-e2e.test`;
  const repo = 'acme/patch';
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Crew patch', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: [repo] } }));
  const { task } = await ok<{ task: { id: string } }>(r.post('/api/crew/tasks', { data: { repo, title: 'Getting started', prompt: 'Add a getting started section to the README.' } }));
  await expect.poll(() => statusOf(r, task.id), { timeout: 90_000 }).toBe('done');
  const { patch } = await ok<{ patch: string }>(r.get(`/api/crew/tasks/${task.id}/diff`));
  expect(patch).toContain('diff --git a/README.md b/README.md');

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL!).origin });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff')).toBeVisible({ timeout: 60_000 });
  const toggle = page.getByTestId('crew-local-toggle');
  await expect(toggle).toHaveText('Use on your computer');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('crew-local-panel')).toHaveCount(0);
  await toggle.click();
  const panel = page.getByTestId('crew-local-panel');
  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByTestId('crew-local-apply-cmd')).toHaveText(/^git apply crew-[A-Za-z0-9._-]+\.patch$/);
  // Sin PR la rama no está en GitHub: no hay comando para traerla.
  await expect(panel.getByTestId('crew-local-checkout-cmd')).toHaveCount(0);

  // El archivo bajado es el diff entero, con el nombre que dice el comando.
  const [download] = await Promise.all([page.waitForEvent('download'), panel.getByTestId('crew-local-download').click()]);
  const file = download.suggestedFilename();
  expect(await panel.getByTestId('crew-local-apply-cmd').innerText()).toBe(`git apply ${file}`);
  expect(await readFile((await download.path())!, 'utf8')).toBe(patch);

  await panel.getByTestId('crew-local-copy-patch').click();
  await expect(panel.getByTestId('crew-local-status')).toHaveText('Patch copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(patch);
  await panel.getByTestId('crew-local-apply-copy').click();
  await expect(panel.getByTestId('crew-local-status')).toHaveText('Command copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`git apply ${file}`);
  await page.screenshot({ path: test.info().outputPath('crew-patch-1280-light.png') });

  // Esc cierra y el foco vuelve al botón (y la página no se va a la lista).
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/crew/t/${task.id}`));

  // Con el PR abierto la rama está en GitHub: el comando para traerla.
  await ok(r.post(`/api/crew/tasks/${task.id}/pr`, { data: {} }));
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await page.getByTestId('crew-local-toggle').click();
  const branch = (await page.getByTestId('crew-branch').innerText()).split('→')[1].trim();
  await expect(page.getByTestId('crew-local-checkout-cmd')).toHaveText(`git fetch origin ${branch} && git switch ${branch}`);
  await page.getByTestId('crew-local-checkout-copy').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`git fetch origin ${branch} && git switch ${branch}`);
  await expect(page.getByTestId('crew-local-behind')).toHaveCount(0);

  // Un seguimiento sin subir al PR: la rama de GitHub quedó atrás y el panel lo dice.
  await ok(r.post(`/api/crew/tasks/${task.id}/follow-up`, { data: { prompt: 'Also mention how to run the tests.' } }));
  await expect
    .poll(
      async () => {
        const t = ((await (await r.get(`/api/crew/tasks/${task.id}`)).json()) as { task?: { status: string; round: number } }).task;
        return t?.round === 1 ? t.status : '';
      },
      { timeout: 90_000 },
    )
    .toBe('done');
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await page.getByTestId('crew-local-toggle').click();
  await expect(page.getByTestId('crew-local-behind')).toBeVisible();
  await ctx.close();

  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    await p.getByTestId('crew-tab-changes').click();
    const btn = p.getByTestId('crew-local-toggle');
    await expect(btn).toBeVisible({ timeout: 60_000 });
    await btn.click();
    const box = p.getByTestId('crew-local-panel');
    await expect(box).toBeVisible();
    for (const b of await box.locator('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await box.scrollIntoViewIfNeeded();
      await settle(p);
      await p.screenshot({ path: test.info().outputPath('crew-patch-390-dark.png') });
      await check(p, 'crew patch export 390 dark', { tap: true });
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
  await setup.close();
});
