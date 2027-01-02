import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: en Cambios, las líneas sin cambios que el diff no trae se abren con un botón (como en GitHub). Con el corredor
 * falso el diff agrega una sección después de la línea 3 del README, y el README de la rama base sigue con 4 líneas más
 * (lib/crew/github FAKE_BASE_README): "Mostrar más líneas" al final las trae con sus dos números y el botón se va.
 * Una persona propia.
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

test('las líneas sin cambios del final del archivo se abren desde el diff', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-ctx-${tag}@crew-ctx-e2e.test`;
  const repo = 'acme/context';
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Crew context', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: [repo] } }));
  const { task } = await ok<{ task: { id: string } }>(r.post('/api/crew/tasks', { data: { repo, title: 'Getting started', prompt: 'Add a getting started section to the README.' } }));
  await expect.poll(() => statusOf(r, task.id), { timeout: 90_000 }).toBe('done');

  // La API: el archivo del commit base, solo del diff.
  const base = await ok<{ file: { text: string } }>(r.get(`/api/crew/tasks/${task.id}/diff?path=README.md`));
  expect(base.file.text).toContain('MIT.');
  expect((await r.get(`/api/crew/tasks/${task.id}/diff?path=package.json`)).status()).toBe(404);

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  const diff = page.getByTestId('crew-diff');
  await expect(diff).toBeVisible({ timeout: 60_000 });
  const more = diff.getByTestId('crew-diff-more-down');
  await expect(more).toHaveText(/Show more lines/);
  await page.screenshot({ path: test.info().outputPath('crew-diff-context-1280-light-before.png') });
  await more.click();
  const lines = diff.getByTestId('crew-diff-more-line');
  await expect(lines).toHaveCount(4);
  await expect(lines.last()).toContainText('MIT.');
  // Número viejo 7, nuevo 11 (el diff agregó 4 líneas arriba).
  await expect(lines.last().locator('td.cw-ln').first()).toHaveText('7');
  await expect(lines.last().locator('td.cw-ln').nth(1)).toHaveText('11');
  // No queda nada oculto: sin botones. Y esas líneas no llevan + para notas.
  await expect(diff.getByTestId('crew-diff-more')).toHaveCount(0);
  // El botón se fue: el foco queda en el código del archivo, no vuelve al principio de la página.
  await expect(diff.locator('.cw-diff-scroll').first()).toBeFocused();
  await expect(lines.locator('[data-testid="crew-note-add"]')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('crew-diff-context-1280-light-after.png') });
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: sin scroll de costado y botones de 40px.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    await p.getByTestId('crew-tab-changes').click();
    const btn = p.getByTestId('crew-diff-more-down');
    await expect(btn).toBeVisible({ timeout: 60_000 });
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await btn.scrollIntoViewIfNeeded();
      await settle(p);
      await p.screenshot({ path: test.info().outputPath('crew-diff-context-390-dark-before.png') });
      await check(p, 'crew diff context 390 dark', { tap: true });
      await btn.click();
      await expect(p.getByTestId('crew-diff-more-line')).toHaveCount(4);
      expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await p.screenshot({ path: test.info().outputPath('crew-diff-context-390-dark-after.png') });
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
  await setup.close();
});
