import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

/**
 * CRM, boards de leads y de tickets: "Deshacer" después de mover una tarjeta,
 * como en el board de deals (#1966).
 *
 * - Mover con el select "Mover a" entre dos etapas abiertas muestra el toast
 *   "X moved to Y"; Undo la vuelve a su columna y a su lugar, y se guarda.
 * - ⌘Z / Ctrl+Z hace lo mismo mientras está el toast.
 * - A una etapa cerrada (ticket) o de descalificado (lead) no hay
 *   toast: esas tienen su propio camino de vuelta.
 *
 * Corre en Actual claro a 1280 y en Líquido oscuro a 390 (toast dentro de la
 * pantalla, botones de 40px, sin scroll lateral). Cada caso usa un usuario y
 * un workspace propios.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test.describe.configure({ timeout: 150_000 });

type Look = 'current' | 'liquid';
const COMBOS: Array<[Look, 'light' | 'dark', number]> = [
  ['current', 'light', 1280],
  ['liquid', 'dark', 390],
];

async function setup(browser: Browser, baseURL: string, look: Look, theme: 'light' | 'dark', width: number) {
  const email = `board-undo-${uid()}@crm-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width <= 390 ? 844 : 900 } });
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL },
    { name: 'zs_theme', value: theme, url: baseURL },
  ]);
  const req = ctx.request;
  const onb = await req.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Undo', locale: 'en', apps: ['crm'] } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await req.post('/api/tours', { data: { kind: 'off', off: true } });
  expect((await req.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 500) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return { ctx, page, errors };
}

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
}

/** El toast entra en la pantalla y sus botones miden al menos 40px. */
async function toastFits(page: Page, toast: Locator) {
  const box = (await toast.boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  // Mientras el toast sube (ui-rise) la caja sale de una transformación y puede
  // medir 39.9999: se espera a que termine la animación y se tolera el redondeo.
  await toast.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  for (const b of await toast.getByRole('button').all()) {
    const bb = (await b.boundingBox())!;
    expect(bb.height).toBeGreaterThanOrEqual(39.99);
    expect(bb.width).toBeGreaterThanOrEqual(39.99);
  }
}

/** Nombres de las tarjetas de una columna, en orden. */
async function names(col: Locator, nameTestId: string) {
  return col.getByTestId(nameTestId).allInnerTexts();
}

for (const [look, theme, width] of COMBOS) {
  test(`leads: deshacer un movimiento del board (${look}, ${theme}, ${width})`, async ({ browser, baseURL }) => {
    const { ctx, page, errors } = await setup(browser, baseURL!, look, theme, width);
    const tag = uid();
    const made: Array<{ id: string; name: string }> = [];
    for (const n of ['A', 'B', 'C']) {
      const name = `Ld ${n} ${tag}`;
      const res = await ctx.request.post('/api/crm/leads', { data: { name } });
      expect(res.status()).toBe(201);
      made.push({ id: ((await res.json()) as { id: string }).id, name });
    }
    const stageOf = async (id: string) => ((await (await ctx.request.get(`/api/crm/leads/${id}`)).json()) as { stage_id: string }).stage_id;

    await page.goto('/en/app/crm/leads?view=board', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-look', look);
    const board = page.getByTestId('leads-board');
    const open = board.locator('[data-testid="leads-board-col"][data-kind="open"]');
    expect(await open.count()).toBeGreaterThanOrEqual(2);
    const first = open.nth(0);
    const second = open.nth(1);
    const firstId = (await first.getAttribute('data-stage'))!;
    const secondId = (await second.getAttribute('data-stage'))!;
    const before = await names(first, 'lead-card-name');
    expect(before).toHaveLength(3);
    // La del medio: así se ve que vuelve a su lugar y no arriba.
    const middle = made.find((m) => m.name === before[1])!;
    const card = page.getByTestId('lead-card').filter({ has: page.getByRole('link', { name: middle.name, exact: true }) });
    const select = card.locator('select.kb-move');
    const toast = page.getByTestId('board-undo-toast');

    // 1. Mover y deshacer con el botón.
    expect(await stageOf(middle.id)).toBe(firstId);
    await select.selectOption(secondId);
    await expect.poll(() => stageOf(middle.id)).toBe(secondId);
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(middle.name);
    await toastFits(page, toast);
    await noHorizontalScroll(page);
    await toast.getByTestId('board-undo').click();
    await expect(toast).toHaveCount(0);
    await expect.poll(() => stageOf(middle.id)).toBe(firstId);
    await expect.poll(() => names(first, 'lead-card-name')).toEqual(before);

    // 2. Mover y deshacer con el teclado.
    await select.selectOption(secondId);
    await expect.poll(() => stageOf(middle.id)).toBe(secondId);
    await expect(toast).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(toast).toHaveCount(0);
    await expect.poll(() => stageOf(middle.id)).toBe(firstId);
    await expect.poll(() => names(first, 'lead-card-name')).toEqual(before);

    // 3. Sigue igual después de recargar.
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => names(first, 'lead-card-name')).toEqual(before);

    // 4. A descalificado (pide el motivo) no hay toast.
    const disq = board.locator('[data-testid="leads-board-col"][data-kind="disqualified"]');
    await select.selectOption((await disq.getAttribute('data-stage'))!);
    await page.getByTestId('leads-board-disqualify-reason').fill('No budget');
    await page.getByTestId('leads-board-disqualify-reason').press('Enter');
    await expect.poll(() => stageOf(middle.id)).not.toBe(firstId);
    await expect(toast).toHaveCount(0);

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`tickets: deshacer un movimiento del board (${look}, ${theme}, ${width})`, async ({ browser, baseURL }) => {
    const { ctx, page, errors } = await setup(browser, baseURL!, look, theme, width);
    const tag = uid();
    const made: Array<{ id: string; name: string }> = [];
    for (const n of ['A', 'B', 'C']) {
      const name = `Tk ${n} ${tag}`;
      const res = await ctx.request.post('/api/crm/tickets', { data: { name, priority: 'low' } });
      expect(res.status()).toBe(201);
      made.push({ id: ((await res.json()) as { id: string }).id, name });
    }
    const stageOf = async (id: string) => ((await (await ctx.request.get(`/api/crm/tickets/${id}`)).json()) as { stage_id: string }).stage_id;

    await page.goto('/en/app/crm/tickets?view=board', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-look', look);
    const board = page.getByTestId('tickets-board');
    const open = board.locator('[data-testid="tickets-board-col"][data-kind="open"]');
    expect(await open.count()).toBeGreaterThanOrEqual(2);
    const first = open.nth(0);
    const firstId = (await first.getAttribute('data-stage'))!;
    const secondId = (await open.nth(1).getAttribute('data-stage'))!;
    const before = await names(first, 'ticket-card-name');
    expect(before).toHaveLength(3);
    const middle = made.find((m) => m.name === before[1])!;
    const card = page.getByTestId('ticket-card').filter({ has: page.getByTestId('ticket-card-name').filter({ hasText: middle.name }) });
    const select = card.getByTestId('ticket-card-move');
    const toast = page.getByTestId('board-undo-toast');

    // 1. Mover y deshacer con el botón.
    expect(await stageOf(middle.id)).toBe(firstId);
    await select.selectOption(secondId);
    await expect.poll(() => stageOf(middle.id)).toBe(secondId);
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(middle.name);
    await toastFits(page, toast);
    await noHorizontalScroll(page);
    await toast.getByTestId('board-undo').click();
    await expect(toast).toHaveCount(0);
    await expect.poll(() => stageOf(middle.id)).toBe(firstId);
    await expect.poll(() => names(first, 'ticket-card-name')).toEqual(before);

    // 2. Con el teclado.
    await select.selectOption(secondId);
    await expect.poll(() => stageOf(middle.id)).toBe(secondId);
    await expect(toast).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(toast).toHaveCount(0);
    await expect.poll(() => stageOf(middle.id)).toBe(firstId);
    // Vuelve a su lugar también al recargar (deshacer repone la posición guardada).
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => names(first, 'ticket-card-name')).toEqual(before);

    // 3. La × lo cierra sin deshacer.
    await select.selectOption(secondId);
    await expect(toast).toBeVisible();
    await toast.getByRole('button', { name: 'Dismiss' }).click();
    await expect(toast).toHaveCount(0);
    await expect.poll(() => stageOf(middle.id)).toBe(secondId);

    // 4. A cerrado no hay toast.
    const closed = board.locator('[data-testid="tickets-board-col"][data-kind="closed"]').first();
    await card.getByTestId('ticket-card-move').selectOption((await closed.getAttribute('data-stage'))!);
    await expect.poll(() => stageOf(middle.id)).not.toBe(secondId);
    await expect(toast).toHaveCount(0);

    expect(errors).toEqual([]);
    await ctx.close();
  });
}
