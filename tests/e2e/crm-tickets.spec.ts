import { expect, test, type Page } from '@playwright/test';

/**
 * CRM: objeto Tickets con su propio pipeline (como HubSpot). Alta desde la
 * lista, ficha con el camino de etapas y la fecha de cierre, timeline,
 * tabla con vista previa, tablero con "Mover a", la tarjeta Tickets del
 * contacto, el pipeline en Ajustes y 390px sin scroll lateral.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test.describe.configure({ timeout: 150_000 });

interface Stage {
  id: string;
  kind: 'open' | 'closed';
}
interface Ticket {
  id: string;
  stage_id: string;
  closed_at: string | null;
  priority: string;
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return errors;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
}

test('tickets: alta, ficha con etapas y cierre, tabla con vista previa, tablero y tarjeta del contacto', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const name = `Ticket ${tag}`;
  // Las etapas del primer pipeline (el del tablero sin elegir y el de Ajustes al abrir).
  const stages = ((await (await request.get('/api/crm/ticket-pipelines')).json()) as { rows: Array<{ stages: Stage[] }> }).rows[0].stages;
  const closed = stages.find((s) => s.kind === 'closed')!;
  const open = stages.filter((s) => s.kind === 'open');
  expect(open.length).toBeGreaterThan(0);

  // Alta desde la lista.
  await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
  await page.getByTestId('ticket-new').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('ticket-form-name').fill(name);
  await dialog.getByTestId('ticket-form-description').fill(`Details ${tag}`);
  await dialog.getByTestId('ticket-form-priority').selectOption('high');
  await dialog.locator('button[type="submit"]').click();
  await page.waitForURL(/\/app\/crm\/tickets\/[^/?]+/);
  const id = page.url().split('/app/crm/tickets/')[1].split(/[?#]/)[0];
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByTestId('ticket-description')).toContainText(`Details ${tag}`);
  const created = (await (await request.get(`/api/crm/tickets/${id}`)).json()) as Ticket;
  expect(created.priority).toBe('high');
  expect(created.closed_at).toBeNull();

  // Camino de etapas: a Cerrado guarda la fecha de cierre; de vuelta a una abierta la borra.
  await page.locator(`[data-testid="lead-path-step"][data-stage-id="${closed.id}"]`).click();
  await expect(page.locator(`[data-testid="lead-path-step"][data-stage-id="${closed.id}"]`)).toHaveAttribute('aria-current', 'step');
  await expect.poll(async () => ((await (await request.get(`/api/crm/tickets/${id}`)).json()) as Ticket).closed_at).not.toBeNull();
  await page.locator(`[data-testid="lead-path-step"][data-stage-id="${open[0].id}"]`).click();
  await expect(page.locator(`[data-testid="lead-path-step"][data-stage-id="${open[0].id}"]`)).toHaveAttribute('aria-current', 'step');
  await expect.poll(async () => ((await (await request.get(`/api/crm/tickets/${id}`)).json()) as Ticket).closed_at).toBeNull();

  // Timeline: una nota colgada del ticket sale en Actividad.
  const note = await request.post('/api/crm/activities', { data: { type: 'note', body: `Note ${tag}`, ticketId: id } });
  expect(note.status()).toBe(201);
  await page.goto(`/en/app/crm/tickets/${id}?tab=activity`, { waitUntil: 'networkidle' });
  await expect(page.locator('main')).toContainText(`Note ${tag}`);

  // Tabla: el nombre abre la vista previa; Esc la cierra.
  await page.goto(`/en/app/crm/tickets?q=${tag}`, { waitUntil: 'networkidle' });
  const table = page.getByTestId('tickets-table');
  await expect(table.getByTestId('ticket-row')).toHaveCount(1);
  await table.getByTestId('record-name').click();
  const preview = page.getByTestId('record-preview');
  await expect(preview.getByRole('heading', { name })).toBeVisible();
  await expect(preview.getByTestId('ticket-preview-assoc')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);

  // Tablero: "Mover a" cambia la etapa.
  await page.goto(`/en/app/crm/tickets?view=board&q=${tag}`, { waitUntil: 'networkidle' });
  const card = page.getByTestId('ticket-card').filter({ has: page.getByTestId('ticket-card-name').filter({ hasText: name }) });
  await expect(card).toHaveCount(1);
  const target = open[1] ?? closed;
  await card.getByTestId('ticket-card-move').selectOption(target.id);
  await expect.poll(async () => ((await (await request.get(`/api/crm/tickets/${id}`)).json()) as Ticket).stage_id).toBe(target.id);
  await expect(page.locator(`[data-testid="tickets-board-col"][data-stage="${target.id}"]`).getByTestId('ticket-card-name').filter({ hasText: name })).toBeVisible();

  // Tarjeta Tickets del contacto (columna Relacionados).
  const contact = (await (await request.post('/api/crm/contacts', { data: { firstName: 'Tk', lastName: tag, email: `tk-${tag}@tickets.test` } })).json()) as { id: string };
  const linked = await request.post('/api/crm/tickets', { data: { name: `Linked ${tag}`, contactId: contact.id } });
  expect(linked.status()).toBe(201);
  await page.goto(`/en/app/crm/contacts/${contact.id}?tab=related`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('related-tickets')).toContainText(`Linked ${tag}`);

  // Pipeline de tickets en Ajustes › Ventas.
  await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ticket-stages').locator('li')).toHaveCount(stages.length);

  expect(errors).toEqual([]);
});

test('tickets a 390px: lista, tablero y ficha sin scroll lateral', async ({ page, request }) => {
  const tag = uid();
  const res = await request.post('/api/crm/tickets', { data: { name: `Mobile ticket ${tag} with a fairly long name to wrap`, priority: 'urgent', source: 'chat' } });
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tickets-table')).toBeVisible();
  await noHorizontalScroll(page);
  await page.goto('/en/app/crm/tickets?view=board', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tickets-board')).toBeVisible();
  await noHorizontalScroll(page);
  await page.goto(`/en/app/crm/tickets/${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await noHorizontalScroll(page);
});
