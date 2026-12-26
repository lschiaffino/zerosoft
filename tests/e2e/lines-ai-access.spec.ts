import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ensureDetailsTab } from './helpers/details-tab';

/**
 * Lines › Ajustes › Acceso › IA sobre los chats. El dueño elige "Solo el dueño y los admins": a una member se le van
 * la pestaña AI del panel, Ayudame a escribir y resumir y traducir del ⋯ del chat; el dueño los sigue viendo. Volver a
 * "Todos" se los devuelve. A 1280 y a 390. Un workspace de equipo propio; nombres y textos inventados. Por rol,
 * testid, data-key y value.
 */

test.describe.configure({ timeout: 300_000 });

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function as(browser: Browser, email: string): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

/** Dueño de un workspace de equipo con una member, una línea falsa y un chat. */
async function setup(browser: Browser) {
  const ownerEmail = `lai-owner-${uid()}@lai-e2e.test`;
  const owner = await as(browser, ownerEmail);
  const onb = await owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'IA acceso', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const ownerId = String((await sql('SELECT id FROM users WHERE email = ?', [ownerEmail]))[0].id);
  const team = String((await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [ownerId]))[0].id);

  const memberEmail = `lai-member-${uid()}@lai-e2e.test`;
  const member = await as(browser, memberEmail);
  await member.request.get('/api/teams/members');
  const memberId = String((await sql('SELECT id FROM users WHERE email = ?', [memberEmail]))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [`Lea ${uid()}`, team, memberId]);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, memberId]);
  await member.request.post('/api/tours', { data: { kind: 'off', off: true } });

  const created = await owner.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Ventas ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await owner.request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await owner.request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await owner.request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const from = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const jid = `${from}@s.whatsapp.net`;
  const res = await owner.request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: from, senderName: `Paula ${uid()}`, providerMessageId: `lai-${uid()}`, body: '¿Me pasan el precio del plan anual?', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);
  return { owner, member, chatId };
}

/** Elige una opción de "IA sobre los chats" en Ajustes › Acceso y espera que se guarde. */
async function chooseAi(page: Page, value: 'everyone' | 'admins' | 'off') {
  await page.goto('/en/app/lines/settings?tab=access', { waitUntil: 'networkidle' });
  const section = page.getByTestId('lines-ai-access');
  await expect(section).toBeVisible();
  const radio = section.getByRole('radio').and(page.locator(`[value="${value}"]`));
  if (await radio.isChecked()) return;
  const saved = page.waitForResponse((r) => r.url().includes('/api/groups/access') && r.request().method() === 'PATCH');
  await radio.check();
  expect((await saved).status()).toBe(200);
  await expect(radio).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

/** Lo de IA que se ve en el chat abierto: Ayudame a escribir, la pestaña AI y resumir/traducir en el ⋯. */
async function aiInChat(page: Page, chatId: string) {
  await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.gr-msg').first()).toBeVisible({ timeout: 45_000 });
  // El panel abierto, en la pestaña Info (siempre está).
  await ensureDetailsTab(page, 'info', () => page.locator('.gr-thread-head .wa-head-avatar').first().click());
  const aiTab = (await page.locator('[role="tab"][data-details-tab="ai"]:visible').count()) > 0;
  const write = (await page.getByTestId('ai-compose-open').count()) > 0;
  // Por debajo de 1440 px el panel flota sobre el chat y tapa el ⋯ del encabezado: se cierra con su botón.
  const close = page.getByTestId('wa-details-close');
  if (await close.isVisible()) await close.click();
  await expect(close).toBeHidden();
  const more = page.locator('.wa-head').getByRole('button', { name: 'More chat actions', exact: true });
  await more.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const summary = (await menu.locator('[role="menuitem"][data-key="summary"]').count()) > 0;
  const translate = (await menu.locator('[role="menuitem"][data-key="translate"]').count()) > 0;
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  return { aiTab, write, summary, translate };
}

for (const width of [1280, 390]) {
  test(`Lines: solo el dueño y los admins usan la IA sobre los chats (${width})`, async ({ browser }) => {
    const { owner, member, chatId } = await setup(browser);
    try {
      const op = await owner.newPage();
      const mp = await member.newPage();
      await op.setViewportSize({ width, height: width < 600 ? 844 : 860 });
      await mp.setViewportSize({ width, height: width < 600 ? 844 : 860 });
      const on = { aiTab: true, write: true, summary: true, translate: true };
      const off = { aiTab: false, write: false, summary: false, translate: false };

      // Por defecto, todos.
      expect(await aiInChat(mp, chatId)).toEqual(on);
      // La member no puede cambiarlo (Acceso es de admins).
      await mp.goto('/en/app/lines/settings?tab=access', { waitUntil: 'networkidle' });
      await expect(mp.getByTestId('lines-ai-access')).toHaveCount(0);

      await chooseAi(op, 'admins');
      expect(await aiInChat(mp, chatId)).toEqual(off);
      // La ruta también se niega (no solo se esconde el botón).
      const draft = await member.request.post(`/api/groups/chats/${chatId}/draft`, { data: { mode: 'draft' } });
      expect(draft.status()).toBe(403);
      expect(await aiInChat(op, chatId)).toEqual(on);

      // De vuelta a todos.
      await chooseAi(op, 'everyone');
      expect(await aiInChat(mp, chatId)).toEqual(on);
    } finally {
      await owner.close();
      await member.close();
    }
  });
}
