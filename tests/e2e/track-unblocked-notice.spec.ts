import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Track: "ya no está bloqueado" (como Linear). Otra persona cierra el issue que bloqueaba, y quien sigue el
 * issue bloqueado lo ve en Priority de su bandeja, con qué se cerró. A 1280 y a 390, claro y oscuro, sin
 * scroll al costado.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function sql(statement: string, args: string[]) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

test('cerrar el issue que bloqueaba avisa en la bandeja de quien sigue el bloqueado', async ({ page, request, browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Unblock ${tag}` } }));
  const blocker = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Blocker ${tag}` } }));
  // El demo lo crea: queda suscripto.
  const blocked = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Blocked ${tag}` } }));
  await ok(request.post(`/api/track/issues/${blocker.id}/relations`, { data: { relatedIssueId: blocked.id, type: 'blocks' } }));
  const { rows: statuses } = await ok<{ rows: Array<{ id: string; category: string }> }>(request.get(`/api/track/projects/${team.id}/statuses`));
  const done = statuses.find((s) => s.category === 'done');
  expect(done).toBeTruthy();

  // Otra persona del workspace cierra el bloqueante.
  const leo = `leo-unblock-${tag}@darwin-e2e.io`;
  const invite = await request.post('/api/teams/invites', { data: { emails: [leo], role: 'member' } });
  expect(invite.ok(), await invite.text()).toBe(true);
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [leo]))[0]?.token);
  const leoCtx = await browser.newContext({ baseURL });
  await leoCtx.addCookies([{ name: 'zs_e2e_as', value: leo, url: baseURL! }]);
  try {
    const accepted = await leoCtx.request.post('/api/teams/accept', { data: { token } });
    expect(accepted.ok(), await accepted.text()).toBe(true);
    const closed = await leoCtx.request.patch(`/api/track/issues/${blocker.id}`, { data: { statusId: done!.id } });
    expect(closed.ok(), await closed.text()).toBe(true);
    // Quien lo cerró no recibe nada por esto.
    const own = await leoCtx.request.get('/api/notifications?limit=50');
    expect(own.ok()).toBe(true);
    expect(await own.text()).not.toContain('unblocked');
  } finally {
    await leoCtx.close();
  }

  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const scheme of ['light', 'dark'] as const) {
      const at = `${width} ${scheme}`;
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/en/app/track/inbox', { waitUntil: 'networkidle' });
      const row = page.locator('[data-testid="track-inbox-item"][data-reason="unblocked"]').filter({ hasText: blocked.identifier });
      await expect(row, at).toBeVisible({ timeout: 30_000 });
      // En Priority, con el issue desbloqueado como título y qué se cerró en la línea gris.
      await expect(row, at).toHaveAttribute('data-tab', 'priority');
      await expect(row, at).toContainText(`Blocked ${tag}`);
      await expect(row.getByTestId('track-inbox-reason'), at).toContainText(`${blocker.identifier} Blocker ${tag}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), at).toBeLessThanOrEqual(0);
      await info.attach(`unblocked-inbox-${width}-${scheme}`, { body: await page.screenshot(), contentType: 'image/png' });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // El aviso lleva al issue desbloqueado.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-testid="track-inbox-item"][data-reason="unblocked"]').filter({ hasText: blocked.identifier }).getByRole('link').first().click();
  await page.waitForURL(new RegExp(`/en/app/track/(issues|inbox)/${blocked.id}`));
});

test('marcar y quitar un bloqueo a mano avisa a quien sigue el issue bloqueado', async ({ page, request, browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Blocks ${tag}` } }));
  const blocker = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Blocker ${tag}` } }));
  const blocked = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Blocked ${tag}` } }));

  const leo = `leo-blocks-${tag}@darwin-e2e.io`;
  const invite = await request.post('/api/teams/invites', { data: { emails: [leo], role: 'member' } });
  expect(invite.ok(), await invite.text()).toBe(true);
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [leo]))[0]?.token);
  const leoCtx = await browser.newContext({ baseURL });
  await leoCtx.addCookies([{ name: 'zs_e2e_as', value: leo, url: baseURL! }]);
  const row = (reason: 'blocked' | 'unblocked') => page.locator(`[data-testid="track-inbox-item"][data-reason="${reason}"]`).filter({ hasText: blocked.identifier });
  try {
    const accepted = await leoCtx.request.post('/api/teams/accept', { data: { token } });
    expect(accepted.ok(), await accepted.text()).toBe(true);

    // Leo marca el bloqueo: el demo (creador del bloqueado) lo ve en Priority.
    const made = await ok<{ rows: Array<{ id: string; related_issue_id: string }> }>(leoCtx.request.post(`/api/track/issues/${blocker.id}/relations`, { data: { relatedIssueId: blocked.id, type: 'blocks' } }));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/app/track/inbox', { waitUntil: 'networkidle' });
    await expect(row('blocked')).toBeVisible({ timeout: 30_000 });
    await expect(row('blocked')).toHaveAttribute('data-tab', 'priority');
    await expect(row('blocked').getByTestId('track-inbox-reason')).toContainText(`${blocker.identifier} Blocker ${tag}`);
    await info.attach('blocked-inbox-1280', { body: await page.screenshot(), contentType: 'image/png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(row('blocked')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await info.attach('blocked-inbox-390', { body: await page.screenshot(), contentType: 'image/png' });

    // Leo quita el bloqueo: llega "ya no está bloqueado".
    const gone = await leoCtx.request.delete(`/api/track/issues/${blocker.id}/relations?relationId=${made.rows.find((r) => r.related_issue_id === blocked.id)?.id}`);
    expect(gone.ok(), await gone.text()).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(row('unblocked')).toBeVisible({ timeout: 30_000 });
    await expect(row('unblocked').getByTestId('track-inbox-reason')).toContainText(`${blocker.identifier} Blocker ${tag}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  } finally {
    await leoCtx.close();
  }
});
