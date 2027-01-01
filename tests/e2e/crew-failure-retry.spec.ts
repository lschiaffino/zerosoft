import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: una tarea que falló dice qué hacer. Si la causa es de configuración (acá, la preparación del entorno del repo),
 * lleva a donde se arregla; "Volver a intentar" corre la misma ronda otra vez en la misma tarea y rama, y lo escrito
 * para el seguimiento no se pierde. Si falló el agente, manda a la terminal. Con el corredor falso: un entorno con
 * "[fail]" falla la preparación y un pedido con "[fail]" hace fallar al agente. Una persona propia.
 */
test.setTimeout(300_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

type Got = { status: string; round: number; error: string };
const taskOf = async (r: APIRequestContext, id: string) => ((await (await r.get(`/api/crew/tasks/${id}`)).json()) as { task?: Got }).task;

async function makeTask(r: APIRequestContext, repo: string, prompt: string, until: string): Promise<string> {
  const { task } = await ok<{ task: { id: string } }>(r.post('/api/crew/tasks', { data: { repo, title: prompt.slice(0, 40), prompt } }));
  await expect.poll(async () => (await taskOf(r, task.id))?.status, { timeout: 90_000 }).toBe(until);
  return task.id;
}

test('una tarea que falló lleva a donde se arregla y se vuelve a intentar en la misma tarea', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-retry-${tag}@crew-retry-e2e.test`;
  const repo = 'acme/retry';
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Crew retry', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: [repo] } }));

  // La preparación del entorno falla.
  await ok(r.put('/api/crew/repos', { data: { repo, setup: 'npm ci [fail]' } }));
  const id = await makeTask(r, repo, 'Add a getting started section to the README.', 'failed');
  expect((await taskOf(r, id))?.error).toBe('setup_failed');

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto(`/en/app/crew/t/${id}`, { waitUntil: 'networkidle' });
  const card = page.getByTestId('crew-failure');
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card).toHaveAttribute('data-code', 'setup_failed');
  await expect(card.getByTestId('crew-failure-fix')).toHaveAttribute('href', /\/app\/crew\/settings#cw-envs$/);
  const retry = card.getByTestId('crew-failure-retry');
  await expect(retry).toBeVisible();
  expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  // Qué hace "Volver a intentar" se lee en la tarjeta, no solo en un tooltip.
  const hint = card.getByTestId('crew-failure-hint');
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('same branch');
  await expect(retry).toHaveAttribute('aria-describedby', 'cw-failure-hint');
  await page.screenshot({ path: test.info().outputPath('crew-failure-1280-light.png') });

  // Lo que estaba escrito para el seguimiento pasa a la ronda nueva.
  const input = page.getByTestId('crew-follow-up-input');
  await input.fill('Also link it from the sidebar');

  // Se arregla el entorno y se vuelve a intentar: misma tarea, ronda 1 con el mismo pedido, y termina bien.
  await ok(r.put('/api/crew/repos', { data: { repo, setup: '' } }));
  await retry.click();
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await taskOf(r, id))?.round, { timeout: 30_000 }).toBe(1);
  await expect.poll(async () => (await taskOf(r, id))?.status, { timeout: 90_000 }).toBe('done');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-failure')).toHaveCount(0);
  const history = page.getByTestId('crew-history');
  await history.locator(':scope > summary').click();
  await expect(history.getByTestId('crew-turn')).toHaveCount(1);
  await expect(history.getByTestId('crew-turn').first()).toHaveAttribute('data-status', 'failed');
  await expect(history.getByTestId('crew-turn-current')).toContainText('Add a getting started section to the README.');
  await expect(page.getByTestId('crew-follow-up-input')).toHaveValue('Also link it from the sidebar', { timeout: 30_000 });
  await ctx.close();

  // El agente falla: el arreglo es mirar la terminal. A 390, en oscuro y en los cinco aspectos, sin scroll de costado.
  const broken = await makeTask(r, repo, 'Break the build on purpose [fail]', 'failed');
  expect((await taskOf(r, broken))?.error).toBe('agent_failed');
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto(`/en/app/crew/t/${broken}`, { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    const c = p.getByTestId('crew-failure');
    await expect(c).toBeVisible({ timeout: 60_000 });
    for (const b of [c.getByTestId('crew-failure-fix'), c.getByTestId('crew-failure-retry')]) {
      await expect(b).toBeVisible();
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }
    await expect(c.getByTestId('crew-failure-hint')).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await c.scrollIntoViewIfNeeded();
      await settle(p);
      await p.screenshot({ path: test.info().outputPath('crew-failure-390-dark.png') });
      await check(p, 'crew failure card 390 dark', { tap: true });
      await p.getByTestId('crew-tab-changes').click();
      await c.getByTestId('crew-failure-fix').click();
      await expect(p.getByTestId('crew-tab-terminal')).toHaveAttribute('aria-selected', 'true');
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
  await setup.close();
});
