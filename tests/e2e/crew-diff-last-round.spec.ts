import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew › Cambios › "Última ronda" (como el "Last turn" de Codex): después de un seguimiento, ver solo los archivos que
 * cambió esa ronda. El corredor falso con "[docs]" deja README.md y docs/setup.md; el seguimiento cambia solo el README.
 * Sin seguimientos no hay selector. Una persona propia.
 */
test.setTimeout(300_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const taskOf = async (r: APIRequestContext, id: string) => ((await (await r.get(`/api/crew/tasks/${id}`)).json()) as { task?: { status: string; round: number } }).task;
const done = (r: APIRequestContext, id: string, round: number) =>
  expect.poll(async () => { const t = await taskOf(r, id); return t?.round === round ? t.status : ''; }, { timeout: 90_000 }).toBe('done');

test('Cambios: todos o solo la última ronda', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-lastround-${tag}@crew-lastround-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Last round', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  const { task } = await ok<{ task: { id: string } }>(r.post('/api/crew/tasks', { data: { repo: 'acme/web', title: `Docs ${tag}`, prompt: 'Add a getting started section [docs]' } }));
  await done(r, task.id, 0);

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  const files = page.locator('.cw-diff-file');

  // Sin seguimientos: el diff de siempre, sin selector.
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(files).toHaveCount(2, { timeout: 60_000 });
  await expect(page.getByTestId('crew-diff-scope')).toHaveCount(0);

  // Un seguimiento que solo toca el README.
  await page.getByTestId('crew-follow-up-input').fill('Mention the tests too [docs]');
  await page.getByTestId('crew-follow-up-send').click();
  await done(r, task.id, 1);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  const all = page.getByTestId('crew-diff-scope-all');
  const last = page.getByTestId('crew-diff-scope-last');
  await expect(all).toHaveText('All changes (2)', { timeout: 60_000 });
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(last).toHaveText('Last round (1)');
  await expect(files).toHaveCount(2);
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(files).toHaveCount(1);
  await expect(files.first()).toContainText('README.md');
  await expect(page.getByTestId('crew-diff-seen')).toContainText('of 1');
  await expect(page.getByTestId('crew-diff-reverted')).toHaveCount(0);
  await settle(page);
  await page.screenshot({ path: test.info().outputPath('crew-last-round-1280-light.png') });
  await all.click();
  await expect(files).toHaveCount(2);

  // Otro seguimiento sin "[docs]": saca docs/setup.md, que sale como devuelto a la rama base.
  await page.getByTestId('crew-follow-up-input').fill('Drop the setup page');
  await page.getByTestId('crew-follow-up-send').click();
  await done(r, task.id, 2);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(last).toHaveText('Last round (1)', { timeout: 60_000 });
  await last.click();
  await expect(page.getByTestId('crew-diff-reverted')).toContainText('docs/setup.md');
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: el selector entra, se toca y no hay scroll de costado.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    await p.getByTestId('crew-tab-changes').click();
    const lastBtn = p.getByTestId('crew-diff-scope-last');
    await expect(lastBtn).toBeVisible({ timeout: 60_000 });
    await lastBtn.click();
    await expect(p.getByTestId('crew-diff-reverted')).toBeVisible();
    for (const b of [p.getByTestId('crew-diff-scope-all'), lastBtn]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await settle(p);
      await p.screenshot({ path: test.info().outputPath('crew-last-round-390-dark.png') });
      await check(p, 'crew last round 390 dark', { tap: true });
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
});
