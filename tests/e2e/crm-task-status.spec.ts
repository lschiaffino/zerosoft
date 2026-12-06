import { expect, test, type APIRequestContext, type Locator, type Page, type Response } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';

/**
 * Estado de la tarea como en HubSpot (No empezada, En curso, Esperando,
 * Postergada, Hecha): se elige en la fila de la lista, en masa, en la ficha,
 * en el timeline del registro y en la cola; la lista filtra por estado y el
 * check sigue completando en un clic. A 1280 y a 390 sin scroll lateral, y el
 * selector se lee en los cinco aspectos, claro y oscuro. Datos propios en un
 * workspace propio; todo por rol y testid.
 */
ownWorkspace('crm-task-status');

const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const NAV = { timeout: 45_000 };

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

/** Vence ayer: entra en Todas, en Vencidas y en la cola del día. */
function yesterday(): string {
  const d = new Date(Date.now() - 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} 15:00`;
}

async function seed(request: APIRequestContext, tag: string) {
  const contact = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Tess', lastName: `Status ${tag}`, email: `ts-${tag}@task-status-e2e.io` } }),
  );
  const a = await ok<{ id: string }>(
    request.post('/api/crm/activities', { data: { type: 'task', subject: `Alpha ${tag}`, dueAt: yesterday(), status: 'in_progress', contactId: contact.id } }),
  );
  const b = await ok<{ id: string }>(request.post('/api/crm/activities', { data: { type: 'task', subject: `Bravo ${tag}`, dueAt: yesterday() } }));
  return { contact, a, b };
}

const row = (page: Page, subject: string) =>
  page.getByTestId('crm-task-row').filter({ has: page.getByRole('link', { name: subject, exact: true }) });

const isPatch = (r: Response) => /\/api\/crm\/activities\/[^/?]+$/.test(new URL(r.url()).pathname) && r.request().method() === 'PATCH';

/**
 * Elige el estado y espera el PATCH que lo guarda. Si el select se tocó antes
 * de que React hidratara la página (pasa en el CI lento, sobre todo a 390),
 * React vuelve al valor del servidor y no hay PATCH: se vuelve a elegir.
 */
async function chooseAndSave(page: Page, select: Locator, value: string) {
  await expect(async () => {
    const saved = page.waitForResponse(isPatch, { timeout: 8_000 });
    await select.selectOption(value);
    expect((await saved).ok()).toBe(true);
  }).toPass(NAV);
}

for (const [name, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
  test.describe(`estado de la tarea a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('se elige en la lista, la ficha, el timeline y la cola; filtra; el check completa', async ({ page, request }) => {
      test.setTimeout(240_000);
      const tag = uid();
      const { contact, b } = await seed(request, tag);

      // Lista: cada fila muestra su estado y se cambia ahí mismo.
      await page.goto('/en/app/crm/tasks');
      const alpha = row(page, `Alpha ${tag}`);
      const bravo = row(page, `Bravo ${tag}`);
      await expect(alpha.getByTestId('task-status')).toHaveValue('in_progress', NAV);
      await expect(bravo.getByTestId('task-status')).toHaveValue('not_started');
      await noHorizontalScroll(page);
      await chooseAndSave(page, bravo.getByTestId('task-status'), 'waiting');
      await expect(bravo.getByTestId('task-status')).toHaveValue('waiting', NAV);

      // Filtro por estado (queda en la URL) y limpiar.
      await page.getByTestId('task-filter-status').selectOption('waiting');
      await expect(page).toHaveURL(/status=waiting/, NAV);
      await expect(row(page, `Bravo ${tag}`)).toBeVisible(NAV);
      await expect(row(page, `Alpha ${tag}`)).toHaveCount(0);
      await page.getByTestId('task-filters-clear').click();
      await expect(row(page, `Alpha ${tag}`)).toBeVisible(NAV);

      // Ficha: el estado es una propiedad más; elegir Postergada lo muestra en el encabezado.
      await page.goto(`/en/app/crm/tasks/${b.id}`);
      const prop = page.locator('.prop-row[data-prop="status"]');
      await expect(prop).toBeVisible(NAV);
      await prop.getByRole('button').first().click();
      await chooseAndSave(page, prop.getByRole('combobox'), 'deferred');
      await expect(page.getByTestId('task-status-label')).toHaveAttribute('data-status', 'deferred', NAV);
      await noHorizontalScroll(page);

      // Timeline del contacto: la tarea trae su selector de estado.
      await page.goto(`/en/app/crm/contacts/${contact.id}?tab=activity`);
      const item = page.getByTestId('record-panel-activity').getByTestId('crm-timeline-item').filter({ hasText: `Alpha ${tag}` });
      const tlStatus = item.getByTestId('timeline-task-status');
      await expect(tlStatus).toHaveValue('in_progress', NAV);
      await chooseAndSave(page, tlStatus, 'waiting');
      await expect(tlStatus).toHaveValue('waiting', NAV);
      // Quedó guardado: elegido al abrir la ficha, antes se perdía al hidratar (el PATCH llevaba el valor anterior).
      await page.reload();
      await expect(tlStatus).toHaveValue('waiting', NAV);
      await noHorizontalScroll(page);

      // Cola de trabajo: el estado de la tarea abierta, sin avanzar.
      await page.goto('/en/app/crm/tasks/queue?scope=all');
      const card = page.getByTestId('queue-card');
      await expect(card).toBeVisible(NAV);
      const queueStatus = card.getByTestId('queue-status');
      await expect(queueStatus).toBeVisible();
      const before = await queueStatus.inputValue();
      const next = before === 'in_progress' ? 'not_started' : 'in_progress';
      await chooseAndSave(page, queueStatus, next);
      // La misma tarea sigue en pantalla: cambiar el estado no la da por hecha.
      await expect(queueStatus).toHaveValue(next);
      await expect(queueStatus).toBeEnabled();
      await noHorizontalScroll(page);

      // El check sigue completando en un clic: la tarea pasa a Hecha y sale de las abiertas.
      await page.goto('/en/app/crm/tasks');
      await expect(row(page, `Alpha ${tag}`)).toBeVisible(NAV);
      await row(page, `Alpha ${tag}`).getByRole('button', { name: 'Complete' }).click();
      await expect(row(page, `Alpha ${tag}`)).toHaveCount(0, NAV);
      await page.goto('/en/app/crm/tasks?sv=done');
      await expect(row(page, `Alpha ${tag}`).getByTestId('task-status')).toHaveValue('completed', NAV);
      // Elegir otro estado sobre una hecha la reabre.
      await chooseAndSave(page, row(page, `Alpha ${tag}`).getByTestId('task-status'), 'in_progress');
      await expect(row(page, `Alpha ${tag}`)).toHaveCount(0, NAV);
    });
  });
}

test('estado en masa desde la barra de selección', async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.setViewportSize(DESKTOP);
  const tag = uid();
  await seed(request, tag);
  await page.goto('/en/app/crm/tasks');
  await row(page, `Alpha ${tag}`).getByRole('checkbox').check();
  await row(page, `Bravo ${tag}`).getByRole('checkbox').check();
  const bar = page.getByTestId('task-bulk-bar');
  await expect(bar).toBeVisible();
  await bar.getByLabel('Property to edit').selectOption('status');
  await bar.getByLabel('Value', { exact: true }).selectOption('deferred');
  await bar.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('task-bulk-notice')).toContainText('2', NAV);
  await expect(row(page, `Alpha ${tag}`).getByTestId('task-status')).toHaveValue('deferred', NAV);
  await expect(row(page, `Bravo ${tag}`).getByTestId('task-status')).toHaveValue('deferred');
});

test('el selector de estado se lee en los cinco aspectos, claro y oscuro', async ({ page, request, context }) => {
  test.setTimeout(240_000);
  await page.setViewportSize(DESKTOP);
  const tag = uid();
  await seed(request, tag);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await setTheme(context, baseURL, theme);
        await page.goto('/en/app/crm/tasks', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const select = row(page, `Alpha ${tag}`).getByTestId('task-status');
        await expect(select).toBeVisible(NAV);
        const colors = await select.evaluate((el) => {
          let node: Element | null = el;
          let bg = 'rgba(0, 0, 0, 0)';
          while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
            bg = getComputedStyle(node).backgroundColor;
            node = node.parentElement;
          }
          const box = el.getBoundingClientRect();
          return { ink: getComputedStyle(el).color, bg, h: box.height, w: box.width };
        });
        expect(colors.ink, `${look} ${theme}`).not.toBe(colors.bg);
        // Compacto en la fila: ni más alto que un campo ni tan angosto que corte el texto.
        expect(colors.h, `${look} ${theme}`).toBeLessThanOrEqual(40);
        expect(colors.w, `${look} ${theme}`).toBeGreaterThan(60);
        await noHorizontalScroll(page);
        await page.getByTestId('task-table').screenshot({ path: test.info().outputPath(`task-status-${look}-${theme}.png`) });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
