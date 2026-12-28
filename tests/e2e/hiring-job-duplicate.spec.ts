import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Hiring: duplicar un puesto desde su editor (lib/hiring/core.ts duplicateJob). La copia abre en el editor como
 * borrador, con el título elegido, el mismo formulario y las mismas etapas, y sin candidatos. El diálogo se confirma
 * con Enter y se cierra con Esc. Se ve bien claro a 1280 y oscuro a 390, sin scroll de costado.
 */

test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

type Job = { id: string; title: string; status: string; questions: Array<{ id: string }> };
type Detail = { job: Job; stages: Array<{ name: string; kind: string }> };

/** Puesto con una pregunta propia, una etapa extra y un candidato cargado a mano. */
async function sourceJob(request: APIRequestContext) {
  const title = `Duplicate source ${uid()}`;
  const res = await request.post('/api/hiring/jobs', {
    data: { title, department: 'Ops', description: 'Do things', questions: [{ id: 'city', label: 'City', type: 'text', required: false, options: [] }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const detail = (await res.json()) as Detail;
  const stages = await request.put(`/api/hiring/jobs/${detail.job.id}/stages`, {
    data: {
      stages: [
        { name: 'Applied', kind: 'applied' },
        { name: 'Take-home', kind: 'review', criteria: [{ id: 'quality', label: 'Quality' }], kit: ['Explain your choices'] },
        { name: 'Hired', kind: 'hired' },
      ],
    },
  });
  expect(stages.ok(), await stages.text()).toBe(true);
  const added = await request.post('/api/hiring/applications', { data: { jobId: detail.job.id, name: `Dup ${uid()}`, email: `dup-${uid()}@example.com` } });
  expect(added.ok(), await added.text()).toBe(true);
  return { id: detail.job.id, title };
}

async function openEditor(page: Page, id: string) {
  await page.goto(`/en/app/hiring/jobs/${id}/edit`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('hiring-duplicate-job')).toBeVisible();
}

test('Hiring: duplicar un puesto abre la copia en borrador con formulario y etapas, sin candidatos', async ({ page, request }) => {
  test.setTimeout(120_000);
  const src = await sourceJob(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openEditor(page, src.id);

  // Esc cierra sin crear nada.
  await page.getByTestId('hiring-duplicate-job').click();
  const dialog = page.getByTestId('hiring-duplicate-dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByTestId('hiring-duplicate-job').click();
  const name = dialog.getByRole('textbox');
  await expect(name).toBeFocused();
  // Arranca con el título del original, para no tipearlo de nuevo.
  await expect(name).toHaveValue(new RegExp(src.title));
  const copyTitle = `Duplicate copy ${uid()}`;
  await name.fill(copyTitle);
  const created = page.waitForResponse((r) => r.url().endsWith(`/api/hiring/jobs/${src.id}/duplicate`) && r.request().method() === 'POST');
  await name.press('Enter');
  const res = await created;
  expect(res.status()).toBe(201);
  const copy = (await res.json()) as Detail;
  await page.waitForURL(new RegExp(`/app/hiring/jobs/${copy.job.id}/edit`));
  await expect(page.locator('input[name="title"]')).toHaveValue(copyTitle);

  const detail = (await (await request.get(`/api/hiring/jobs/${copy.job.id}`)).json()) as Detail;
  expect(detail.job.status).toBe('draft');
  expect(detail.job.questions.map((q) => q.id)).toEqual(['city']);
  expect(detail.stages.map((s) => s.name)).toEqual(['Applied', 'Take-home', 'Hired']);
  const appsOf = async (jobId: string) => ((await (await request.get(`/api/hiring/applications?jobId=${jobId}`)).json()) as { applications: unknown[] }).applications;
  expect(await appsOf(src.id)).toHaveLength(1);
  expect(await appsOf(copy.job.id)).toHaveLength(0);

  // Aparece en la lista de puestos sin recargar a mano.
  await page.goto(`/en/app/hiring/jobs?q=${encodeURIComponent(copyTitle)}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('link', { name: new RegExp(copyTitle) })).toBeVisible();
});

test('Hiring: el diálogo de duplicar, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(120_000);
  const src = await sourceJob(request);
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
    await openEditor(page, src.id);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByTestId('hiring-duplicate-job').click();
    const dialog = page.getByTestId('hiring-duplicate-dialog');
    await expect(dialog).toBeVisible();
    const [box, confirm] = await Promise.all([dialog.boundingBox(), page.getByTestId('hiring-duplicate-confirm').boundingBox()]);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(confirm!.x + confirm!.width).toBeLessThanOrEqual(width);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await info.attach(`hiring-duplicate-${theme}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    expect(errors).toEqual([]);
    await context.close();
  }
});
