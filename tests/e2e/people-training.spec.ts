import { e2eDb } from './helpers/db';
import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * People: capacitaciones. HR crea un curso obligatorio en Ajustes, lo ve
 * vencido en la ficha de alguien que entró hace años y en Reportes, lo
 * registra desde el diálogo y queda al día; borra el registro y el curso.
 * Un curso que la persona puede registrar: ella lo carga desde su ficha, y un
 * par no ve nada (404).
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

/** Una persona más en el workspace demo, con su propia sesión (cookie zs_e2e_as), como en people-notes.spec.ts. */
async function member(browser: Browser, baseURL: string, name: string) {
  const demoTeam = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  const email = `ppl-trn-${name.toLowerCase().replace(/\W+/g, '-')}-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  await page.goto('/en/app', { waitUntil: 'networkidle' });
  const userId = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = ? WHERE id = ?", [name, userId]);
  await sql('INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, ?, ?)', [demoTeam, userId, 'member', '*']);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [demoTeam, userId]);
  expect((await ctx.request.post('/api/people/me')).ok()).toBe(true);
  return { ctx, page, userId };
}

test('HR crea un curso obligatorio, lo registra en la ficha y lo ve en Reportes', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const course = `Fire safety ${uid()}`;
  const { employee } = await ok<{ employee: { id: string } }>(request.post('/api/people/employees', { data: { name: `Tara Training ${uid()}`, startDate: '2020-02-03' } }));

  // Ajustes › Capacitaciones: nuevo curso obligatorio (30 días desde el ingreso, una sola vez).
  await page.goto('/en/app/people/settings?tab=training', { waitUntil: 'networkidle' });
  const types = page.getByTestId('people-training-types');
  await expect(types).toBeVisible();
  await types.getByTestId('people-training-new').click();
  const form = page.getByTestId('people-training-type-form');
  await expect(form.locator('#trt-name')).toBeFocused();
  await expect(form.locator('#trt-due')).toHaveCount(0);
  await form.locator('#trt-name').fill(course);
  await form.locator('#trt-category').fill('Safety');
  await form.locator('input[name=required]').check();
  await form.locator('#trt-due').fill('30');
  await form.locator('#trt-url').fill('https://example.com/fire');
  await form.locator('button[type=submit]').click();
  await expect(form).toHaveCount(0);
  const row = types.getByTestId('people-training-type').filter({ hasText: course });
  await expect(row).toHaveCount(1);

  // Esc cierra el diálogo sin guardar.
  await row.getByRole('button').first().click();
  await expect(page.getByTestId('people-training-type-form')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('people-training-type-form')).toHaveCount(0);

  // La ficha: vencido (entró en 2020), con el link al curso.
  await page.goto(`/en/app/people/${employee.id}?tab=training`, { waitUntil: 'networkidle' });
  const panel = page.getByTestId('people-training');
  const item = panel.getByTestId('people-training-item').filter({ hasText: course });
  await expect(item).toHaveAttribute('data-status', 'overdue');
  await expect(item.getByRole('link')).toHaveAttribute('href', 'https://example.com/fire');
  await expect(panel.getByTestId('people-training-record-row')).toHaveCount(0);

  // Reportes lo lista como vencido.
  await page.goto('/en/app/people/reports', { waitUntil: 'networkidle' });
  const reportRow = page.getByTestId('people-training-report-row').filter({ has: page.locator(`a[href$="/app/people/${employee.id}?tab=training"]`) });
  await expect(reportRow.filter({ hasText: course })).toHaveAttribute('data-status', 'overdue');

  // Registrar desde la fila: el diálogo trae el curso elegido.
  await page.goto(`/en/app/people/${employee.id}?tab=training`, { waitUntil: 'networkidle' });
  await item.getByRole('button').click();
  const rec = page.getByTestId('people-training-form');
  await expect(rec.locator('#trn-type option:checked')).toHaveText(course);
  await rec.locator('#trn-date').fill('2024-03-15');
  await rec.locator('#trn-hours').fill('2');
  await rec.locator('#trn-instructor').fill('Ana Ruiz');
  await rec.locator('#trn-notes').fill('On site');
  await rec.locator('button[type=submit]').click();
  await expect(rec).toHaveCount(0);
  await expect(item).toHaveAttribute('data-status', 'done');
  const history = panel.getByTestId('people-training-record-row');
  await expect(history).toHaveCount(1);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(item).toHaveAttribute('data-status', 'done');

  // Borrar el registro pide confirmación; vuelve a vencido.
  await history.first().getByRole('button').click();
  const confirm = page.getByRole('alertdialog');
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(history).toHaveCount(1);
  await history.first().getByRole('button').click();
  await confirm.getByRole('button').last().click();
  await expect(history).toHaveCount(0);
  await expect(item).toHaveAttribute('data-status', 'overdue');

  // Borrar el curso: deja de estar en Ajustes y en la ficha.
  await page.goto('/en/app/people/settings?tab=training', { waitUntil: 'networkidle' });
  await row.getByRole('button').nth(1).click();
  await page.getByRole('alertdialog').getByRole('button').last().click();
  await expect(row).toHaveCount(0);
  expect((await ok<{ trainings: Array<{ type: { name: string } }> }>(request.get(`/api/people/employees/${employee.id}/trainings`))).trainings.some((s) => s.type.name === course)).toBe(false);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('la persona registra un curso que se lo permite; un par no ve sus capacitaciones', async ({ browser, baseURL, request }) => {
  const course = `Security basics ${uid()}`;
  const { type } = await ok<{ type: { id: string } }>(request.post('/api/people/trainings', { data: { name: course, selfComplete: true } }));
  const strict = await ok<{ type: { id: string } }>(request.post('/api/people/trainings', { data: { name: `HR only ${uid()}` } }));
  const me = await member(browser, baseURL!, `Selma Self ${uid()}`);
  const peer = await member(browser, baseURL!, `Pedro Peer ${uid()}`);
  const { employees } = await ok<{ employees: Array<{ id: string; userId: string | null }> }>(request.get('/api/people/employees'));
  const myId = employees.find((e) => e.userId === me.userId)!.id;
  try {
    await me.page.goto(`/en/app/people/${myId}?tab=training`, { waitUntil: 'networkidle' });
    const panel = me.page.getByTestId('people-training');
    await expect(panel).toBeVisible();
    await panel.getByTestId('people-training-record').click();
    const rec = me.page.getByTestId('people-training-form');
    // Solo el curso que la persona puede registrar.
    await expect(rec.locator('#trn-type option')).toHaveCount(1);
    await expect(rec.locator('#trn-type option')).toHaveAttribute('value', type.id);
    await rec.locator('#trn-date').fill('2024-05-02');
    await rec.locator('#trn-date').press('Enter');
    await expect(rec).toHaveCount(0);
    const item = panel.getByTestId('people-training-item').filter({ hasText: course });
    await expect(item).toHaveAttribute('data-status', 'done');
    await expect(panel.getByTestId('people-training-record-row')).toHaveCount(1);
    // El de solo HR: la API lo rechaza.
    expect((await me.ctx.request.post(`/api/people/employees/${myId}/trainings`, { data: { typeId: strict.type.id, completedOn: '2024-05-02' } })).status()).toBe(403);

    // Un par: ni pestaña ni API.
    await peer.page.goto(`/en/app/people/${myId}?tab=training`, { waitUntil: 'networkidle' });
    await expect(peer.page.getByTestId('people-training')).toHaveCount(0);
    expect((await peer.ctx.request.get(`/api/people/employees/${myId}/trainings`)).status()).toBe(404);
  } finally {
    await request.delete(`/api/people/trainings/${type.id}`);
    await request.delete(`/api/people/trainings/${strict.type.id}`);
    await me.ctx.close();
    await peer.ctx.close();
  }
});
