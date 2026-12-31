import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Hiring: ordenar las preguntas del formulario de postulación (pestaña Formulario del editor del puesto). Las flechas
 * suben y bajan una pregunta, el foco se queda en la pregunta que se movió (en el borde pasa a la otra flecha), y al
 * guardar el orden queda en el puesto, que es el orden en que las ve quien se postula. Claro a 1280 y oscuro a 390,
 * sin scroll de costado.
 */

test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

type Job = { id: string; questions: Array<{ id: string }> };

async function jobWithQuestions(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/hiring/jobs', {
    data: {
      title: `Question order ${uid()}`,
      questions: [
        { id: 'qa', label: 'City', type: 'text', required: false, options: [] },
        { id: 'qb', label: 'Years of experience', type: 'number', required: true, options: [] },
        { id: 'qc', label: 'Can you start in a month?', type: 'yesno', required: false, options: [] },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { job: Job }).job.id;
}

async function openForm(page: Page, id: string) {
  await page.goto(`/en/app/hiring/jobs/${id}/edit?tab=form`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('hiring-question')).toHaveCount(3);
}

const order = (page: Page) => page.getByTestId('hiring-question').evaluateAll((els) => els.map((el) => el.getAttribute('data-question-id')));

test('Hiring: las flechas reordenan las preguntas del formulario y el orden se guarda', async ({ page, request }) => {
  test.setTimeout(120_000);
  const id = await jobWithQuestions(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openForm(page, id);

  const items = page.getByTestId('hiring-question');
  // En los bordes, la flecha que no lleva a ningún lado está deshabilitada.
  await expect(items.nth(0).getByTestId('hiring-question-up')).toBeDisabled();
  await expect(items.nth(2).getByTestId('hiring-question-down')).toBeDisabled();

  // Con el mouse: la primera baja un lugar.
  await items.nth(0).getByTestId('hiring-question-down').click();
  await expect.poll(() => order(page)).toEqual(['qb', 'qa', 'qc']);

  // Con el teclado: la del medio (qa) baja al final; el foco queda en la misma pregunta y, en el borde, pasa a la otra flecha.
  await items.nth(1).getByTestId('hiring-question-down').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => order(page)).toEqual(['qb', 'qc', 'qa']);
  const qa = page.locator('[data-question-id="qa"]');
  await expect(qa.getByTestId('hiring-question-up')).toBeFocused();
  // Enter de nuevo la sube: el foco sigue en la misma flecha de la misma pregunta.
  await page.keyboard.press('Enter');
  await expect.poll(() => order(page)).toEqual(['qb', 'qa', 'qc']);
  await expect(qa.getByTestId('hiring-question-up')).toBeFocused();

  const saved = page.waitForResponse((r) => r.url().endsWith(`/api/hiring/jobs/${id}`) && r.request().method() === 'PATCH');
  await page.getByTestId('hiring-questions-save').click();
  expect((await saved).ok()).toBe(true);

  const detail = (await (await request.get(`/api/hiring/jobs/${id}`)).json()) as { job: Job };
  expect(detail.job.questions.map((q) => q.id)).toEqual(['qb', 'qa', 'qc']);

  // Al volver a abrir, el orden guardado.
  await openForm(page, id);
  expect(await order(page)).toEqual(['qb', 'qa', 'qc']);
});

test('Hiring: las preguntas con flechas, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(120_000);
  const id = await jobWithQuestions(request);
  for (const [theme, width] of [
    ['light', 1280],
    ['dark', 390],
  ] as const) {
    const context = await browser.newContext({ baseURL });
    await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await openForm(page, id);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const last = page.getByTestId('hiring-question').last();
    const down = await last.getByTestId('hiring-question-down').boundingBox();
    expect(down!.x + down!.width).toBeLessThanOrEqual(width);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await info.attach(`hiring-question-order-${theme}-${width}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    expect(errors).toEqual([]);
    await context.close();
  }
});
