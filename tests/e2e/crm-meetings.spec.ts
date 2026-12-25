import { expect, test, type APIRequestContext, type Locator, type Page, type Response } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';

/**
 * CRM › Reuniones, como el índice de reuniones de HubSpot: las del equipo en
 * lista (pestañas de fechas, filtros por resultado y texto, resultado editable
 * en la fila) o en un calendario de día, semana o mes; registrar una reunión desde la
 * página y borrarla. A 1280 y a 390 sin scroll lateral, y la lista y la semana
 * se leen en los cinco aspectos, claro y oscuro. Datos propios en un workspace
 * propio; todo por rol y testid.
 */
ownWorkspace('crm-meetings');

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

/** Un día desde hoy a las 12:00 UTC (el mismo día en casi cualquier zona). */
function dayAt(offsetDays: number): { db: string; day: string } {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const day = d.toISOString().slice(0, 10);
  return { db: `${day} 12:00`, day };
}

async function seed(request: APIRequestContext, tag: string, soonAt = dayAt(1).db) {
  const contact = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Mira', lastName: `Meeting ${tag}`, email: `mm-${tag}@meetings-e2e.io` } }),
  );
  const soon = await ok<{ id: string }>(
    request.post('/api/crm/activities', {
      data: { type: 'meeting', subject: `Demo ${tag}`, dueAt: soonAt, durationMin: 45, contactId: contact.id },
    }),
  );
  const past = await ok<{ id: string }>(
    request.post('/api/crm/activities', {
      data: { type: 'meeting', subject: `Kickoff ${tag}`, dueAt: dayAt(-1).db, durationMin: 30, contactId: contact.id, outcome: 'completed' },
    }),
  );
  return { contact, soon, past };
}

const row = (page: Page, id: string) => page.locator(`[data-testid="meeting-row"][data-meeting-id="${id}"]`);
const event = (page: Page, id: string) => page.locator(`[data-testid="meeting-event"][data-meeting-id="${id}"]`);

const isPatch = (r: Response) => /\/api\/crm\/activities\/[^/?]+$/.test(new URL(r.url()).pathname) && r.request().method() === 'PATCH';

/** Elige un valor y espera el PATCH (si React no había hidratado, se vuelve a elegir). */
async function chooseAndSave(page: Page, select: Locator, value: string) {
  await expect(async () => {
    // La primera vez, `next dev` compila la ruta: más margen que en CI.
    const saved = page.waitForResponse(isPatch, { timeout: 30_000 });
    await select.selectOption(value);
    expect((await saved).ok()).toBe(true);
  }).toPass(NAV);
}

/** Elige un filtro y espera que la URL lo tenga (si React no había hidratado, se vuelve a elegir). */
async function chooseFilter(page: Page, testId: string, value: string, url: RegExp) {
  await expect(async () => {
    await page.getByTestId(testId).selectOption(value);
    await expect(page).toHaveURL(url, { timeout: 5_000 });
  }).toPass(NAV);
}

for (const [name, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
  test.describe(`reuniones a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('lista con pestañas y filtros, resultado en la fila, semana y registrar', async ({ page, request }) => {
      test.setTimeout(300_000);
      const tag = uid();
      const { soon, past } = await seed(request, tag);

      // La página está en la navegación del CRM.
      await page.goto('/en/app/crm');
      await expect(page.locator('a[href$="/app/crm/meetings"]').first()).toBeAttached(NAV);

      // Próximas (por defecto): la de mañana sí, la de ayer no.
      await page.goto('/en/app/crm/meetings');
      await expect(row(page, soon.id)).toBeVisible(NAV);
      await expect(row(page, past.id)).toHaveCount(0);
      await expect(page.getByTestId('view-tab-upcoming')).toHaveClass(/active/);
      await noHorizontalScroll(page);

      // Pasadas: la pestaña (a 390 queda en "Más"; ahí, el filtro de fecha).
      if (name === '1280') {
        await page.getByTestId('view-tab-past').click();
        await expect(page).toHaveURL(/sv=past/, NAV);
        await expect(page.getByTestId('view-tab-past')).toHaveClass(/active/);
      } else {
        await chooseFilter(page, 'meeting-filter-range', 'past', /range=past/);
      }
      await expect(page.getByTestId('meeting-filter-range')).toHaveValue('past', NAV);
      await expect(row(page, past.id)).toBeVisible(NAV);
      await expect(row(page, soon.id)).toHaveCount(0);
      await expect(row(page, past.id).getByTestId('meeting-outcome')).toHaveValue('completed');

      // Todas: el resultado se cambia en la fila y queda guardado.
      await page.goto('/en/app/crm/meetings?range=all');
      const outcome = row(page, soon.id).getByTestId('meeting-outcome');
      await expect(outcome).toHaveValue('', NAV);
      await chooseAndSave(page, outcome, 'rescheduled');
      await page.reload();
      await expect(row(page, soon.id).getByTestId('meeting-outcome')).toHaveValue('rescheduled', NAV);

      // Filtro por resultado (queda en la URL) y limpiar.
      await page.getByTestId('meeting-filter-outcome').selectOption('completed');
      await expect(page).toHaveURL(/outcome=completed/, NAV);
      await expect(row(page, past.id)).toBeVisible(NAV);
      await expect(row(page, soon.id)).toHaveCount(0);
      await page.getByTestId('meeting-filters-clear').click();
      await expect(row(page, soon.id)).toBeVisible(NAV);

      // Búsqueda por el contacto.
      await page.getByTestId('meeting-search').fill(`Meeting ${tag}`);
      await page.getByTestId('meeting-search').press('Enter');
      await expect(page).toHaveURL(/q=Meeting/, NAV);
      await expect(row(page, soon.id)).toBeVisible(NAV);
      await expect(row(page, past.id)).toBeVisible();
      await page.getByTestId('meeting-search').fill(`nothing-${tag}`);
      await page.getByTestId('meeting-search').press('Enter');
      await expect(row(page, soon.id)).toHaveCount(0, NAV);
      await page.getByTestId('meeting-filters-clear').click();
      // Que la navegación de limpiar termine antes del clic siguiente (si no, la pisa).
      await expect(page).not.toHaveURL(/q=/, NAV);
      await expect(row(page, soon.id)).toBeVisible(NAV);

      // El título lleva al registro asociado.
      await row(page, soon.id).getByTestId('meeting-open').click();
      await expect(page).toHaveURL(/\/app\/crm\/contacts\//, NAV);

      // Semana del calendario: la de mañana en su día; siguiente y "esta semana".
      await page.goto(`/en/app/crm/meetings?view=calendar&week=${dayAt(1).day}`);
      await expect(page.getByTestId('meetings-week')).toBeVisible(NAV);
      await expect(page.getByTestId('meeting-view-calendar')).toHaveAttribute('aria-current', 'page');
      await expect(page.locator(`[data-testid="meetings-day"][data-day="${dayAt(1).day}"]`).locator(`[data-meeting-id="${soon.id}"]`)).toBeVisible();
      await expect(event(page, soon.id)).toHaveAttribute('data-outcome', 'rescheduled');
      await expect(page.getByTestId('meetings-day')).toHaveCount(7);
      await expect(page.getByTestId('meetings-span-week')).toHaveAttribute('aria-current', 'page');
      await noHorizontalScroll(page);
      const label = await page.getByTestId('meetings-cal-label').textContent();
      await page.getByTestId('meetings-cal-next').click();
      await expect(page.getByTestId('meetings-cal-label')).not.toHaveText(label ?? '', NAV);
      await expect(event(page, soon.id)).toHaveCount(0);
      await page.getByTestId('meetings-cal-current').click();
      await expect(page.getByTestId('meetings-cal-current')).toHaveAttribute('aria-current', 'date', NAV);

      // Día: desde la cabecera del día en la semana; el resultado se cambia ahí mismo.
      await page.goto(`/en/app/crm/meetings?view=calendar&week=${dayAt(1).day}`);
      await page.locator(`[data-testid="meetings-day"][data-day="${dayAt(1).day}"]`).getByTestId('meetings-day-open').click();
      await expect(page.getByTestId('meetings-dayview')).toHaveAttribute('data-day', dayAt(1).day, NAV);
      await expect(page.getByTestId('meetings-span-day')).toHaveAttribute('aria-current', 'page');
      await expect(event(page, soon.id)).toBeVisible();
      await expect(event(page, past.id)).toHaveCount(0);
      await noHorizontalScroll(page);
      await chooseAndSave(page, event(page, soon.id).getByTestId('meeting-outcome'), 'scheduled');
      await expect(event(page, soon.id)).toHaveAttribute('data-outcome', 'scheduled', NAV);
      // Día anterior, dos veces: la de ayer.
      await page.getByTestId('meetings-cal-prev').click();
      await expect(page.getByTestId('meetings-dayview')).toHaveAttribute('data-day', dayAt(0).day, NAV);
      await page.getByTestId('meetings-cal-prev').click();
      await expect(page.getByTestId('meetings-dayview')).toHaveAttribute('data-day', dayAt(-1).day, NAV);
      await expect(event(page, past.id)).toBeVisible();

      // Mes: desde el día pasa al mes de ese día; cada reunión en su casilla, el día abre su agenda.
      await page.getByTestId('meetings-span-month').click();
      await expect(page.getByTestId('meetings-month')).toBeVisible(NAV);
      await expect(page.getByTestId('meetings-span-month')).toHaveAttribute('aria-current', 'page');
      const pastCell = page.locator(`[data-testid="meetings-month-day"][data-day="${dayAt(-1).day}"]`);
      await expect(pastCell).toHaveAttribute('data-count', /[1-9]/);
      expect((await page.getByTestId('meetings-month-day').count()) % 7).toBe(0);
      if (name === '1280') await expect(pastCell.locator(`[data-meeting-id="${past.id}"]`)).toBeVisible();
      await noHorizontalScroll(page);
      await pastCell.getByTestId('meetings-day-open').click();
      await expect(page.getByTestId('meetings-dayview')).toHaveAttribute('data-day', dayAt(-1).day, NAV);
      // Mes siguiente y vuelta a este mes.
      await page.getByTestId('meetings-span-month').click();
      await expect(page.getByTestId('meetings-month')).toBeVisible(NAV);
      const monthLabel = await page.getByTestId('meetings-cal-label').textContent();
      await page.getByTestId('meetings-cal-next').click();
      await expect(page.getByTestId('meetings-cal-label')).not.toHaveText(monthLabel ?? '', NAV);
      await page.getByTestId('meetings-cal-current').click();
      await expect(page.getByTestId('meetings-cal-current')).toHaveAttribute('aria-current', 'date', NAV);
      // Volver a la lista.
      await page.getByTestId('meeting-view-list').click();
      await expect(page.getByTestId('meeting-ranges')).toBeVisible(NAV);

      // Registrar una reunión desde la página: arranca en la próxima media hora, así que está en Próximas.
      await page.goto('/en/app/crm/meetings');
      await expect(page.getByTestId('meeting-toolbar')).toBeVisible(NAV);
      await expect(async () => {
        await page.getByTestId('meeting-log').click();
        await expect(page.getByTestId('meeting-form-subject')).toBeVisible({ timeout: 3_000 });
      }).toPass(NAV);
      await page.getByTestId('meeting-form-subject').fill(`Logged ${tag}`);
      await page.getByTestId('meeting-form-duration').fill('15');
      const created = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/crm/activities' && r.request().method() === 'POST');
      await page.getByTestId('meeting-form-subject').press('Enter');
      const createdId = ((await (await created).json()) as { id: string }).id;
      await expect(row(page, createdId)).toBeVisible(NAV);
      await noHorizontalScroll(page);

      // Borrar: pide confirmación y sale de la lista.
      await row(page, createdId).getByTestId('meeting-delete').click();
      await page.getByTestId('confirm-dialog-confirm').click();
      await expect(row(page, createdId)).toHaveCount(0, NAV);
    });
  });
}

test('vistas guardadas: guardar los filtros como vista, abrirla en la lista y en el calendario', async ({ page, request }) => {
  test.setTimeout(240_000);
  await page.setViewportSize(DESKTOP);
  const tag = uid();
  const { soon, past } = await seed(request, tag);

  // Todas + resultado "Completada": la vista queda modificada y se guarda como una nueva.
  await page.goto('/en/app/crm/meetings?sv=all');
  await expect(page.getByTestId('view-tab-all')).toHaveClass(/active/, NAV);
  await expect(row(page, soon.id)).toBeVisible(NAV);
  await chooseFilter(page, 'meeting-filter-outcome', 'completed', /outcome=completed/);
  await expect(row(page, soon.id)).toHaveCount(0, NAV);
  await expect(page.getByTestId('view-modified')).toBeVisible();
  await page.getByTestId('view-save-as').click();
  const dialog = page.getByTestId('save-view-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('save-view-name').fill(`Done ${tag}`);
  await dialog.getByTestId('save-view-submit').click();
  await expect(dialog).toBeHidden(NAV);
  const saved = page.getByTestId('view-tab-saved').filter({ hasText: `Done ${tag}` });
  await expect(saved).toHaveClass(/active/, NAV);
  await expect(page).toHaveURL(/sv=[0-9a-f-]{36}/);
  await expect(page.getByTestId('view-modified')).toHaveCount(0);
  const svId = new URL(page.url()).searchParams.get('sv');

  // Abrirla de cero: filtra sola.
  await page.goto(`/en/app/crm/meetings?sv=${svId}`);
  await expect(row(page, past.id)).toBeVisible(NAV);
  await expect(row(page, soon.id)).toHaveCount(0);
  await expect(page.getByTestId('meeting-filter-outcome')).toHaveValue('completed');
  await expect(page.getByTestId('meeting-filter-range')).toHaveValue('all');

  // Al calendario con la vista: la semana de ayer muestra la completada; la de mañana no tiene la sin resultado.
  await page.getByTestId('meeting-view-calendar').click();
  await expect(page.getByTestId('meetings-calendar')).toBeVisible(NAV);
  await expect(page).toHaveURL(new RegExp(`sv=${svId}`));
  await page.goto(`/en/app/crm/meetings?sv=${svId}&view=calendar&span=month&month=${dayAt(-1).day.slice(0, 7)}`);
  await expect(event(page, past.id)).toBeVisible(NAV);
  await expect(event(page, soon.id)).toHaveCount(0);

  // Volver a la lista sigue en la vista; Próximas (la primera pestaña) se abre sin `sv`.
  await page.getByTestId('meeting-view-list').click();
  await expect(saved).toHaveClass(/active/, NAV);
  await page.getByTestId('view-tab-upcoming').click();
  await expect(row(page, soon.id)).toBeVisible(NAV);
  await expect(page.getByTestId('view-tab-upcoming')).toHaveClass(/active/);

  // Todas las vistas: la de reuniones está en su pestaña.
  await page.goto('/en/app/crm/views?entity=meetings');
  await expect(page.getByTestId('all-views-meetings')).toHaveAttribute('aria-current', 'page', NAV);
  await expect(page.getByTestId('all-views-table')).toContainText(`Done ${tag}`);
});

for (const [name, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
  test(`columnas, edición en masa y exportar a ${name}px`, async ({ page, request }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(viewport);
    const tag = uid();
    const { soon, past } = await seed(request, tag);
    await page.goto('/en/app/crm/meetings?sv=all');
    await expect(row(page, soon.id)).toBeVisible(NAV);

    // Editar columnas: sumar Duración y Empresa; quedan en la URL y la tabla las muestra.
    if (name === '1280') {
      const headers = page.getByTestId('meetings-table').locator('thead th');
      const before = await headers.count();
      // Si una recompilación de `next dev` corta la navegación, se vuelve a aplicar.
      await expect(async () => {
        if (!(await page.getByTestId('edit-columns-dialog').isVisible())) {
          await page.getByTestId('edit-columns-btn').click();
          await expect(page.getByTestId('edit-columns-dialog')).toBeVisible({ timeout: 3_000 });
        }
        await page.getByTestId('edit-columns-option-duration').check();
        await page.getByTestId('edit-columns-option-company').check();
        await page.getByTestId('edit-columns-apply').click();
        await expect(page).toHaveURL(/cols=[^&]*duration/, { timeout: 15_000 });
      }).toPass(NAV);
      await expect(headers).toHaveCount(before + 2, NAV);
      // La vista quedó modificada: se puede guardar.
      await expect(page.getByTestId('view-modified')).toBeVisible();
      // Un link de la página conserva las columnas.
      await page.getByTestId('meeting-filter-range').selectOption('past');
      await expect(page).toHaveURL(/range=past.*cols=|cols=.*range=past/, NAV);
      await expect(headers).toHaveCount(before + 2);
      await page.goto('/en/app/crm/meetings?sv=all');
      await expect(row(page, soon.id)).toBeVisible(NAV);
    }

    // Elegir las dos y fijarles el resultado en masa.
    await expect(async () => {
      await row(page, soon.id).getByTestId('meeting-select').check();
      await expect(page.getByTestId('meeting-bulk-bar')).toBeVisible({ timeout: 3_000 });
    }).toPass(NAV);
    await row(page, past.id).getByTestId('meeting-select').check();
    const bar = page.getByTestId('meeting-bulk-bar');
    await bar.getByTestId('bulk-edit-field').selectOption('outcome');
    await bar.getByTestId('bulk-edit-value').selectOption('no_show');
    const saved = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/crm/meetings/bulk' && r.request().method() === 'POST');
    await bar.getByTestId('bulk-edit-apply').click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByTestId('meeting-bulk-notice')).toBeVisible(NAV);
    await expect(row(page, soon.id).getByTestId('meeting-outcome')).toHaveValue('no_show', NAV);
    await expect(row(page, past.id).getByTestId('meeting-outcome')).toHaveValue('no_show');
    await noHorizontalScroll(page);

    // Exportar la vista (admin): un CSV con las dos.
    const href = await page.getByTestId('export-view').getAttribute('href');
    expect(href).toContain('/api/crm/meetings/export?list=');
    const csv = await (await request.get(href!)).text();
    expect(csv.split('\r\n')[0]).toContain('subject');
    expect(csv).toContain(soon.id);
    expect(csv).toContain(past.id);

    // Borrar en masa, con confirmación.
    await row(page, soon.id).getByTestId('meeting-select').check();
    await row(page, past.id).getByTestId('meeting-select').check();
    await page.getByTestId('meeting-bulk-delete').click();
    await page.getByTestId('meeting-bulk-delete-confirm').click();
    await expect(row(page, soon.id)).toHaveCount(0, NAV);
    await expect(row(page, past.id)).toHaveCount(0);
    await expect(page.getByTestId('meeting-bulk-bar')).toHaveCount(0);
  });
}

for (const [name, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
  test(`Cmd+K encuentra una reunión sin registro y se renombra a ${name}px`, async ({ page, request }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(viewport);
    const tag = uid();
    const loose = await ok<{ id: string }>(
      request.post('/api/crm/activities', { data: { type: 'meeting', subject: `Standup ${tag}`, dueAt: dayAt(2).db, durationMin: 15 } }),
    );

    // Cmd+K la encuentra por su título y la abre en Reuniones, lista para editar.
    // (Reuniones se abre una vez antes: en `next dev`, compilarla a mitad de la navegación la corta.)
    await page.goto('/en/app/crm/meetings', { waitUntil: 'networkidle' });
    await page.goto('/en/app/crm', { waitUntil: 'networkidle' });
    const input = page.getByRole('combobox', { name: 'Search' });
    await expect(async () => {
      if (!(await input.isVisible())) {
        await page.keyboard.press('ControlOrMeta+k');
        await expect(input).toBeVisible({ timeout: 1000 });
      }
      // Vaciar primero: con el mismo texto no se vuelve a buscar.
      await input.fill('');
      await input.fill(`Standup ${tag}`);
      await page.getByRole('option', { name: new RegExp(`Standup ${tag}`) }).click({ timeout: 30_000 });
      await expect(page).toHaveURL(new RegExp(`/en/app/crm/meetings\\?.*meeting=${loose.id}`), { timeout: 15_000 });
    }).toPass({ timeout: 120_000 });
    const subject = page.getByTestId('meeting-edit-subject');
    await expect(subject).toHaveValue(`Standup ${tag}`, NAV);
    await expect(page.getByTestId('meeting-edit-duration')).toHaveValue('15');

    // Renombrarla: se guarda, el diálogo se cierra y `?meeting=` sale de la URL.
    await subject.fill(`Retro ${tag}`);
    const saved = page.waitForResponse(isPatch);
    await subject.press('Enter');
    expect((await saved).ok()).toBe(true);
    await expect(subject).toHaveCount(0, NAV);
    await expect(page).not.toHaveURL(/meeting=/, NAV);
    const title = row(page, loose.id).getByTestId('meeting-edit-open');
    await expect(title).toHaveText(`Retro ${tag}`, NAV);
    await noHorizontalScroll(page);

    // Sin registro, el título abre la misma edición; Escape la cierra sin guardar.
    await title.click();
    await expect(subject).toHaveValue(`Retro ${tag}`, NAV);
    await noHorizontalScroll(page);
    await page.keyboard.press('Escape');
    await expect(subject).toHaveCount(0);

    // La de un contacto también se edita desde el lápiz de la fila.
    const { soon } = await seed(request, tag);
    await page.goto(`/en/app/crm/meetings?sv=all&q=${tag}`);
    await expect(async () => {
      await row(page, soon.id).getByTestId('meeting-edit').click();
      await expect(subject).toBeVisible({ timeout: 3_000 });
    }).toPass(NAV);
    await expect(subject).toHaveValue(`Demo ${tag}`);
    await expect(page.getByTestId('meeting-edit-record')).toBeVisible();
  });
}

test('lista y semana se leen en los cinco aspectos, claro y oscuro, a 1280 y a 390', async ({ page, request, context }) => {
  // Tarda unos 2 minutos; con 5 de límite, un cuelgue no se lleva 10 minutos de la parte de e2e antes del reintento.
  test.setTimeout(300_000);
  // Sin tope propio, una navegación que no llega a `networkidle` o un `evaluate` sobre algo que no aparece esperan
  // hasta el límite del test. Con un minuto, falla ahí y dice dónde.
  page.setDefaultNavigationTimeout(60_000);
  page.setDefaultTimeout(60_000);
  const tag = uid();
  // La casilla del mes muestra las tres primeras reuniones del día, por hora. Los tests de arriba dejan las suyas
  // mañana a las 12:00 en el mismo workspace: esta va más temprano, así es siempre una de las que se ven
  // (a la misma hora quedaba entre las tres solo a veces, y el test fallaba en el primer intento).
  const { soon } = await seed(request, tag, `${dayAt(1).day} 09:00`);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await setTheme(context, baseURL, theme);
        for (const [vw, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
          await page.setViewportSize(viewport);
          await page.goto('/en/app/crm/meetings?range=all', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const select = row(page, soon.id).getByTestId('meeting-outcome');
          await expect(select).toBeVisible(NAV);
          const colors = await select.evaluate((el) => {
            let node: Element | null = el;
            let bg = 'rgba(0, 0, 0, 0)';
            while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
              bg = getComputedStyle(node).backgroundColor;
              node = node.parentElement;
            }
            return { ink: getComputedStyle(el).color, bg };
          });
          expect(colors.ink, `${look} ${theme} ${vw}`).not.toBe(colors.bg);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`meetings-list-${look}-${theme}-${vw}.png`), fullPage: true });

          // La edición de una reunión, en el mismo aspecto.
          await expect(async () => {
            await row(page, soon.id).getByTestId('meeting-edit').click();
            await expect(page.getByTestId('meeting-edit-subject')).toBeVisible({ timeout: 3_000 });
          }).toPass(NAV);
          await noHorizontalScroll(page);
          // La entrada del diálogo, con tope: una animación sin fin (un indicador de carga) o una pausada no termina
          // nunca, y esperarla colgaba el test hasta su límite (10 minutos de la parte de e2e).
          await page.getByRole('dialog').evaluate((el) =>
            Promise.race([
              Promise.all(
                el
                  .getAnimations({ subtree: true })
                  .filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
                  .map((a) => a.finished.catch(() => undefined)),
              ),
              new Promise((resolve) => setTimeout(resolve, 2_000)),
            ]),
          );
          await page.screenshot({ path: test.info().outputPath(`meetings-edit-${look}-${theme}-${vw}.png`) });
          await page.keyboard.press('Escape');
          await expect(page.getByTestId('meeting-edit-subject')).toHaveCount(0);

          await page.goto(`/en/app/crm/meetings?view=calendar&week=${dayAt(1).day}`, { waitUntil: 'networkidle' });
          const card = event(page, soon.id);
          await expect(card).toBeVisible(NAV);
          const card$ = await card.evaluate((el) => {
            const title = el.querySelector('.mtg-title');
            return { ink: title ? getComputedStyle(title).color : '', bg: getComputedStyle(el).backgroundColor, w: el.getBoundingClientRect().width };
          });
          expect(card$.ink, `${look} ${theme} ${vw}`).not.toBe(card$.bg);
          expect(card$.w, `${look} ${theme} ${vw}`).toBeGreaterThan(100);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`meetings-week-${look}-${theme}-${vw}.png`), fullPage: true });

          // Mes: a 1280 la reunión se lee en su casilla; a 390 la casilla dice cuántas hay.
          await page.goto(`/en/app/crm/meetings?view=calendar&span=month&month=${dayAt(1).day.slice(0, 7)}`, { waitUntil: 'networkidle' });
          const cell = page.locator(`[data-testid="meetings-month-day"][data-day="${dayAt(1).day}"]`);
          await expect(cell).toBeVisible(NAV);
          if (vw === '1280') {
            const ev = await event(page, soon.id).evaluate((el) => {
              const title = el.querySelector('.mtg-title');
              return { ink: title ? getComputedStyle(title).color : '', w: el.getBoundingClientRect().width };
            });
            expect(ev.ink, `${look} ${theme} mes`).not.toBe('');
            expect(ev.w, `${look} ${theme} mes`).toBeGreaterThan(80);
          } else {
            await expect(cell.locator('.mtg-mday-count')).toBeVisible();
          }
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`meetings-month-${look}-${theme}-${vw}.png`), fullPage: true });

          await page.goto(`/en/app/crm/meetings?view=calendar&span=day&day=${dayAt(1).day}`, { waitUntil: 'networkidle' });
          await expect(event(page, soon.id).getByTestId('meeting-outcome')).toBeVisible(NAV);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`meetings-day-${look}-${theme}-${vw}.png`), fullPage: true });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
