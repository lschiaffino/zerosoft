import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Board de deals: después de pasar un deal a otra etapa abierta sale un toast
 * "Deshacer" (y ⌘Z / Ctrl+Z). Deshacer lo vuelve a la etapa de antes y el paso
 * equivocado no queda en el historial de etapas. Un workspace propio; datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function history(dealId: string): Promise<Array<{ stage_id: string; open: boolean }>> {
  const c = e2eDb();
  const r = await c.execute({
    sql: 'SELECT stage_id, exited_at FROM crm_deal_stage_history WHERE deal_id = ? ORDER BY entered_at ASC, rowid ASC',
    args: [dealId],
  });
  c.close();
  return r.rows.map((row) => ({ stage_id: String(row.stage_id), open: row.exited_at === null }));
}

/** Pasa el deal a `stage`: en la compu con el menú M, en el teléfono con "Move to…" de la card. */
async function moveCard(page: Page, name: string, stage: string, phone: boolean) {
  const card = page.locator('.kb-card', { hasText: name });
  if (phone) {
    await card.locator('select.kb-move').selectOption({ label: stage });
    return;
  }
  await card.focus();
  await page.keyboard.press('m');
  await page.getByTestId('kb-move-menu').getByRole('menuitem', { name: stage }).click();
}

test('board: Deshacer vuelve el deal a su etapa y limpia el historial', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `undo-${tag}@crm-undo-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Undo', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  const p = (await ok<{ id: string }>(r.post('/api/crm/pipelines', { data: { name: `Undo ${tag}` } }))).id;
  const from = await ok<{ id: string }>(r.post(`/api/crm/pipelines/${p}/stages`, { data: { name: `Discovery ${tag}`, probability: 20 } }));
  const to = await ok<{ id: string }>(r.post(`/api/crm/pipelines/${p}/stages`, { data: { name: `Proposal ${tag}`, probability: 50 } }));
  const name = `Alpha ${tag}`;
  const deal = await ok<{ id: string }>(r.post('/api/crm/deals', { data: { name, pipelineId: p, stageId: from.id, amount: 1000, currency: 'USD' } }));
  await setup.close();

  const inStage = (page: Page, stageId: string) => page.locator(`.kb-cards[data-stage-id="${stageId}"] .kb-card`, { hasText: name });

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(ctx, baseURL!, theme);
    const page = await ctx.newPage();
    await page.goto(`/en/app/crm/deals?pipeline=${p}`);
    await expect(inStage(page, from.id)).toHaveCount(1, { timeout: 60_000 });

    // Mover: el toast dice qué pasó y ofrece deshacer.
    const moved = page.waitForResponse((res) => res.url().includes(`/api/crm/deals/${deal.id}/move`) && res.request().method() === 'POST');
    await moveCard(page, name, `Proposal ${tag}`, phone);
    expect((await moved).ok()).toBe(true);
    const toast = page.getByTestId('board-undo-toast');
    await expect(toast).toContainText(`${name} moved to Proposal ${tag}`);
    await expect(inStage(page, to.id)).toHaveCount(1);
    for (const b of await toast.getByRole('button').all()) {
      const box = await b.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(40);
      expect(box!.width).toBeGreaterThanOrEqual(40);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`toast-${phone ? 390 : 1280}-${theme}.png`) });

    // Deshacer: vuelve a la etapa de antes, el toast se va y el historial queda como si nada.
    const undone = page.waitForResponse((res) => res.url().includes(`/api/crm/deals/${deal.id}/move`) && res.request().method() === 'POST');
    await page.getByTestId('board-undo').click();
    expect((await undone).ok()).toBe(true);
    await expect(inStage(page, from.id)).toHaveCount(1);
    await expect(toast).toBeHidden();
    await expect(page.getByTestId('board-announce')).toContainText(`${name} is back in Discovery ${tag}`);
    await expect.poll(() => history(deal.id)).toEqual([{ stage_id: from.id, open: true }]);

    // ⌘Z / Ctrl+Z hace lo mismo mientras está el toast.
    await moveCard(page, name, `Proposal ${tag}`, phone);
    await expect(toast).toBeVisible();
    await expect(inStage(page, to.id)).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(inStage(page, from.id)).toHaveCount(1);
    await expect(toast).toBeHidden();
    await expect.poll(() => history(deal.id)).toEqual([{ stage_id: from.id, open: true }]);
    await ctx.close();
  }

  // Los cinco aspectos a 390: el toast se ve, se cierra con la × y la página no corre de costado.
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const page = await ctx.newPage();
  let at = from.id;
  for (const look of LOOKS) {
    await ok(ctx.request.put('/api/profile/look', { data: { look } }));
    await page.goto(`/en/app/crm/deals?pipeline=${p}`);
    await expect(page.locator('html')).toHaveAttribute('data-look', look);
    await expect(inStage(page, at)).toHaveCount(1, { timeout: 60_000 });
    const next = at === from.id ? to : from;
    await moveCard(page, name, next === to ? `Proposal ${tag}` : `Discovery ${tag}`, true);
    const toast = page.getByTestId('board-undo-toast');
    await expect(toast).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await toast.getByRole('button', { name: 'Dismiss' }).click();
    await expect(toast).toBeHidden();
    await expect(inStage(page, next.id)).toHaveCount(1);
    at = next.id;
  }
  await ctx.close();
});
