import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';
import { e2eDb } from './helpers/db';

/**
 * Reacciones con emoji en el issue mismo, como en Linear: el botón de la barra bajo la descripción abre los emojis,
 * elegir uno lo deja como chip marcado con su cuenta, otro se suma al lado, un clic en el chip lo saca y todo sigue
 * después de recargar. Se ve en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll lateral.
 *
 * Aviso a quien creó el issue (lib/track-reaction-notify.ts): las reacciones de otra persona llegan a su bandeja
 * en un solo aviso (Other), sacar y volver a poner no duplica, y las propias no avisan.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
// En CI las capturas van al artefacto e2e-results-* (como los demás specs).
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function seedIssue(request: APIRequestContext): Promise<string> {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Reactions ${tag}` } }));
  const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Reactions ${tag}` } }));
  return issue.id;
}

async function sideScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function pick(page: Page, emoji: string) {
  await page.getByTestId('track-issue-react').click();
  const saved = page.waitForResponse((r) => r.url().includes('/reactions') && r.request().method() === 'POST');
  await page.getByTestId('track-issue-react-emoji').and(page.getByRole('menuitem', { name: emoji, exact: true })).click();
  expect((await saved).ok()).toBe(true);
}

for (const width of [1280, 390]) {
  test(`Track: reaccionar al issue, sumar otra, sacarla y que quede al recargar (${width})`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    const id = await seedIssue(request);
    await page.goto(`/en/app/track/issues/${id}`);
    const chips = page.getByTestId('track-issue-reaction');
    await expect(page.getByTestId('track-issue-react')).toBeVisible();
    await expect(chips).toHaveCount(0);

    // El menú se cierra con Esc sin reaccionar y el foco vuelve al botón.
    await page.getByTestId('track-issue-react').click();
    await expect(page.getByTestId('track-issue-react-emoji').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('track-issue-react-emoji')).toHaveCount(0);
    await expect(chips).toHaveCount(0);

    await pick(page, '👍');
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toHaveAttribute('data-emoji', '👍');
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(chips.first().locator('.track-reaction-count')).toHaveText('1');

    await pick(page, '🚀');
    await expect(chips).toHaveCount(2);

    // Un clic en el chip propio lo saca.
    const saved = page.waitForResponse((r) => r.url().includes('/reactions') && r.request().method() === 'POST');
    await page.locator('[data-testid="track-issue-reaction"][data-emoji="👍"]').click();
    expect((await saved).ok()).toBe(true);
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toHaveAttribute('data-emoji', '🚀');

    await page.reload();
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toHaveAttribute('data-emoji', '🚀');
    expect(await sideScroll(page)).toBeLessThanOrEqual(1);
  });
}

test('Track: las reacciones del issue en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request }) => {
  test.slow();
  const id = await seedIssue(request);
  await ok(request.post(`/api/track/issues/${id}/reactions`, { data: { emoji: '🎉' } }));
  await ok(request.post(`/api/track/issues/${id}/reactions`, { data: { emoji: '👀' } }));
  const chips = page.getByTestId('track-issue-reaction');
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro']) {
      await switchLook(page, look);
      for (const scheme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
          await page.goto(`/en/app/track/issues/${id}`);
          await expect(chips).toHaveCount(2);
          await expect(page.getByTestId('track-issue-react')).toBeVisible();
          // Chips y botón en una fila con el resto de la barra, sin desbordar.
          const bar = await page.locator('.track-issue-tools').boundingBox();
          const chip = await chips.first().boundingBox();
          expect(bar && chip && chip.x >= bar.x - 1 && chip.x + chip.width <= bar.x + bar.width + 1).toBe(true);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.locator('.track-issue-tools').screenshot({ path: `${SHOTS}/track-issue-reactions-${look}-${scheme}-${width}.png` });
        }
      }
    }
  } finally {
    await switchLook(page, 'current');
  }
});

async function sql(statement: string, args: string[]) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

test('Track: reaccionan al issue y el creador lo ve en su bandeja, en un solo aviso y sin los propios', async ({ page, request, browser, baseURL }) => {
  test.slow();
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Reacted ${tag}` } }));
  // Lo crea el demo: es quien recibe el aviso.
  const issue = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Reacted ${tag}` } }));
  // La propia no avisa.
  await ok(request.post(`/api/track/issues/${issue.id}/reactions`, { data: { emoji: '👀' } }));

  const leo = `leo-react-${tag}@darwin-e2e.io`;
  const invite = await request.post('/api/teams/invites', { data: { emails: [leo], role: 'member' } });
  expect(invite.ok(), await invite.text()).toBe(true);
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [leo]))[0]?.token);
  const leoCtx = await browser.newContext({ baseURL });
  await leoCtx.addCookies([{ name: 'zs_e2e_as', value: leo, url: baseURL! }]);
  try {
    const accepted = await leoCtx.request.post('/api/teams/accept', { data: { token } });
    expect(accepted.ok(), await accepted.text()).toBe(true);
    // Leo pone 👍, lo saca y lo vuelve a poner, y suma 🎉: un solo aviso con los dos.
    for (const emoji of ['👍', '👍', '👍', '🎉']) await ok(leoCtx.request.post(`/api/track/issues/${issue.id}/reactions`, { data: { emoji } }));
    // Leo no recibe nada por sus reacciones.
    const own = (await (await leoCtx.request.get('/api/notifications?limit=100')).json()) as { rows?: Array<{ type: string; source_id: string }> };
    expect((own.rows ?? []).filter((n) => n.type === 'reaction' && n.source_id === issue.id)).toHaveLength(0);
  } finally {
    await leoCtx.close();
  }

  const rows = await sql("SELECT meta FROM notifications WHERE type = 'reaction' AND source_id = ? AND read_at IS NULL", [issue.id]);
  expect(rows).toHaveLength(1);
  expect(JSON.parse(String(rows[0].meta))).toMatchObject({ emoji: '👍 🎉', others: '0' });

  const row = page.locator('[data-testid="track-inbox-item"][data-reason="reaction"]').filter({ hasText: issue.identifier });
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro']) {
      await switchLook(page, look);
      for (const scheme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const at = `${look} ${scheme} ${width}`;
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
          await page.goto('/en/app/track/inbox?tab=other', { waitUntil: 'networkidle' });
          await expect(row, at).toHaveCount(1, { timeout: 30_000 });
          await expect(row, at).toHaveAttribute('data-tab', 'other');
          await expect(row.getByTestId('track-inbox-reason'), at).toContainText('👍 🎉');
          await expect(row.getByTestId('track-inbox-badge'), at).toBeVisible();
          expect(await sideScroll(page), at).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-reaction-inbox-${look}-${scheme}-${width}.png` });
        }
      }
    }
  } finally {
    await switchLook(page, 'current');
    await page.emulateMedia({ colorScheme: 'light' });
  }

  // El aviso lleva al issue, con las reacciones.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/track/inbox?tab=other', { waitUntil: 'networkidle' });
  await row.getByRole('link').first().click();
  await page.waitForURL(new RegExp(`/en/app/track/(issues|inbox)/${issue.id}`));
  await expect(page.locator('[data-testid="track-issue-reaction"][data-emoji="🎉"]')).toBeVisible();
});
