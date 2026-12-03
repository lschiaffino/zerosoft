import fs from 'fs';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM Dashboards: mandar un dashboard por email (Acciones › Enviar por email).
 * El owner programa uno mensual para otra persona y lo ve en la lista; a
 * 1280 el cron lo manda (email capturado, nunca real) y la persona se da de
 * baja con el link del email; a 390 el owner lo frena. Quien solo mira lo
 * programa para sí. Los números de cada destinatario los prueban los tests
 * unitarios con el mailer falso.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const BASE = Number(process.env.E2E_PORT) || 3210;
const CRON = { authorization: 'Bearer e2e-cron' };

test.describe.configure({ timeout: 150_000 });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource/i.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });
  return errors;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Otra persona del workspace demo con el CRM (cookie zs_e2e_as). */
async function member(browser: Browser, demoReq: APIRequestContext) {
  const email = `dash-email-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL: `http://localhost:${BASE}` });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: `http://localhost:${BASE}` }]);
  const p = await ctx.newPage();
  await p.goto('/en/app', { waitUntil: 'domcontentloaded' });
  await p.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  // El workspace del usuario demo (su id depende de la base; el primer pedido del demo lo crea).
  await demoReq.get('/api/crm/dashboards');
  const demo = String((await sql("SELECT id FROM users WHERE email = 'demo@zerosoft.ai'"))[0].id);
  let team = (await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [demo]))[0]?.id as string | undefined;
  if (!team) {
    team = `team-${uid()}`;
    await sql("INSERT INTO teams (id, name, owner_id) VALUES (?, 'Demo team', ?)", [team, demo]);
  }
  await sql("UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [team, id]);
  await sql("INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '[\"crm\"]')", [team, id]);
  return { ctx, id, email };
}

async function openEmailDialog(page: Page) {
  await page.getByTestId('cdb-actions').click();
  await page.locator('[role="menuitem"][data-key="email"]').click();
  const dialog = page.getByTestId('cdb-email');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('cdb-email-recipients')).toBeVisible();
  return dialog;
}

for (const width of [1280, 390]) {
  test(`programar, ver y frenar un envío por email a ${width}px; quien solo mira lo programa para sí`, async ({ page, request, browser }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 900 });
    const other = await member(browser, request);
    const name = `Emailed ${uid()}`;
    const created = await request.post('/api/crm/dashboards', { data: { name, template: 'sales', visibility: 'everyone' } });
    expect(created.ok(), await created.text()).toBe(true);
    const d = (await created.json()) as { id: string };

    await page.goto(`/en/app/crm/dashboards?d=${d.id}`, { waitUntil: 'networkidle' });
    let dialog = await openEmailDialog(page);
    await expect(dialog.getByTestId('cdb-email-row')).toHaveCount(0);
    await expect(dialog.getByTestId('cdb-email-create')).toBeDisabled();
    await dialog.getByTestId('cdb-email-frequency').selectOption('monthly');
    await dialog.getByTestId('cdb-email-monthday').selectOption('15');
    await dialog.getByTestId('cdb-email-hour').selectOption('9');
    await dialog.locator(`input[type="checkbox"][value="${other.id}"]`).check();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const saved = page.waitForResponse((r) => r.url().includes('/api/crm/dashboards/schedules') && r.request().method() === 'POST');
    await dialog.getByTestId('cdb-email-create').click();
    expect((await saved).status()).toBe(201);
    await expect(dialog.getByTestId('cdb-email-row')).toHaveCount(1);

    // Esc cierra; al reabrir sigue ahí.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    dialog = await openEmailDialog(page);
    await expect(dialog.getByTestId('cdb-email-row')).toHaveCount(1);
    const scheduleId = (await (await saved).json()) as { id: string };
    const file = process.env.E2E_MAIL_FILE;
    if (width === 1280 && file) {
      // Vencido: el cron de cada hora lo manda a la persona, con el link al dashboard y el de baja.
      await sql("UPDATE crm_dashboard_schedules SET next_run_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", [scheduleId.id]);
      expect((await request.get('/api/cron/tick', { headers: CRON })).ok()).toBe(true);
      const mail = fs.existsSync(file)
        ? fs
            .readFileSync(file, 'utf8')
            .trim()
            .split('\n')
            .map((l) => JSON.parse(l) as { to: string; subject: string; text: string })
            .find((m) => m.to === other.email && m.subject.includes(name))
        : undefined;
      expect(mail?.text).toContain(`/app/crm/dashboards?d=${d.id}`);
      const unsub = /(\/en\/email\/unsubscribe\?t=\S+)/.exec(mail?.text ?? '')?.[1];
      expect(unsub).toBeTruthy();
      await page.keyboard.press('Escape');
      // La baja: abrir el link no cambia nada; el botón la confirma y el envío (sin nadie más) desaparece.
      const pu = await other.ctx.newPage();
      await pu.goto(unsub!, { waitUntil: 'networkidle' });
      const card = pu.getByTestId('email-unsubscribe');
      await expect(card).toBeVisible();
      await card.getByRole('button').click();
      await expect(card.getByRole('status')).toBeVisible();
      dialog = await openEmailDialog(page);
      await expect(dialog.getByTestId('cdb-email-row')).toHaveCount(0);
    } else {
      // Editar: el formulario se carga con el envío, se cambia a diario y se guarda en el mismo envío.
      await dialog.getByTestId('cdb-email-edit').click();
      await expect(dialog.getByTestId('cdb-email-edit')).toHaveAttribute('aria-pressed', 'true');
      await expect(dialog.getByTestId('cdb-email-frequency')).toHaveValue('monthly');
      await expect(dialog.getByTestId('cdb-email-monthday')).toHaveValue('15');
      await expect(dialog.locator(`input[type="checkbox"][value="${other.id}"]`)).toBeChecked();
      await dialog.getByTestId('cdb-email-frequency').selectOption('daily');
      await expect(dialog.getByTestId('cdb-email-monthday')).toHaveCount(0);
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const patched = page.waitForResponse((r) => r.url().includes('/api/crm/dashboards/schedules') && r.request().method() === 'PATCH');
      await dialog.getByTestId('cdb-email-create').click();
      const updated = (await (await patched).json()) as { id: string; frequency: string };
      expect(updated).toMatchObject({ id: scheduleId.id, frequency: 'daily' });
      await expect(dialog.getByTestId('cdb-email-row')).toHaveCount(1);
      await expect(dialog.getByTestId('cdb-email-edit')).toHaveAttribute('aria-pressed', 'false');
      await expect(dialog.getByTestId('cdb-email-cancel')).toHaveCount(0);
      // Cancelar deja el formulario como nuevo.
      await dialog.getByTestId('cdb-email-edit').click();
      await expect(dialog.getByTestId('cdb-email-frequency')).toHaveValue('daily');
      await dialog.getByTestId('cdb-email-cancel').click();
      await expect(dialog.getByTestId('cdb-email-frequency')).toHaveValue('weekly');
      await expect(dialog.getByTestId('cdb-email-create')).toBeDisabled();

      await dialog.getByTestId('cdb-email-stop').click();
      await expect(dialog.getByTestId('cdb-email-row')).toHaveCount(0);
    }
    await page.keyboard.press('Escape');

    // Solo mirar: la otra persona se ve elegida a sí misma y nada más.
    const access = await request.patch(`/api/crm/dashboards/${d.id}`, { data: { access: 'view' } });
    expect(access.ok()).toBe(true);
    const p2 = await other.ctx.newPage();
    await p2.setViewportSize({ width, height: 900 });
    await p2.goto(`/en/app/crm/dashboards?d=${d.id}`, { waitUntil: 'networkidle' });
    const own = await openEmailDialog(p2);
    const boxes = own.getByTestId('cdb-email-recipients').locator('input[type="checkbox"]');
    await expect(boxes).toHaveCount(1);
    await expect(boxes.first()).toBeChecked();
    await expect(boxes.first()).toBeDisabled();
    await own.getByTestId('cdb-email-create').click();
    await expect(own.getByTestId('cdb-email-row')).toHaveCount(1);

    await other.ctx.close();
    expect(errors, errors.join('\n')).toEqual([]);
  });
}
