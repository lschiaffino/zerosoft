import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';
import { syncGmail } from './helpers/inbox-gmail';

/**
 * Inbox, "Sacados de Inbox" (/app/inbox/v/removed) por cada camino de la pantalla: el menú de la fila (clic
 * derecho) y el menú del chat a 1280, el menú del chat a 390, un correo de Gmail por su menú ⋯, y una persona del
 * equipo en su propia bandeja. Un mensaje que llega después no lo trae de vuelta, y la vista lo sigue mostrando con
 * su último mensaje como en la lista (un aviso de grupo en palabras, nunca el texto guardado ni teléfonos). Nombres
 * y números inventados.
 */

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function linkWhatsapp(request: APIRequestContext, email = 'demo@zerosoft.ai'): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ? ORDER BY a.created_at LIMIT 1", [email]);
  return { id: String(row.id), secret: String(row.webhook_secret) };
}

/** Un mensaje que llega a un chat 1:1 (lo crea la primera vez). Devuelve el id del chat. */
async function incoming(request: APIRequestContext, acc: { id: string; secret: string }, chatId: string, name: string, body = 'hola'): Promise<string> {
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `in-${uid()}`, body, timestamp: new Date().toISOString() }] },
  });
  expect(res.ok()).toBe(true);
  const [row] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [acc.id, chatId]);
  return String(row.id);
}

/** Confirma "Remove from Inbox" en el diálogo y espera la respuesta del servidor. */
async function confirmRemove(page: Page, id: string) {
  const res = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes(`/api/inbox/threads/${id}`));
  await page.getByRole('dialog').getByRole('button', { name: 'Remove from Inbox' }).click();
  expect((await res).ok()).toBe(true);
}

/** La vista de sacados, abierta de cero, muestra estos chats. */
async function removedShows(page: Page, names: string[]) {
  await page.goto('/en/app/inbox/v/removed', { waitUntil: 'networkidle' });
  for (const name of names) await expect(page.getByTestId('inbox-removed-item').filter({ hasText: name })).toBeVisible({ timeout: 30_000 });
}

test('WhatsApp a 1280: por el menú de la fila y por el menú del chat; un mensaje nuevo no lo trae de vuelta', async ({ page, request }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = watchErrors(page);
  const acc = await linkWhatsapp(request);
  const byRow = { name: `Fila ${uid()}`, jid: `${phone()}@s.whatsapp.net` };
  const byChat = { name: `Menu ${uid()}`, jid: `${phone()}@s.whatsapp.net` };
  const rowId = await incoming(request, acc, byRow.jid, byRow.name);
  const chatId = await incoming(request, acc, byChat.jid, byChat.name);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });

  // Clic derecho en la fila: "Remove from Inbox" pide confirmación.
  const row = page.locator('.ib-item', { hasText: byRow.name });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click({ button: 'right' });
  await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Remove from Inbox' }).click();
  await confirmRemove(page, rowId);
  await expect(row).toHaveCount(0);

  // El menú del chat abierto.
  await page.locator('.ib-item', { hasText: byChat.name }).locator('.ib-row-btn').click();
  await page.locator('.ib-wa-thread .gr-thread-actions').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Remove from Inbox' }).click();
  await confirmRemove(page, chatId);

  // Llega un mensaje nuevo a uno de ellos: sigue sacado (no vuelve a la bandeja).
  await incoming(request, acc, byRow.jid, byRow.name, 'otro mensaje');
  expect((await sql('SELECT removed_at FROM inbox_threads WHERE id = ?', [rowId]))[0].removed_at).toBeTruthy();
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page.locator('.ib-item', { hasText: byRow.name })).toHaveCount(0);

  await removedShows(page, [byRow.name, byChat.name]);
  // Con su último mensaje (el que llegó después de sacarlo), como en la lista.
  await expect(page.getByTestId('inbox-removed-item').filter({ hasText: byRow.name }).getByTestId('inbox-removed-preview')).toContainText('otro mensaje');

  // Un grupo cuyo último movimiento es un aviso (como lo guarda Inbox: "[sys]" y el aviso con teléfonos): la vista
  // previa lo dice en palabras, sin el texto guardado ni los teléfonos.
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const groupName = `Grupo ${uid()}`;
  const adder = phone();
  const added = phone();
  const made = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, {
    data: { events: [{ type: 'message', chatId: gid, isGroup: true, chatName: groupName, fromMe: false, senderPhone: adder, senderName: 'Beto Prueba', providerMessageId: `g-${uid()}`, body: 'hola grupo', timestamp: new Date().toISOString() }] },
  });
  expect(made.ok()).toBe(true);
  const [g] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [acc.id, gid]);
  const sysPreview = `[sys]${JSON.stringify({ t: 'add', by: { p: adder }, who: [{ p: added }] })}`;
  await sql("UPDATE inbox_threads SET preview = ?, last_kind = 'system' WHERE id = ?", [sysPreview, String(g.id)]);
  expect((await request.post('/api/inbox/threads', { data: { ids: [String(g.id)], action: 'remove' } })).ok()).toBe(true);
  await removedShows(page, [groupName]);
  const groupPreview = page.getByTestId('inbox-removed-item').filter({ hasText: groupName }).getByTestId('inbox-removed-preview');
  await expect(groupPreview).toBeVisible();
  await expect(groupPreview).not.toContainText('[sys]');
  await expect(groupPreview).not.toContainText('{');
  // También desde Archivados (la entrada lleva a la misma vista, sin recargar).
  await page.goto('/en/app/inbox/v/archived', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-removed-entry').click();
  await expect(page).toHaveURL(/\/app\/inbox\/v\/removed$/);
  for (const name of [byRow.name, byChat.name]) await expect(page.getByTestId('inbox-removed-item').filter({ hasText: name })).toBeVisible();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('WhatsApp a 390: por el menú del chat; la vista lo muestra con la pantalla del teléfono', async ({ page, request }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = watchErrors(page);
  const acc = await linkWhatsapp(request);
  const who = { name: `Movil ${uid()}`, jid: `${phone()}@s.whatsapp.net` };
  // Un mensaje largo: la vista previa se corta con puntos suspensivos, sin scroll de costado.
  const id = await incoming(request, acc, who.jid, who.name, `Te escribo por lo del presupuesto ${'que quedamos en revisar con calma la semana que viene '.repeat(4)}`);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(async () => {
    await page.locator('.ib-item', { hasText: who.name }).locator('.ib-row-btn').click();
    await expect(page.locator('.ib-wa-thread')).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await page.locator('.ib-wa-thread .gr-thread-actions').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Remove from Inbox' }).click();
  await confirmRemove(page, id);
  // A 390 el chat abierto es una capa de "atrás" con su entrada en el historial (components/groups/wa/backLayer.ts):
  // al sacarlo se cierra y la app hace history.go(-1) un instante después. Un page.goto en ese momento se cortaba
  // (net::ERR_ABORTED, CI 2026-12-11 en main y en un PR): se espera a que el chat cierre y el historial quede abajo.
  await expect(page.locator('.ib-wa-thread')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window.history.state as { zsLayer?: number } | null)?.zsLayer ?? 0)).toBe(0);
  await removedShows(page, [who.name]);
  await expect(page.getByTestId('inbox-removed-item').filter({ hasText: who.name }).getByTestId('inbox-removed-preview')).toContainText('Te escribo por lo del presupuesto');
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  expect(errors, errors.join('\n')).toEqual([]);
});

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `removed-${uid()}@${uid()}.mail-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Removed', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage() };
}

test('Gmail: un correo por su menú ⋯ queda en Sacados de Inbox', async ({ browser }) => {
  test.setTimeout(240_000);
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-gmail-card').getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(page.getByText('Gmail is connected.', { exact: false })).toBeVisible({ timeout: 30_000 });
  await syncGmail(page);
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: 'Asado el sábado' }).first().locator('.ib-row-btn').click();
  await page.locator('.ib-convo').getByRole('button', { name: 'More actions' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Remove from Inbox' }).click();
  const res = page.waitForResponse((r) => r.request().method() === 'DELETE' && /\/api\/inbox\/threads\/[^/?]+$/.test(new URL(r.url()).pathname));
  await dialog.getByRole('button', { name: 'Remove from Inbox' }).click();
  expect((await res).ok()).toBe(true);
  // En la lista de sacados el correo se reconoce por su asunto (no solo por la persona).
  await removedShows(page, ['Asado el sábado']);
  await expect(page.getByTestId('inbox-removed-item').filter({ hasText: 'Martín' }).getByTestId('inbox-removed-preview')).toContainText('Asado el sábado');
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('una persona del equipo: lo que saca queda en sus Sacados, no en los del owner', async ({ browser, page }) => {
  test.setTimeout(240_000);
  const baseURL = test.info().project.use.baseURL as string;
  const email = `removed-member-${uid()}@la-e2e.io`;
  const demo = await browser.newContext({ baseURL });
  await demo.addCookies([{ name: 'zs_e2e_as', value: 'session-demo', url: baseURL }]);
  await demo.request.get('/api/teams/members');
  await demo.close();
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await ctx.request.get('/api/teams/members');
  const memberId = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  const team = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [`Mia ${uid()}`, team, memberId]);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, memberId]);
  try {
    const acc = await linkWhatsapp(ctx.request, email);
    const who = { name: `Equipo ${uid()}`, jid: `${phone()}@s.whatsapp.net` };
    const id = await incoming(ctx.request, acc, who.jid, who.name);
    const p = await ctx.newPage();
    const errors = watchErrors(p);
    await p.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const row = p.locator('.ib-item', { hasText: who.name });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.click({ button: 'right' });
    await p.getByTestId('context-menu').getByRole('menuitem', { name: 'Remove from Inbox' }).click();
    await confirmRemove(p, id);
    const stored = (await sql('SELECT owner_id, removed_at FROM inbox_threads WHERE id = ?', [id]))[0];
    expect(stored.owner_id).toBe(memberId);
    expect(stored.removed_at).toBeTruthy();
    await removedShows(p, [who.name]);
    // El owner del workspace no lo ve (Inbox es de cada persona).
    await page.goto('/en/app/inbox/v/removed', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('inbox-removed')).toBeVisible();
    await expect(page.getByTestId('inbox-removed-item').filter({ hasText: who.name })).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
    await sql('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', [team, memberId]);
  }
});
