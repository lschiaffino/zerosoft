import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM, board de leads: descalificar un lead desde el tablero.
 *
 * - Con el select "Mover a" de la card (el camino de teclado y del teléfono),
 *   llevarla a la columna de descalificados abre el diálogo del motivo, como el
 *   botón Descalificar. Esc cancela y la card queda donde estaba; con motivo, la
 *   card pasa a la columna, se guarda el motivo y sobrevive a recargar. Volver a
 *   una etapa abierta borra el motivo (igual que Reabrir).
 * - Desde la vista previa que abre la card (escritorio), Descalificar mueve la
 *   card de columna sin recargar.
 *
 * Corre en Actual (claro, 1280 y 390) y en otros dos aspectos en oscuro. El
 * aspecto es de la cuenta: cada caso usa un usuario y un workspace propios.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test.describe.configure({ timeout: 150_000 });

type Look = 'current' | 'lines' | 'liquid';

async function setup(browser: Browser, baseURL: string, look: Look, theme: 'light' | 'dark', width: number) {
  const email = `leads-disq-${uid()}@crm-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width <= 390 ? 844 : 900 } });
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL },
    { name: 'zs_theme', value: theme, url: baseURL },
  ]);
  const req = ctx.request;
  const onb = await req.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Leads', locale: 'en', apps: ['crm'] } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await req.post('/api/tours', { data: { kind: 'off', off: true } });
  expect((await req.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
  const name = `Ld ${uid()}`;
  const res = await req.post('/api/crm/leads', { data: { name } });
  expect(res.status()).toBe(201);
  const lead = (await res.json()) as { id: string };
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 500) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return { ctx, page, lead, name, errors };
}

async function readLead(page: Page, id: string) {
  const res = await page.request.get(`/api/crm/leads/${id}`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as { stage_id: string; disqualify_reason: string | null };
}

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
}

async function openBoard(page: Page, look: Look, name: string) {
  await page.goto('/en/app/crm/leads?view=board', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-look', look);
  const board = page.getByTestId('leads-board');
  // Desde la página (no desde el board): así sirve también como `has` de una columna.
  const card = page.getByTestId('lead-card').filter({ has: page.getByRole('link', { name, exact: true }) });
  await expect(card).toBeVisible();
  const cols = board.getByTestId('leads-board-col');
  const disqCol = board.locator('[data-testid="leads-board-col"][data-kind="disqualified"]');
  const disqId = (await disqCol.getAttribute('data-stage'))!;
  expect(disqId).toBeTruthy();
  const col = (stageId: string) => board.locator(`[data-testid="leads-board-col"][data-stage="${stageId}"]`);
  return { board, card, cols, col, disqCol, disqId };
}

const COMBOS: Array<[Look, 'light' | 'dark', number]> = [
  ['current', 'light', 1280],
  ['current', 'light', 390],
  ['lines', 'dark', 1280],
  ['liquid', 'dark', 390],
];

for (const [look, theme, width] of COMBOS) {
  test(`board de leads: Mover a descalificado pide el motivo (${look} ${theme} ${width})`, async ({ browser, baseURL }) => {
    const { ctx, page, lead, name, errors } = await setup(browser, baseURL!, look, theme, width);
    try {
      const { card, cols, col, disqCol, disqId } = await openBoard(page, look, name);
      await expect(cols.filter({ has: card })).toHaveCount(1);
      const fromId = (await cols.filter({ has: card }).getAttribute('data-stage'))!;
      // Por id de etapa: la columna de origen sigue siendo la misma después de mover la card.
      const fromCol = col(fromId);
      expect(await fromCol.getAttribute('data-kind')).toBe('open');
      const move = card.getByRole('combobox');

      // Cancelar: Esc cierra el diálogo y la card no se mueve.
      await move.selectOption(disqId);
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const reason = dialog.getByTestId('leads-board-disqualify-reason');
      await expect(reason).toBeFocused();
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      await noHorizontalScroll(page);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(fromCol.getByTestId('lead-card').filter({ has: page.getByRole('link', { name, exact: true }) })).toBeVisible();
      await expect(move).toHaveValue(fromId);
      expect((await readLead(page, lead.id)).stage_id).toBe(fromId);

      // Con motivo: Enter descalifica, la card pasa a la columna y queda guardado.
      await move.selectOption(disqId);
      await expect(dialog).toBeVisible();
      await reason.fill('No budget');
      await reason.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(disqCol.getByTestId('lead-card').filter({ has: page.getByRole('link', { name, exact: true }) })).toBeVisible();
      await expect(fromCol.getByRole('link', { name, exact: true })).toHaveCount(0);
      await expect.poll(async () => readLead(page, lead.id)).toMatchObject({ stage_id: disqId, disqualify_reason: 'No budget' });
      await page.reload({ waitUntil: 'networkidle' });
      await expect(disqCol.getByRole('link', { name, exact: true })).toBeVisible();

      // Volver a una etapa abierta no pide nada y borra el motivo, como Reabrir.
      await card.getByRole('combobox').selectOption(fromId);
      await expect(fromCol.getByRole('link', { name, exact: true })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect.poll(async () => (await readLead(page, lead.id)).disqualify_reason ?? '').toBe('');
      await noHorizontalScroll(page);
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('board de leads: Descalificar desde la vista previa mueve la card sin recargar (current light 1280)', async ({ browser, baseURL }) => {
  const { ctx, page, lead, name, errors } = await setup(browser, baseURL!, 'current', 'light', 1280);
  try {
    const { card, disqCol, disqId } = await openBoard(page, 'current', name);
    // Un clic en la card (fuera del nombre y del select) abre la vista previa.
    const box = (await card.boundingBox())!;
    await card.click({ position: { x: box.width - 8, y: 8 } });
    const preview = page.getByTestId('record-preview');
    await expect(preview.getByRole('heading', { name })).toBeVisible();
    const actions = preview.getByTestId('preview-lead-actions');
    await actions.getByTestId('lead-disqualify').click();
    const reason = actions.getByRole('dialog').getByRole('textbox');
    await expect(reason).toBeFocused();
    await reason.fill('Wrong fit');
    await reason.press('Enter');
    await expect(actions.getByTestId('lead-reopen')).toBeVisible();
    await expect(disqCol.getByRole('link', { name, exact: true })).toBeVisible();
    await expect.poll(async () => readLead(page, lead.id)).toMatchObject({ stage_id: disqId, disqualify_reason: 'Wrong fit' });
    // Reabrir la devuelve a una columna abierta.
    await actions.getByTestId('lead-reopen').click();
    await expect(actions.getByTestId('lead-convert')).toBeVisible();
    await expect(disqCol.getByRole('link', { name, exact: true })).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
