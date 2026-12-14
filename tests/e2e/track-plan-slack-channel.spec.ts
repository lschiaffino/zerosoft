import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, settle } from './responsive-audit';

/**
 * Track: el canal de Slack de un project (como Linear), con el Slack falso.
 * Desde la columna derecha del project se crea un canal con el nombre del
 * project; cada update sale ahí (la cola de Slack lo manda). Desvincular lo
 * corta, y se puede vincular un canal que ya existe con el teclado. Sin Slack
 * conectado, un link a conectarlo. A 1280 y a 390 sin scroll lateral, con
 * capturas en los cinco aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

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

/** Updates del project encolados para Slack, con su canal y estado. */
async function updatePosts(planId: string) {
  return sql(
    `SELECT status, json_extract(payload, '$.channel') AS channel FROM track_integration_outbox
     WHERE provider = 'slack' AND kind = 'plan_update' AND json_extract(payload, '$.planId') = ? ORDER BY created_at, rowid`,
    [planId],
  );
}

async function linked(planId: string): Promise<string> {
  return String((await sql('SELECT channel_id FROM track_plan_slack_channels WHERE plan_id = ?', [planId]))[0]?.channel_id ?? '');
}

async function openPlan(page: Page, planId: string) {
  await page.goto(`/en/app/track/projects/${planId}`, { waitUntil: 'networkidle' });
  const section = page.getByTestId('tp-slack');
  await section.scrollIntoViewIfNeeded();
  await expect(section).toBeVisible({ timeout: 60_000 });
  return section;
}

async function shots(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      if (SHOTS) {
        await page.getByTestId('tp-slack').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/track-plan-slack-${name}-${look}-${scheme}.png` });
      }
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('canal de Slack de un project: sin Slack, crear, publicar updates, desvincular y vincular uno existente', async ({ page, request }) => {
  test.setTimeout(300_000);
  const tag = uid();
  await request.delete('/api/track/integrations/slack');
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Plan slack ${tag}` } }));
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Checkout ${tag}`, status: 'in_progress', teamIds: [team.id] } }));
  await page.setViewportSize({ width: 1280, height: 800 });

  // Sin Slack: un link a conectarlo.
  let section = await openPlan(page, plan.id);
  await expect(section.getByTestId('tp-slack-off').getByRole('link')).toHaveAttribute('href', /\/app\/track\/settings\?tab=integrations/);
  await expect(section.getByTestId('tp-slack-create')).toHaveCount(0);

  // El admin conecta el Slack (falso) del workspace y crea el canal del project.
  const install = await request.get('/api/track/slack/install', { maxRedirects: 0 });
  expect(install.status(), await install.text()).toBeGreaterThanOrEqual(300);
  try {
    section = await openPlan(page, plan.id);
    const created = page.waitForResponse((r) => r.url().endsWith(`/api/track/plans/${plan.id}/slack`) && r.request().method() === 'POST');
    await section.getByTestId('tp-slack-create').click();
    expect((await created).status()).toBe(201);
    const channel = section.getByTestId('tp-slack-channel');
    await expect(channel).toBeVisible();
    const channelId = await linked(plan.id);
    expect(channelId).toMatch(/^C[0-9A-F]{10}$/);
    await expect(channel).toHaveAttribute('href', new RegExp(`channel=${channelId}$`));
    await shots(page, 'linked-1280');

    // Un update del project sale al canal.
    await ok(request.post(`/api/track/plans/${plan.id}/updates`, { data: { health: 'at_risk', body: `Payments slipping ${tag}` } }));
    await expect.poll(async () => (await updatePosts(plan.id)).map((r) => `${r.channel}:${r.status}`).join(','), { timeout: 30_000 }).toBe(`${channelId}:sent`);

    // Desvincular: vuelve a ofrecer crear o vincular, y el siguiente update no se encola.
    await section.getByTestId('tp-slack-unlink').click();
    await expect(section.getByTestId('tp-slack-create')).toBeVisible();
    expect(await linked(plan.id)).toBe('');
    await ok(request.post(`/api/track/plans/${plan.id}/updates`, { data: { health: 'on_track', body: `Back on track ${tag}` } }));
    // El evento ya pasó cuando el update vuelve en la lista; sigue habiendo uno solo encolado.
    expect(await updatePosts(plan.id)).toHaveLength(1);
    await shots(page, 'unlinked-1280');

    // Vincular #eng con el teclado: abrir el selector, escribir y Enter.
    await section.getByTestId('tp-slack-pick').click();
    await page.keyboard.type('eng');
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/track/plans/${plan.id}/slack`) && r.request().method() === 'POST');
    await page.keyboard.press('Enter');
    expect((await saved).status()).toBe(201);
    await expect(section.getByTestId('tp-slack-channel')).toHaveAttribute('href', /channel=C_ENG$/);
    await expect.poll(() => linked(plan.id)).toBe('C_ENG');

    // 390, claro y oscuro: sin scroll lateral ni nada fuera de pantalla.
    await page.setViewportSize(PHONE);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      section = await openPlan(page, plan.id);
      await expect(section.getByTestId('tp-slack-channel')).toBeVisible();
      await check(page, `track-plan-slack-390-${scheme}`, { tap: false });
    }
    await shots(page, 'linked-390');
  } finally {
    await request.delete('/api/track/integrations/slack');
  }
});
