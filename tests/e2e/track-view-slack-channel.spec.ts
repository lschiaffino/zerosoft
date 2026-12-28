import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track: una vista guardada publica en un canal de Slack cuando entra un issue
 * nuevo (como Linear), con el Slack falso. Sin Slack conectado, la opción del
 * menú de vistas está deshabilitada con un link a conectarlo. El admin (demo)
 * conecta Slack, elige #eng para su vista de urgentes desde el menú y un
 * urgente nuevo de un team abierto sale al canal (la cola de Slack lo manda);
 * uno de un team privado no sale. Quitar el canal corta los mensajes, y
 * desconectar Slack borra el canal de la vista. A 1280 y a 390 sin scroll
 * lateral, con capturas en los cinco aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const URGENT = { match: 'and', rules: [{ field: 'priority', op: 'is', values: ['urgent'] }] };

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

/** Mensajes a canales encolados por una vista para un issue (y si ya salieron). */
async function viewPosts(issueId: string, viewId?: string) {
  return sql(
    `SELECT status, json_extract(payload, '$.channel') AS channel, json_extract(payload, '$.viewId') AS view_id FROM track_integration_outbox
     WHERE provider = 'slack' AND kind = 'view_post' AND json_extract(payload, '$.issueId') = ? ${viewId ? "AND json_extract(payload, '$.viewId') = ?" : ''}`,
    viewId ? [issueId, viewId] : [issueId],
  );
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

/** Abre el menú de vistas y el panel del canal de la vista `name`. */
async function openChannelPanel(page: Page, name: string) {
  await page.goto('/en/app/track/issues', { waitUntil: 'networkidle' });
  await page.getByTestId('track-saved-views').click();
  const row = page.getByTestId('track-saved-view').filter({ hasText: name });
  const button = row.getByTestId('track-view-channel');
  await expect(button).toBeVisible();
  return button;
}

async function shots(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      await noHorizontalScroll(page);
      await expect(page.getByTestId('track-view-channel-panel')).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-view-slack-channel-${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('canal de Slack de una vista: deshabilitado sin Slack, elegir, publicar, privado no, quitar y desconectar', async ({ page, request }) => {
  test.setTimeout(300_000);
  const tag = uid();
  await request.delete('/api/track/integrations/slack');
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Channel ${tag}` } }));
  const hidden = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Hidden ch ${tag}` } }));
  await sql("UPDATE track_projects SET visibility = 'private' WHERE id = ?", [hidden.id]);
  await sql("INSERT OR IGNORE INTO track_project_access (project_id, user_id, added_by) VALUES (?, 'demo', 'demo')", [hidden.id]);
  const name = `Urgent channel ${tag}`;
  const view = await ok<{ id: string }>(
    request.post('/api/track/list-views', { data: { key: 'workspace-issues', name, filters: URGENT, viewType: 'list', sort: 'manual', shared: false } }),
  );
  // Otra vista del demo, sin filtros, a #general: sirve para saber que el evento de un issue ya pasó.
  const allName = `All channel ${tag}`;
  const all = await ok<{ id: string }>(
    request.post('/api/track/list-views', { data: { key: 'workspace-issues', name: allName, filters: {}, viewType: 'list', sort: 'manual', shared: false } }),
  );

  try {
    await page.setViewportSize({ width: 1280, height: 800 });

    // Sin Slack: la opción está, deshabilitada, con un link a conectarlo.
    let button = await openChannelPanel(page, name);
    await expect(button).toHaveAttribute('data-state', 'disconnected');
    await button.click();
    const panel = page.getByTestId('track-view-channel-panel');
    await expect(panel).toHaveAttribute('data-state', 'disconnected');
    await expect(panel.getByTestId('track-view-channel-select')).toBeDisabled();
    await expect(panel.getByTestId('track-view-channel-connect')).toHaveAttribute('href', /\/app\/track\/settings\?tab=integrations/);
    // Esc cierra el panel y deja el foco en su botón.
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
    expect((await request.post('/api/track/view-channels', { data: { kind: 'list', viewId: view.id, channelId: 'C_ENG' } })).status()).toBe(409);

    // El admin conecta el Slack (falso) del workspace.
    const install = await request.get('/api/track/slack/install', { maxRedirects: 0 });
    expect(install.status(), await install.text()).toBeGreaterThanOrEqual(300);

    // Elige #eng desde el menú de la vista.
    button = await openChannelPanel(page, name);
    await expect(button).toHaveAttribute('data-state', 'off');
    await button.click();
    const select = page.getByTestId('track-view-channel-panel').getByTestId('track-view-channel-select');
    await expect(select).toBeEnabled();
    await expect(select.locator('option[value="C_ENG"]')).toHaveCount(1);
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/track/view-channels') && r.request().method() === 'POST');
    await select.selectOption('C_ENG');
    expect((await saved).ok()).toBe(true);
    await expect(button).toHaveAttribute('data-state', 'on');
    await expect(select).toHaveValue('C_ENG');
    await expect.poll(async () => String((await sql("SELECT channel_id FROM track_view_slack_channels WHERE view_kind = 'list' AND view_id = ?", [view.id]))[0]?.channel_id ?? '')).toBe('C_ENG');
    await noHorizontalScroll(page);
    await shots(page, '1280');
    expect((await request.post('/api/track/view-channels', { data: { kind: 'list', viewId: all.id, channelId: 'C_GENERAL' } })).ok()).toBe(true);

    // Un urgente de un team privado (que el demo ve) y uno de un team abierto: solo el abierto sale.
    const secret = await ok<{ id: string }>(request.post(`/api/track/projects/${hidden.id}/issues`, { data: { title: `Secret ${tag}`, priority: 'urgent' } }));
    const entered = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Checkout down ${tag}`, priority: 'urgent' } }));
    await expect.poll(async () => (await viewPosts(entered.id, view.id)).map((r) => `${r.channel}:${r.status}`).join(','), { timeout: 30_000 }).toBe('C_ENG:sent');
    // Un alta que no entra a la vista de urgentes: sale por la otra vista y no por esta.
    const low = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Low ${tag}`, priority: 'low' } }));
    await expect.poll(async () => (await viewPosts(low.id, all.id)).length, { timeout: 30_000 }).toBe(1);
    expect(await viewPosts(low.id, view.id)).toHaveLength(0);
    // Lo del team privado no salió por ninguna vista.
    expect(await viewPosts(secret.id)).toHaveLength(0);

    // A 390, el panel entra sin scroll lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    button = await openChannelPanel(page, name);
    await button.click();
    await expect(page.getByTestId('track-view-channel-panel').getByTestId('track-view-channel-select')).toHaveValue('C_ENG');
    await shots(page, '390');

    // Quita el canal: ya no publica.
    const removed = page.waitForResponse((r) => r.url().includes('/api/track/view-channels?') && r.request().method() === 'DELETE');
    await page.getByTestId('track-view-channel-panel').getByTestId('track-view-channel-select').selectOption('');
    expect((await removed).ok()).toBe(true);
    await expect(button).toHaveAttribute('data-state', 'off');
    const afterRemove = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `After ${tag}`, priority: 'urgent' } }));
    await expect.poll(async () => (await viewPosts(afterRemove.id, all.id)).length, { timeout: 30_000 }).toBe(1);
    expect(await viewPosts(afterRemove.id, view.id)).toHaveLength(0);

    // Desconectar Slack borra los canales de las vistas y la opción vuelve a estar deshabilitada.
    expect((await request.delete('/api/track/integrations/slack')).ok()).toBe(true);
    expect(await sql('SELECT 1 FROM track_view_slack_channels WHERE view_id IN (?, ?)', [view.id, all.id])).toHaveLength(0);
    await page.setViewportSize({ width: 1280, height: 800 });
    button = await openChannelPanel(page, name);
    await expect(button).toHaveAttribute('data-state', 'disconnected');
  } finally {
    await request.delete('/api/track/integrations/slack');
    await request.delete(`/api/track/list-views?id=${view.id}`).catch(() => undefined);
    await request.delete(`/api/track/list-views?id=${all.id}`).catch(() => undefined);
  }
});
