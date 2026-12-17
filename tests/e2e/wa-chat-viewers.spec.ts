import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { syncGmail } from './helpers/inbox-gmail';

/**
 * "Alguien más está respondiendo" (components/groups/wa/ChatViewers.tsx, lib/chat-viewers.ts), como la detección de
 * colisiones de Front o Missive:
 * - Lines: dos personas del equipo con el mismo chat abierto se ven; cuando una escribe una respuesta, la otra lo ve
 *   como aviso; al borrar lo escrito vuelve a "mirando" y al irse del chat desaparece.
 * - Inbox: la dueña de un hilo compartido y la persona con quien lo compartió se ven igual (la respuesta de la dueña
 *   en su campo, la de la otra en su borrador de equipo).
 * El aviso no corre la página: sin scroll lateral a 390. Capturas en los cinco aspectos, claro y oscuro, a 1280 y 390.
 * Con CHAT_VIEWERS_SHOTS=<carpeta> las guarda. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** Un latido son 8 s; con margen para next dev. */
const BEAT = 25_000;
/**
 * Salir del chat cerrando o cambiando de página: el aviso de salida (sendBeacon) lo borra en el acto, pero si el
 * navegador no lo entrega la marca vence sola (VIEWER_TTL_MS, 25 s desde el último latido) y la otra persona lo ve en
 * su latido siguiente (8 s). Se espera ese peor caso, con margen: lo que se prueba es que se va.
 */
const LEAVE = 45_000;

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function context(browser: Browser, email: string, width = 1280): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: 'UTC', viewport: { width, height: width < 500 ? 844 : 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

async function owner(browser: Browser, name: string) {
  const email = `cv-owner-${uid()}@${uid()}.cv-e2e.test`;
  const ctx = await context(browser, email);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name, locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql('UPDATE users SET name = ? WHERE id = ?', [name, id]);
  const team = String((await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [id]))[0].id);
  return { ctx, email, id, team };
}

async function teammate(browser: Browser, team: string, name: string) {
  const email = `cv-mate-${uid()}@${uid()}.cv-e2e.test`;
  const ctx = await context(browser, email);
  await ctx.request.get('/api/teams/members');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [name, team, id]);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, email, id };
}

async function fakeLineChat(ctx: BrowserContext, ws: string, contact: string): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Viewers ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await ctx.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await ctx.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const info = (await (await ctx.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const jid = `5491${String(Date.now()).slice(-7)}7@c.us`;
  const ev = { type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: jid.replace(/@.*/, ''), senderName: contact, providerMessageId: `cv-${uid()}`, body: `hola ${uid()}` };
  const res = await ctx.request.post(new URL(info.webhookUrl).pathname, { data: { events: [ev] } });
  expect(res.ok(), await res.text()).toBe(true);
  // La línea es nueva: su único chat es este.
  let chatId = '';
  await expect
    .poll(async () => (chatId = String((await sql('SELECT id FROM groups_chats WHERE user_id = ? AND number_id = ? LIMIT 1', [ws, id]))[0]?.id ?? '')), { timeout: 30_000 })
    .not.toBe('');
  return chatId;
}

async function shot(target: Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.CHAT_VIEWERS_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

const sideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

test('Lines: quién más tiene el chat abierto y quién está respondiendo, en los cinco aspectos', async ({ browser }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const a = await owner(browser, 'Olga Viewers');
  const b = await teammate(browser, a.team, 'Bruno Viewers');
  try {
    const chatId = await fakeLineChat(a.ctx, a.id, `Cliente ${uid()}`);
    const url = `/en/app/lines/inbox/${chatId}`;
    const ap = await a.ctx.newPage();
    const bp = await b.ctx.newPage();
    const errors = [...watchErrors(ap), ...watchErrors(bp)];
    await ap.goto(url, { waitUntil: 'networkidle' });
    await bp.goto(url, { waitUntil: 'networkidle' });
    const aNotice = ap.getByTestId('chat-viewers');
    const bNotice = bp.getByTestId('chat-viewers');

    // Las dos se ven mirando (el de cada una nombra a la otra).
    await expect(aNotice).toBeVisible({ timeout: BEAT });
    await expect(aNotice).not.toHaveAttribute('data-typing');
    await expect(aNotice).toContainText('Bruno Viewers');
    await expect(bNotice).toBeVisible({ timeout: BEAT });
    await expect(bNotice).toContainText('Olga Viewers');
    await expect(aNotice).toHaveAttribute('role', 'status');

    // Bruno escribe una respuesta: a Olga le aparece el aviso de que está respondiendo.
    const bBox = bp.getByTestId('composer-input');
    await bBox.click();
    await bBox.pressSequentially('ya lo veo yo');
    await expect(aNotice).toHaveAttribute('data-typing', 'true', { timeout: BEAT });
    await expect(aNotice).toContainText('Bruno Viewers');
    // La que escribe no se ve a sí misma respondiendo.
    await expect(bNotice).not.toHaveAttribute('data-typing');

    // Una nota interna no es una respuesta: vuelve a "mirando".
    await bp.locator('.wa-mode').getByRole('tab').nth(1).click();
    await expect(aNotice).not.toHaveAttribute('data-typing', /true/, { timeout: BEAT });
    await bp.locator('.wa-mode').getByRole('tab').nth(0).click();

    // Bruno borra lo escrito: también vuelve a "mirando".
    await bBox.fill('');
    await bBox.press('Space');
    await bBox.press('Backspace');
    await expect(aNotice).toBeVisible();
    await expect(aNotice).not.toHaveAttribute('data-typing', /true/, { timeout: BEAT });

    // Capturas del aviso en los cinco aspectos: claro a 1280 y oscuro a 390 (Bruno escribiendo).
    await bBox.pressSequentially('ya va');
    for (const look of LOOKS) {
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        expect((await a.ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await a.ctx.addCookies([{ name: 'zs_theme', value: theme, url: test.info().project.use.baseURL as string }]);
        await ap.setViewportSize({ width, height: width < 500 ? 844 : 860 });
        await ap.goto(url, { waitUntil: 'networkidle' });
        await bBox.press('End');
        await bBox.pressSequentially('.');
        await expect(aNotice).toHaveAttribute('data-typing', 'true', { timeout: BEAT });
        expect(await sideScroll(ap), `${look}/${theme}/${width}: scroll lateral`).toBeLessThanOrEqual(0);
        await shot(ap.locator('.gr-thread').first(), `lines-viewers-${look}-${theme}-${width}`);
      }
    }

    // Bruno se va del chat (otra página): a Olga se le va el aviso.
    await bp.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    await expect(aNotice).toHaveCount(0, { timeout: LEAVE });
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await a.ctx.close();
    await b.ctx.close();
  }
});

test('Inbox: la dueña y quien tiene el hilo compartido se ven mirando y respondiendo', async ({ browser }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const a = await owner(browser, 'Olga Inbox');
  const b = await teammate(browser, a.team, 'Bruno Inbox');
  try {
    const ap = await a.ctx.newPage();
    const errors = watchErrors(ap);
    await ap.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
    await ap.getByTestId('inbox-gmail-card').getByRole('link', { name: /Connect (another )?Gmail/ }).click();
    await syncGmail(ap, process.env.E2E_DEV === '1' ? 120_000 : 30_000);
    await expect
      .poll(async () => Number((await sql("SELECT COUNT(*) AS n FROM inbox_threads WHERE owner_id = ? AND channel = 'gmail'", [a.id]))[0].n), { timeout: 30_000 })
      .toBeGreaterThan(0);
    const thread = String((await sql("SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'gmail' ORDER BY last_message_at DESC, id LIMIT 1", [a.id]))[0].id);

    // Sin compartir no hay a quién avisarle: la dueña sola no ve nada.
    await ap.goto(`/en/app/inbox?t=${encodeURIComponent(thread)}`, { waitUntil: 'networkidle' });
    const aNotice = ap.getByTestId('chat-viewers');
    await expect(ap.getByTestId('ib-composer-input')).toBeVisible({ timeout: 30_000 });
    await expect(aNotice).toHaveCount(0);

    const shared = await a.ctx.request.post('/api/inbox/team', { data: { op: 'share', thread, userIds: [b.id], canReply: true } });
    expect(shared.ok(), await shared.text()).toBe(true);
    const bp = await b.ctx.newPage();
    errors.push(...watchErrors(bp));
    await bp.goto(`/en/app/inbox/shared/${thread}`, { waitUntil: 'networkidle' });
    const bNotice = bp.getByTestId('chat-viewers');

    // Las dos se ven (la dueña late cada 30 s mientras el hilo no estaba compartido: se recarga para no esperar).
    await ap.reload({ waitUntil: 'networkidle' });
    await expect(aNotice).toBeVisible({ timeout: BEAT });
    await expect(aNotice).toContainText('Bruno Inbox');
    await expect(bNotice).toBeVisible({ timeout: BEAT });
    await expect(bNotice).toContainText('Olga Inbox');

    // Bruno escribe su respuesta en el hilo compartido: la dueña lo ve respondiendo.
    const bBox = bp.getByTestId('inbox-team-draft-input');
    await bBox.click();
    await bBox.pressSequentially('le contesto yo');
    await expect(aNotice).toHaveAttribute('data-typing', 'true', { timeout: BEAT });

    // La dueña escribe en su campo: Bruno la ve respondiendo.
    const aBox = ap.getByTestId('ib-composer-input');
    await aBox.click();
    await aBox.pressSequentially('mejor yo');
    await expect(bNotice).toHaveAttribute('data-typing', 'true', { timeout: BEAT });
    await expect(bNotice).toContainText('Olga Inbox');

    for (const [look, theme, width] of [
      ['current', 'light', 1280],
      ['lines', 'dark', 390],
      ['classic', 'light', 390],
      ['liquid', 'dark', 1280],
      ['retro', 'light', 1280],
      ['retro', 'dark', 390],
    ] as const) {
      expect((await b.ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await b.ctx.addCookies([{ name: 'zs_theme', value: theme, url: test.info().project.use.baseURL as string }]);
      await bp.setViewportSize({ width, height: width < 500 ? 844 : 860 });
      await bp.goto(`/en/app/inbox/shared/${thread}`, { waitUntil: 'networkidle' });
      await aBox.press('End');
      await aBox.pressSequentially('.');
      await expect(bNotice).toHaveAttribute('data-typing', 'true', { timeout: BEAT });
      expect(await sideScroll(bp), `${look}/${theme}/${width}: scroll lateral`).toBeLessThanOrEqual(0);
      await shot(bNotice, `inbox-viewers-${look}-${theme}-${width}`);
    }

    // Dejar de compartir: la dueña deja de ver a Bruno.
    expect((await a.ctx.request.post('/api/inbox/team', { data: { op: 'unshare', thread, userId: b.id } })).ok()).toBe(true);
    await expect(aNotice).toHaveCount(0, { timeout: BEAT });
    expect(errors.filter((e) => !e.includes('/api/inbox/team')), errors.join('\n')).toEqual([]);
  } finally {
    await a.ctx.close();
    await b.ctx.close();
  }
});
