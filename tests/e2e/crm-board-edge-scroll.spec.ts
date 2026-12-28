import { expect, test } from '@playwright/test';
import { setTheme } from './responsive-audit';

/**
 * Board de deals: arrastrar una card hasta el borde derecho del board lo
 * corre de costado, así se suelta en una etapa que no entraba en la pantalla.
 * Antes el board no se movía con la card agarrada y esa etapa quedaba
 * inalcanzable arrastrando. Un workspace propio; datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

for (const theme of ['light', 'dark'] as const) {
  test(`arrastrar al borde corre el board hasta una etapa fuera de la pantalla (${theme})`, async ({ browser, baseURL }, testInfo) => {
    test.setTimeout(240_000);
    const tag = uid();
    const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: `edge-${tag}@crm-edge-e2e.test`, url: baseURL! }]);
    await setTheme(ctx, baseURL!, theme);
    const r = ctx.request;
    await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Edge', locale: 'en', apps: ['crm'] } }));
    await r.post('/api/tours', { data: { kind: 'off', off: true } });
    const pipeline = await ok<{ id: string }>(r.post('/api/crm/pipelines', { data: { name: `Long ${tag}` } }));
    const stages: string[] = [];
    for (let i = 1; i <= 8; i++) {
      stages.push((await ok<{ id: string }>(r.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: `Step ${i}` } }))).id);
    }
    const deal = await ok<{ id: string }>(r.post('/api/crm/deals', { data: { name: `Far ${tag}`, pipelineId: pipeline.id, stageId: stages[0], amount: 10 } }));

    const page = await ctx.newPage();
    await page.goto(`/en/app/crm/deals?pipeline=${pipeline.id}`);
    const card = page.locator(`.kb-card[data-deal-id="${deal.id}"]`);
    await expect(card).toBeVisible();
    const lastCol = page.locator(`[data-stage-col="${stages[7]}"]`);
    const board = page.locator('.kb-board');
    const boardBox = (await board.boundingBox())!;
    // La última etapa arranca fuera del board visible.
    expect((await lastCol.boundingBox())!.x).toBeGreaterThan(boardBox.x + boardBox.width);

    // Se agarra la card por el cuerpo (el título es un link y no arrastra la card).
    const c = (await card.boundingBox())!;
    const y = c.y + c.height - 8;
    await page.mouse.move(c.x + 8, y);
    await page.mouse.down();
    const edgeX = Math.min(boardBox.x + boardBox.width, 1280) - 12;
    await page.mouse.move(c.x + 48, y, { steps: 4 });
    await expect(page.locator('.kb-card-ghost')).toBeVisible();
    await page.mouse.move(edgeX, y, { steps: 12 });
    // Con el puntero quieto en el borde, el board sigue corriéndose hasta mostrar la última etapa.
    await expect
      .poll(async () => {
        const b = await lastCol.boundingBox();
        return !!b && b.x + b.width <= boardBox.x + boardBox.width + 1;
      }, { timeout: 15_000 })
      .toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`edge-scroll-${theme}.png`) });
    const l = (await lastCol.boundingBox())!;
    await page.mouse.move(l.x + l.width / 2, l.y + 80, { steps: 8 });
    const moved = page.waitForResponse((res) => res.url().endsWith(`/api/crm/deals/${deal.id}/move`) && res.request().method() === 'POST');
    await page.mouse.up();

    await expect(lastCol.locator(`.kb-card[data-deal-id="${deal.id}"]`)).toBeVisible();
    // Guardado: el deal quedó en la última etapa.
    expect((await moved).ok()).toBe(true);
    expect((await ok<{ deal: { stage_id: string } }>(r.get(`/api/crm/deals/${deal.id}`))).deal.stage_id).toBe(stages[7]);
    await ctx.close();
  });
}
