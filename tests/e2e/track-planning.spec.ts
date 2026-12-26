import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Track, planificación (como Linear): plans con updates, initiatives,
 * roadmap con barras arrastrables, métricas de cycle, insights, dashboards y
 * auto-cierre / auto-archivo.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function team(request: APIRequestContext) {
  const name = `Plan team ${uid()}`;
  const p = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name } }));
  const statuses = await ok<{ rows: Array<{ id: string; category: string }> }>(request.get(`/api/track/projects/${p.id}/statuses`));
  return { id: p.id, name, status: (c: string) => statuses.rows.find((s) => s.category === c)!.id };
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
});

test('plan: crear desde la lista, propiedades, issues y update con salud', async ({ page, request }) => {
  const t = await team(request);
  const issue = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${t.id}/issues`, { data: { title: `Plan issue ${uid()}`, statusId: t.status('done') } }));
  const name = `Checkout ${uid()}`;

  await page.goto('/en/app/track/projects', { waitUntil: 'networkidle' });
  await page.getByTestId('tp-new-plan').click();
  const modal = page.getByTestId('tp-new-plan-modal');
  await modal.getByLabel('Name').fill(name);
  // Chips con picker tipeado (sin selects): estado y team.
  await expect(modal.locator('select, input[type="date"]')).toHaveCount(0);
  await page.getByTestId('tp-new-status').click();
  await page.keyboard.type('progress');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tp-new-status')).toContainText('In progress');
  await page.getByTestId('tp-new-team').click();
  await page.keyboard.type(t.name);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tp-new-team')).toContainText(t.name);
  await modal.getByLabel('Name').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/track\/projects\/[0-9a-f-]{36}/);
  await expect(page.getByTestId('tp-plan-name')).toHaveValue(name);

  // Fecha objetivo desde el panel de propiedades.
  // Chip de fecha como Linear: se tipea la fecha y Enter.
  await page.getByTestId('tp-prop-target').click();
  await page.keyboard.type('2026-12-15');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tp-prop-target')).toContainText('Dec 15');
  await expect.poll(async () => (await (await request.get(page.url().replace(/.*\/app\/track\/projects\//, '/api/track/plans/'))).json()).plan.target_date).toBe('2026-12-15');

  // Issues: uno existente se suma desde fuera (⌘K, la propiedad Project o arrastrando); la lista lo muestra.
  const planId = page.url().replace(/.*\/app\/track\/projects\//, '').split(/[?#]/)[0];
  await ok(request.post(`/api/track/plans/${planId}/issues`, { data: { action: 'add', issueIds: [issue.id] } }));
  await page.getByTestId('tp-tab-issues').click();
  await expect(page.getByTestId('tp-plan-issues')).toContainText(issue.identifier);
  // Crear uno nuevo dentro del plan con el "+" del grupo (Done: nace terminado).
  await page.getByTestId('tp-plan-issues').locator('.track-quick-add-btn').first().click();
  await page.keyboard.type('Hecho desde el plan');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tp-plan-issues')).toContainText('Hecho desde el plan');

  // Update con salud: aparece en el feed y la salud del plan cambia.
  await page.getByTestId('tp-tab-updates').click();
  await page.locator('.tp-health-opt', { hasText: 'At risk' }).click();
  await page.getByTestId('tp-update-body').fill('Falta el diseño final');
  await page.getByTestId('tp-update-post').click();
  await expect(page.getByTestId('tp-update').first()).toContainText('Falta el diseño final');
  await expect(page.getByTestId('tp-updates-feed')).toContainText('target date');
  await page.getByTestId('tp-tab-overview').click();
  await expect(page.getByTestId('tp-progress-detail')).toContainText('2 of 2 issues completed');

  // La lista lo muestra con su salud; renombrar se ve en la lista.
  await page.goto('/en/app/track/projects', { waitUntil: 'networkidle' });
  const row = page.getByTestId('tp-plans-list').locator('.tp-row', { hasText: name });
  await expect(row).toContainText('At risk');
});

test('roadmap: la barra se arrastra y cambia las fechas; zoom y oscuro a 390px', async ({ page, request }) => {
  // Fechas relativas a hoy: el roadmap abre centrado en hoy y una barra ya vencida queda fuera de pantalla.
  const day = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const name = `Roadmap ${uid()}`;
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name, status: 'in_progress', startDate: day(0), targetDate: day(16) } }));
  await ok(request.post(`/api/track/plans/${plan.id}/milestones`, { data: { name: 'Beta', targetDate: day(8) } }));
  await page.goto('/en/app/track/roadmap?zoom=week', { waitUntil: 'networkidle' });
  const bar = page.getByTestId('tp-bar').filter({ hasText: name });
  await expect(bar).toBeVisible();
  await expect(page.locator('.tp-tl-ms').first()).toBeVisible();
  const box = (await bar.boundingBox())!;
  // En zoom semana un día = 28px: 3 días a la derecha.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 4 });
  await page.mouse.move(box.x + box.width / 2 + 84, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await (await request.get(`/api/track/plans/${plan.id}`)).json()).plan.start_date).toBe(day(3));
  expect((await (await request.get(`/api/track/plans/${plan.id}`)).json()).plan.target_date).toBe(day(19));
  // Teclado: flecha izquierda mueve un día.
  await bar.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await (await request.get(`/api/track/plans/${plan.id}`)).json()).plan.start_date).toBe(day(2));

  await page.getByTestId('tp-zoom-quarter').click();
  await expect(page).toHaveURL(/zoom=quarter/);

  await page.context().addCookies([{ name: 'zs_theme', value: 'dark', url: page.url() }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/track/roadmap', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll).toBeLessThanOrEqual(inner + 1);
});

test('initiative: sumar un plan, progreso y página', async ({ page, request }) => {
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Ini plan ${uid()}`, status: 'in_progress' } }));
  const planName = (await ok<{ plan: { name: string } }>(request.get(`/api/track/plans/${plan.id}`))).plan.name;
  const name = `Goal ${uid()}`;
  await page.goto('/en/app/track/initiatives', { waitUntil: 'networkidle' });
  // "New initiative" va en la cabecera de la página, como "New project" en Projects.
  await expect(page.locator('.ui-page-actions').getByTestId('tp-new-initiative')).toBeVisible();
  await page.getByTestId('tp-new-initiative').click();
  await page.getByTestId('tp-new-initiative-modal').getByLabel('Name').fill(name);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/track\/initiatives\/[0-9a-f-]{36}/);
  await page.getByTestId('tp-ini-add-plan').selectOption(plan.id);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByTestId('tp-initiative-plans')).toContainText(planName);
  await page.goto('/en/app/track/initiatives', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-initiatives')).toContainText(name);
});

test('cycle: métricas con burn-up, scope creep y capacidad', async ({ page, request }) => {
  const t = await team(request);
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const cycle = await ok<{ id: string }>(request.post(`/api/track/projects/${t.id}/cycles`, { data: { name: `Sprint ${uid()}`, startAt: day(-4), endAt: day(9) } }));
  await ok(request.post(`/api/track/projects/${t.id}/issues`, { data: { title: 'en el cycle', cycleId: cycle.id, statusId: t.status('done') } }));
  await page.goto(`/en/app/track/cycles/${cycle.id}?tab=progress`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-cycle-detail')).toBeVisible();
  await expect(page.getByTestId('tp-stat-completed')).toContainText('1');
  await expect(page.getByRole('img', { name: 'Burn-up' })).toBeVisible();
  await expect(page.getByTestId('tp-stat-capacity')).toBeVisible();
  await page.goto('/en/app/track/cycles', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-cycles')).toContainText('Current');
});

test('insights → dashboard: medida, CSV y agregar como widget', async ({ page, request }) => {
  const t = await team(request);
  await ok(request.post(`/api/track/projects/${t.id}/issues`, { data: { title: `Insight ${uid()}`, priority: 'high' } }));
  const closed = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${t.id}/issues`, { data: { title: `Insight done ${uid()}` } }));
  await ok(request.patch(`/api/track/issues/${closed.id}`, { data: { statusId: t.status('done') } }));
  await page.goto(`/en/app/track/insights?team=${t.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-insight-table')).toBeVisible();
  await page.getByTestId('tp-segment').selectOption('priority');
  await expect(page).toHaveURL(/segment=priority/);
  const download = page.waitForEvent('download');
  await page.getByTestId('tp-export-csv').click();
  expect((await download).suggestedFilename()).toBe('track-insights.csv');
  await page.getByTestId('tp-measure').selectOption('lead_time');
  await expect(page.getByTestId('tp-segment')).toBeDisabled();
  // Scatter: un punto por issue terminado; el punto abre el issue.
  await expect(page.getByTestId('tp-scatter-dot')).toHaveCount(1);
  // En los cinco aspectos, claro y oscuro, a 1280 y 390: sin scroll lateral y con capturas para mirar.
  for (const size of [{ width: 1280, height: 860 }, PHONE]) {
    await page.setViewportSize(size);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.getByTestId('tp-scatter').scrollIntoViewIfNeeded();
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-insights-scatter-${size.width}-${look}-${scheme}.png` });
      }
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByTestId('tp-scatter-dot').click();
  await expect(page).toHaveURL(new RegExp(`/app/track/issue/${closed.identifier}(/|$)`));
  await page.goBack({ waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/measure=lead_time/);
  // La vuelta atrás es del router del cliente: se espera a que Insights esté de nuevo con su gráfico (si no, la vuelta
  // termina después del cambio de medida y la deja en Lead time, y el dashboard recibía esa medida).
  await expect(page.getByTestId('tp-scatter-dot')).toHaveCount(1);
  await page.getByTestId('tp-measure').selectOption('count');
  await expect(page).not.toHaveURL(/measure=/);
  await expect(page.getByTestId('tp-measure')).toHaveValue('count');
  await expect(page.getByTestId('tp-scatter')).toHaveCount(0);

  const dash = `Weekly ${uid()}`;
  await page.getByTestId('tp-add-to-dashboard').click();
  const modal = page.getByTestId('tp-add-dashboard-modal');
  await modal.getByLabel('Dashboards').selectOption('new');
  await page.getByTestId('tp-add-dashboard-name').fill(dash);
  // Si la consulta cambia con el diálogo abierto (una vuelta atrás que termina tarde), lo elegido se conserva y se agrega
  // la consulta vigente. Estado propio (no el del router): Next ignora el replaceState que lleva su marca __NA.
  await page.evaluate(() => {
    const u = new URL(window.location.href);
    u.searchParams.set('slice', 'priority');
    window.history.replaceState({}, '', u.toString());
  });
  await expect(page.getByTestId('tp-slice')).toHaveValue('priority');
  await expect(page.getByTestId('tp-add-dashboard-target')).toHaveValue('new');
  await expect(page.getByTestId('tp-add-dashboard-name')).toHaveValue(dash);
  // Crea el dashboard y después el widget: se espera esa respuesta (la señal que espera la persona), no un tiempo fijo.
  const added = page.waitForResponse(
    (r) => /^\/api\/track\/dashboards\/[^/]+\/widgets$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST',
    { timeout: 30_000 },
  );
  await page.getByTestId('tp-add-dashboard-confirm').click();
  const addedRes = await added;
  expect(addedRes.ok()).toBe(true);
  expect((addedRes.request().postDataJSON() as { query: { measure: string; slice: string } }).query).toMatchObject({ measure: 'count', slice: 'priority' });
  await expect(page.getByRole('status').filter({ hasText: dash })).toBeVisible();

  await page.goto('/en/app/track/dashboards', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: dash }).click();
  await expect(page.getByTestId('tp-widgets').locator('.tp-widget')).toHaveCount(1);
  await expect(page.getByTestId('tp-widgets')).toContainText('Issue count');
});

test('ajustes: auto-cierre muestra cuántos issues cerraría y el archivo restaura', async ({ page, request }) => {
  const t = await team(request);
  await page.goto('/en/app/track/settings?tab=automations', { waitUntil: 'networkidle' });
  await page.locator('#tp-auto-team').selectOption(t.id);
  await page.getByTestId('tp-auto-close').selectOption('3');
  await expect(page.getByTestId('tp-stale-count')).toContainText('No issues would close today.');
  const conf = await ok<{ autoCloseMonths: number }>(request.get(`/api/track/projects/${t.id}/automation`));
  expect(conf.autoCloseMonths).toBe(3);
  await page.getByTestId('tp-auto-archive').selectOption('6');
  await expect(page.getByText('No archived issues.')).toBeVisible();
});

test('⌘K: acciones de planificación', async ({ page }) => {
  await page.goto('/en/app/track/projects', { waitUntil: 'networkidle' });
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await dialog.getByRole('combobox').fill('Roadmap');
  await dialog.getByRole('option', { name: /Roadmap/ }).first().click();
  await expect(page).toHaveURL(/\/app\/track\/roadmap/);
});
