import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Track: suscribirse a una vista guardada (como Linear). El demo comparte una
 * vista de Issues con un filtro; Leo, del mismo workspace, la sigue con la
 * campana del menú de vistas. Un issue que entra a la vista (al crearlo o al
 * cambiarlo) le deja un aviso en el Inbox con el motivo "vista"; uno de un team
 * privado que Leo no ve, no. Con la vista seguida, el botón de Slack prende el
 * aviso también por DM (el envío lo cubren las pruebas unitarias). Dejar de
 * seguirla corta los avisos de esa vista.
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

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

const NOTICES = "FROM notifications WHERE type = 'track_view' AND source_id = ? AND user_id = (SELECT id FROM users WHERE email = ?)";

/** Avisos de vista que tiene Leo por un issue (los crea el servidor después de responder). */
async function viewNotices(email: string, issueId: string): Promise<number> {
  return Number((await sql(`SELECT COUNT(*) AS c ${NOTICES}`, [issueId, email]))[0]?.c ?? 0);
}

/** Vista que nombra el aviso de Leo por un issue ('' si no hay). */
async function noticeView(email: string, issueId: string): Promise<string> {
  const rows = await sql(`SELECT meta ${NOTICES}`, [issueId, email]);
  return rows.length ? String((JSON.parse(String(rows[0].meta)) as { viewId?: string }).viewId ?? '') : '';
}

test('seguir una vista: avisa en el Inbox cuando un issue entra, solo de lo que se ve', async ({ request, browser, baseURL }) => {
  test.setTimeout(240_000);
  const tag = uid();
  const leo = `leo-viewsubs-${tag}@viewsubs-e2e.io`;
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Follow ${tag}` } }));
  // Un team privado del demo: Leo no lo ve.
  const hidden = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Hidden ${tag}` } }));
  await sql("UPDATE track_projects SET visibility = 'private' WHERE id = ?", [hidden.id]);
  await sql("INSERT OR IGNORE INTO track_project_access (project_id, user_id, added_by) VALUES (?, 'demo', 'demo')", [hidden.id]);

  const invite = await request.post('/api/teams/invites', { data: { emails: [leo], role: 'member' } });
  expect(invite.ok(), await invite.text()).toBe(true);
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [leo]))[0]?.token);
  const leoCtx = await browser.newContext({ baseURL });
  await leoCtx.addCookies([{ name: 'zs_e2e_as', value: leo, url: baseURL! }]);
  try {
    expect((await leoCtx.request.post('/api/teams/accept', { data: { token } })).ok()).toBe(true);
    await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [leo]);

    // El demo comparte una vista de Issues: solo los urgentes.
    const name = `Urgent follow ${tag}`;
    const urgentOnly = { match: 'and', rules: [{ field: 'priority', op: 'is', values: ['urgent'] }] };
    const view = await ok<{ id: string }>(
      request.post('/api/track/list-views', { data: { key: 'workspace-issues', name, filters: urgentOnly, viewType: 'list', sort: 'manual', shared: true } }),
    );

    // Leo la sigue desde el menú de vistas.
    const leoPage = await leoCtx.newPage();
    await leoPage.setViewportSize({ width: 1280, height: 800 });
    await leoPage.goto('/en/app/track/issues');
    await leoPage.getByTestId('track-saved-views').click();
    const bell = leoPage.getByTestId('track-saved-view').filter({ hasText: name }).getByTestId('track-view-subscribe');
    await expect(bell).toHaveAttribute('aria-pressed', 'false');
    const subscribed = leoPage.waitForResponse((r) => r.url().includes('/api/track/view-subscriptions') && r.request().method() === 'POST');
    await bell.click();
    expect((await subscribed).ok()).toBe(true);
    await expect(bell).toHaveAttribute('aria-pressed', 'true');

    // Con la vista seguida aparece "también en Slack": se prende y queda guardado en la suscripción.
    const slackBtn = leoPage.getByTestId('track-saved-view').filter({ hasText: name }).getByTestId('track-view-subscribe-slack');
    await expect(slackBtn).toHaveAttribute('aria-pressed', 'false');
    const slackSaved = leoPage.waitForResponse((r) => r.url().includes('/api/track/view-subscriptions') && r.request().method() === 'POST');
    await slackBtn.click();
    expect((await slackSaved).ok()).toBe(true);
    await expect(slackBtn).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => Number((await sql('SELECT slack FROM track_view_subscriptions WHERE view_id = ?', [view.id]))[0]?.slack ?? -1)).toBe(1);

    // Un urgente del team privado: Leo no lo ve (se mira al final, cuando ya llegaron los avisos de después).
    const secret = await ok<{ id: string }>(request.post(`/api/track/projects/${hidden.id}/issues`, { data: { title: `Secret ${tag}`, priority: 'urgent' } }));

    // Un alta que entra a la vista.
    const entered = await ok<{ id: string; identifier: string }>(
      request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Checkout down ${tag}`, priority: 'urgent' } }),
    );
    await expect.poll(() => viewNotices(leo, entered.id), { timeout: 30_000 }).toBe(1);
    expect(await noticeView(leo, entered.id)).toBe(view.id);

    // Un alta que no entra; después cambia y entra.
    const later = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Slow search ${tag}`, priority: 'low' } }));
    expect((await request.patch(`/api/track/issues/${later.id}`, { data: { priority: 'urgent' } })).ok()).toBe(true);
    await expect.poll(() => viewNotices(leo, later.id), { timeout: 30_000 }).toBe(1);

    // El Inbox de Leo muestra el aviso con el motivo de la vista.
    await leoPage.goto('/en/app/track/inbox?tab=other', { waitUntil: 'networkidle' });
    const notice = leoPage.locator('[data-testid="track-inbox-item"][data-reason="view"]').filter({ hasText: entered.identifier });
    await expect(notice.first()).toBeVisible();
    await expect(notice.first().getByTestId('track-inbox-reason')).toContainText(name);

    // Deja de seguirla desde el mismo botón.
    await leoPage.goto('/en/app/track/issues');
    await leoPage.getByTestId('track-saved-views').click();
    const bellAgain = leoPage.getByTestId('track-saved-view').filter({ hasText: name }).getByTestId('track-view-subscribe');
    await expect(bellAgain).toHaveAttribute('aria-pressed', 'true');
    await expect(leoPage.getByTestId('track-saved-view').filter({ hasText: name }).getByTestId('track-view-subscribe-slack')).toHaveAttribute('aria-pressed', 'true');
    await bellAgain.click();
    await expect(bellAgain).toHaveAttribute('aria-pressed', 'false');
    // Sin seguirla, el botón de Slack no está.
    await expect(leoPage.getByTestId('track-saved-view').filter({ hasText: name }).getByTestId('track-view-subscribe-slack')).toHaveCount(0);
    await expect.poll(async () => Number((await sql('SELECT COUNT(*) AS c FROM track_view_subscriptions WHERE view_id = ?', [view.id]))[0]?.c ?? 0)).toBe(0);

    // Sigue otra vista compartida, sin filtros: el próximo urgente avisa por esa y ya no por la primera.
    const everything = await ok<{ id: string }>(
      request.post('/api/track/list-views', { data: { key: 'workspace-issues', name: `Everything ${tag}`, filters: {}, viewType: 'list', sort: 'manual', shared: true } }),
    );
    expect((await leoCtx.request.post('/api/track/view-subscriptions', { data: { kind: 'list', viewId: everything.id, subscribed: true } })).ok()).toBe(true);
    const after = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `After ${tag}`, priority: 'urgent' } }));
    await expect.poll(() => noticeView(leo, after.id), { timeout: 30_000 }).toBe(everything.id);
    expect(await viewNotices(leo, after.id)).toBe(1);
    // Lo del team privado nunca llegó.
    expect(await viewNotices(leo, secret.id)).toBe(0);

    // En el teléfono la campana entra en la fila, sin scroll lateral.
    await leoPage.setViewportSize({ width: 390, height: 844 });
    await leoPage.goto('/en/app/track/issues');
    await leoPage.getByTestId('track-saved-views').click();
    await expect(leoPage.getByTestId('track-saved-view').filter({ hasText: name }).getByTestId('track-view-subscribe')).toBeInViewport();
    await expect(leoPage.getByTestId('track-saved-view').filter({ hasText: `Everything ${tag}` }).getByTestId('track-view-subscribe-slack')).toBeInViewport();
    expect(await leoPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await leoCtx.close();
    await sql("DELETE FROM team_members WHERE team_id IN (SELECT id FROM teams WHERE owner_id = 'demo') AND user_id = (SELECT id FROM users WHERE email = ?)", [leo]);
    await sql("UPDATE team_invites SET status = 'revoked' WHERE email = ?", [leo]);
  }
});
