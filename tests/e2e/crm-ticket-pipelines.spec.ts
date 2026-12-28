import { expect, test, type Page } from '@playwright/test';

/**
 * CRM: más de un pipeline de tickets (como HubSpot). En Ajustes se crea,
 * renombra y borra un pipeline con sus etapas; en la lista se elige el
 * pipeline del tablero y la tabla; el alta va al pipeline que se mira; en la
 * ficha el ticket se pasa a otro pipeline. 390px sin scroll lateral.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };

test.describe.configure({ timeout: 180_000 });

interface Stage {
  id: string;
  name: string;
  kind: 'open' | 'closed';
}
interface Pipeline {
  id: string;
  name: string;
  stages: Stage[];
}
interface Ticket {
  id: string;
  stage_id: string;
  pipeline_id: string;
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    // El 409 de borrar un pipeline con tickets es parte de la prueba.
    if (r.url().includes('/api/') && r.status() >= 400 && r.status() !== 409) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return errors;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
}

const pipelinesOf = async (page: Page) =>
  ((await (await page.request.get('/api/crm/ticket-pipelines')).json()) as { rows: Pipeline[] }).rows;

test('pipelines de tickets: crear, elegir en tablero y tabla, alta en el pipeline, mover un ticket y borrar', async ({ page }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const pipeName = `Billing ${tag}`;
  const renamed = `Finance ${tag}`;
  const ticketName = `Refund ${tag}`;
  let createdPipeline: Pipeline | undefined;

  try {
    // Ajustes › Ventas: agregar un pipeline (nace con las etapas de fábrica) y renombrarlo.
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const editor = page.getByTestId('ticket-pipelines');
    await editor.getByTestId('ticket-pipeline-new').fill(pipeName);
    await editor.getByTestId('ticket-pipeline-add').click();
    await expect(editor.getByTestId('ticket-pipeline-name')).toHaveValue(pipeName, NAV);
    await expect(editor.getByTestId('ticket-stages').locator('li')).toHaveCount(4);
    createdPipeline = (await pipelinesOf(page)).find((p) => p.name === pipeName);
    expect(createdPipeline).toBeTruthy();
    await editor.getByTestId('ticket-pipeline-name').fill(renamed);
    await editor.getByTestId('ticket-pipeline-name').press('Enter');
    await expect.poll(async () => (await pipelinesOf(page)).find((p) => p.id === createdPipeline!.id)?.name).toBe(renamed);
    await expect(editor.getByTestId('ticket-pipeline-select').locator('option', { hasText: renamed })).toHaveCount(1);
    const mine = (await pipelinesOf(page)).find((p) => p.id === createdPipeline!.id)!;
    const first = (await pipelinesOf(page))[0];

    // Tablero: el menú de pipeline (Esc lo cierra) lleva al pipeline nuevo, con sus etapas como columnas.
    await page.goto('/en/app/crm/tickets?view=board', { waitUntil: 'networkidle' });
    const menuBtn = page.getByTestId('pipeline-menu');
    await menuBtn.click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(menuBtn).toBeFocused();
    await menuBtn.click();
    await page.getByRole('menuitem', { name: renamed }).click();
    await expect(page).toHaveURL(new RegExp(`pipeline=${encodeURIComponent(mine.id)}`), NAV);
    await expect(page.getByTestId('tickets-board-col')).toHaveCount(mine.stages.length, NAV);
    await expect(page.locator(`[data-testid="tickets-board-col"][data-stage="${mine.stages[0].id}"]`)).toBeVisible();

    // Alta desde el tablero de ese pipeline: el formulario lo trae elegido.
    await page.getByTestId('ticket-new').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('ticket-form-pipeline')).toHaveValue(mine.id);
    await dialog.getByTestId('ticket-form-name').fill(ticketName);
    await dialog.locator('button[type="submit"]').click();
    await page.waitForURL(/\/app\/crm\/tickets\/[^/?]+/, NAV);
    const id = page.url().split('/app/crm/tickets/')[1].split(/[?#]/)[0];
    const created = (await (await page.request.get(`/api/crm/tickets/${id}`)).json()) as Ticket;
    expect(created.pipeline_id).toBe(mine.id);
    expect(created.stage_id).toBe(mine.stages[0].id);
    await expect(page.getByTestId('ticket-pipeline-fact')).toHaveText(renamed);
    // El camino de etapas es el del pipeline del ticket.
    await expect(page.getByTestId('lead-path-step')).toHaveCount(mine.stages.length);

    // Tabla filtrada por pipeline: está; en el primero, no.
    await page.goto(`/en/app/crm/tickets?pipeline=${mine.id}&q=${tag}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('ticket-row')).toHaveCount(1, NAV);
    await page.goto(`/en/app/crm/tickets?pipeline=${first.id}&q=${tag}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('ticket-row')).toHaveCount(0, NAV);

    // Borrar un pipeline con tickets no se puede (avisa).
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    await editor.getByTestId('ticket-pipeline-select').selectOption(mine.id);
    await editor.getByTestId('ticket-pipeline-delete').click();
    await expect(editor.locator('.form-error')).toBeVisible(NAV);

    // Ficha: el pipeline es una propiedad; pasarlo al primero lo lleva a su primera etapa abierta.
    await page.goto(`/en/app/crm/tickets/${id}`, { waitUntil: 'networkidle' });
    const row = page.locator('.prop-row[data-prop="pipelineId"]').first();
    await row.locator('button').first().click();
    await row.locator('select').selectOption(first.id);
    const firstOpen = first.stages.find((s) => s.kind === 'open')!;
    await expect.poll(async () => ((await (await page.request.get(`/api/crm/tickets/${id}`)).json()) as Ticket).stage_id, NAV).toBe(firstOpen.id);
    await expect(page.getByTestId('ticket-pipeline-fact')).toHaveText(first.name, NAV);

    // Ya sin tickets, el pipeline se borra desde Ajustes.
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    await editor.getByTestId('ticket-pipeline-select').selectOption(mine.id);
    await editor.getByTestId('ticket-pipeline-delete').click();
    await expect(editor.getByTestId('ticket-pipeline-select').locator('option', { hasText: renamed })).toHaveCount(0, NAV);
    await expect.poll(async () => (await pipelinesOf(page)).some((p) => p.id === mine.id)).toBe(false);
    createdPipeline = undefined;
    await page.request.delete(`/api/crm/tickets/${id}`);

    expect(errors).toEqual([]);
  } finally {
    // Sin restos para otras pruebas que miran el primer pipeline.
    if (createdPipeline) {
      const p = (await pipelinesOf(page)).find((x) => x.id === createdPipeline!.id);
      if (p) {
        const rows = ((await (await page.request.get(`/api/crm/tickets?pipelineId=${p.id}&pageSize=200`)).json()) as { rows: Ticket[] }).rows;
        for (const r of rows) await page.request.delete(`/api/crm/tickets/${r.id}`);
        await page.request.delete(`/api/crm/ticket-pipelines/${p.id}`);
      }
    }
  }
});

test('pipelines de tickets a 390px: ajustes, menú y tablero sin scroll lateral', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ticket-pipelines')).toBeVisible(NAV);
  await page.getByTestId('ticket-pipelines').scrollIntoViewIfNeeded();
  await noHorizontalScroll(page);
  await page.goto('/en/app/crm/tickets?view=board', { waitUntil: 'networkidle' });
  await page.getByTestId('pipeline-menu').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await noHorizontalScroll(page);
  // Clic afuera lo cierra.
  await page.mouse.click(5, 300);
  await expect(page.getByRole('menu')).toHaveCount(0);
});
