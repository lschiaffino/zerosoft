import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';

/**
 * Tickets: vistas guardadas como en Contactos y Deals (pestañas, filtros, orden y columnas) y las vistas
 * por defecto del índice de HubSpot (Todos, Mis tickets abiertos, Abiertos). Workspace propio: las vistas y
 * los tickets de otros archivos no cambian lo que se cuenta acá.
 */
ownWorkspace('crm-tickets-views');
test.describe.configure({ timeout: 200_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };

interface Stage {
  id: string;
  kind: 'open' | 'closed';
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 500) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return errors;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
}

/** Elige un filtro y espera que la URL lo tenga (si React no había hidratado, se vuelve a elegir). */
async function chooseFilter(page: Page, testId: string, value: string, url: RegExp) {
  await expect(async () => {
    await page.getByTestId(testId).selectOption(value);
    await expect(page).toHaveURL(url, { timeout: 5_000 });
  }).toPass(NAV);
}

const row = (page: Page, name: string) => page.getByTestId('ticket-row').filter({ has: page.getByTestId('record-name').filter({ hasText: name }) });

test('vistas guardadas: filtros, orden y columnas se guardan, se reabren y salen en Todas las vistas', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  // La primera visita siembra las etapas.
  await page.goto('/en/app/crm/tickets');
  const stages = ((await (await request.get('/api/crm/ticket-stages')).json()) as { rows: Stage[] }).rows;
  const closed = stages.find((s) => s.kind === 'closed')!;
  const high = `High ${tag}`;
  const low = `Low ${tag}`;
  expect((await request.post('/api/crm/tickets', { data: { name: high, priority: 'high', source: 'email' } })).status()).toBe(201);
  expect((await request.post('/api/crm/tickets', { data: { name: low, priority: 'low', stageId: closed.id } })).status()).toBe(201);

  // Todos: los dos. Prioridad alta: la vista queda modificada y se guarda como una nueva.
  await page.goto('/en/app/crm/tickets?sv=all');
  await expect(page.getByTestId('view-tab-all')).toHaveClass(/active/, NAV);
  await expect(row(page, high)).toBeVisible(NAV);
  await expect(row(page, low)).toBeVisible();
  await chooseFilter(page, 'tickets-filter-priority', 'high', /priority=high/);
  await expect(row(page, low)).toHaveCount(0, NAV);
  await expect(page.getByTestId('view-modified')).toBeVisible();
  await page.getByTestId('view-save-as').click();
  const dialog = page.getByTestId('save-view-dialog');
  await dialog.getByTestId('save-view-name').fill(`Urgent work ${tag}`);
  await dialog.getByTestId('save-view-submit').click();
  await expect(dialog).toBeHidden(NAV);
  const saved = page.getByTestId('view-tab-saved').filter({ hasText: `Urgent work ${tag}` });
  await expect(saved).toHaveClass(/active/, NAV);
  await expect(page).toHaveURL(/sv=[0-9a-f-]{36}/);
  const svId = new URL(page.url()).searchParams.get('sv');

  // Columnas: sumar Fuente y sacar Etapa; Guardar las deja en la vista.
  await page.getByTestId('edit-columns-btn').click();
  const cols = page.getByTestId('edit-columns-dialog');
  await cols.getByTestId('edit-columns-option-source').check();
  await cols.getByTestId('edit-columns-option-stage').uncheck();
  await cols.getByTestId('edit-columns-apply').click();
  await expect(page.locator('[data-testid="tickets-table"] th[data-col="source"]')).toBeVisible(NAV);
  await page.getByTestId('view-save').click();
  await expect(page.getByTestId('view-modified')).toHaveCount(0, NAV);

  // Abrirla de cero: filtra, ordena y muestra sus columnas sola.
  await page.goto(`/en/app/crm/tickets?sv=${svId}`);
  await expect(row(page, high)).toBeVisible(NAV);
  await expect(row(page, low)).toHaveCount(0);
  await expect(page.getByTestId('tickets-filter-priority')).toHaveValue('high');
  const table = page.getByTestId('tickets-table');
  await expect(table.locator('th[data-col="source"]')).toBeVisible();
  await expect(table.locator('th[data-col="stage"]')).toHaveCount(0);
  await expect(row(page, high).locator('td[data-col="source"]')).not.toBeEmpty();

  // Al tablero con la vista: sigue en la pestaña y filtra igual.
  await page.getByTestId('tickets-view-board').click();
  await expect(page).toHaveURL(new RegExp(`sv=${svId}.*view=board|view=board.*sv=${svId}`), NAV);
  await expect(page.getByTestId('ticket-card-name').filter({ hasText: high })).toBeVisible(NAV);
  await expect(page.getByTestId('ticket-card-name').filter({ hasText: low })).toHaveCount(0);

  // Mis tickets abiertos: el abierto (de quien lo creó) sí, el cerrado no.
  await page.goto('/en/app/crm/tickets');
  await page.getByTestId('view-tab-mine').click();
  await expect(page.getByTestId('view-tab-mine')).toHaveClass(/active/, NAV);
  await expect(row(page, high)).toBeVisible(NAV);
  await expect(row(page, low)).toHaveCount(0);
  await expect(page.getByTestId('tickets-filter-owner')).toHaveValue('me');

  // Todas las vistas: la de tickets está en su pestaña.
  await page.goto('/en/app/crm/views?entity=tickets');
  await expect(page.getByTestId('all-views-tickets')).toHaveAttribute('aria-current', 'page', NAV);
  await expect(page.locator(`a[href*="sv=${svId}"]`).first()).toBeVisible();

  expect(errors).toEqual([]);
});

test('pestañas, columnas y filtros de tickets en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(400_000);
  const tag = uid();
  expect((await request.post('/api/crm/tickets', { data: { name: `Phone view ${tag} with a long name that wraps`, priority: 'urgent' } })).status()).toBe(201);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(context, baseURL, theme);
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.getByTestId('view-tabs')).toBeVisible(NAV);
          await expect(page.getByTestId('tickets-table')).toBeVisible();
          await noHorizontalScroll(page);
        }
      }
    }
    // Menú "Agregar vista" a 390: se abre, Esc lo cierra, y no hay scroll lateral.
    await page.getByTestId('view-add-btn').click();
    await expect(page.getByTestId('view-add-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('view-add-menu')).toHaveCount(0);
    await noHorizontalScroll(page);
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
