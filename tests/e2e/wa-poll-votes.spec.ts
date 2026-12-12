import fs from 'fs';
import path from 'path';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Lines e Inbox: votar en una encuesta de WhatsApp desde la app, con los votos
 * en vivo. Se vota tocando una opción (se ve enseguida), el eco del webhook lo
 * confirma sin contar dos veces, "View votes" muestra quién votó y se cierra
 * con Esc; una línea o cuenta que no vota desde acá deja las opciones
 * deshabilitadas con el motivo. 1280 y 390, los cinco aspectos en claro y
 * oscuro. Cada test con su propia cuenta (la cookie de identidad de e2e) y el
 * WhatsApp falso; teléfonos inventados (54900…). Con POLL_SHOTS=<carpeta>
 * guarda capturas para mirarlas.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const GROUP = () => `1203639${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
const ANA = '5490000000401';
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Una cuenta propia (nadie más toca su Lines ni su Inbox), sin el tour guiado. */
async function person(browser: Browser, opts: { width?: number; theme?: 'light' | 'dark' } = {}): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const baseURL = test.info().project.use.baseURL as string;
  const width = opts.width ?? 1280;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `poll-${uid()}@${uid()}.poll-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await ctx.addCookies([{ name: 'zs_theme', value: opts.theme, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Poll', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  const off = await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  expect(off.ok(), await off.text()).toBe(true);
  return { ctx, page: await ctx.newPage(), email };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(target: Page | Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.POLL_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

/** Las opciones y "View votes" se pueden tocar con el dedo (40 px o más de alto) y entran en la burbuja. */
async function tapTargets(poll: Locator) {
  const card = await poll.boundingBox();
  for (const el of await poll.locator('.wa-poll-opt, .wa-poll-more').all()) {
    const box = (await el.boundingBox())!;
    expect(box.height, 'alto del control').toBeGreaterThanOrEqual(40);
    expect(box.x + box.width).toBeLessThanOrEqual(card!.x + card!.width + 1);
  }
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

async function linesLine(request: APIRequestContext): Promise<{ id: string; hook: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Polls ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 15_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, hook: new URL(info.webhookUrl).pathname };
}

async function events(request: APIRequestContext, hook: string, list: unknown[]) {
  const res = await request.post(hook, { data: { events: list } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Un grupo con una encuesta mandada desde la línea y el voto de Ana. */
async function linesPoll(request: APIRequestContext) {
  const line = await linesLine(request);
  const gid = GROUP();
  const name = `Poll group ${uid()}`;
  await events(request, line.hook, [{ type: 'message', chatId: gid, isGroup: true, chatName: name, fromMe: false, senderPhone: ANA, senderName: 'Ana Test', providerMessageId: `in-${uid()}`, body: 'hi' }]);
  const chats = (await (await request.get(`/api/groups/chats?q=${encodeURIComponent(name)}`)).json()) as { rows: Array<{ id: string }> };
  const chatId = chats.rows[0].id;
  const sent = await request.post(`/api/groups/chats/${chatId}/messages`, { data: { poll: { question: 'Which day?', options: ['Monday', 'Tuesday', 'Wednesday'], multi: false } } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const { id: messageId } = (await sent.json()) as { id: string };
  // La ruta del voto, compilada antes (con next dev la primera vez tarda): un id que no existe da 404.
  expect((await request.post('/api/groups/messages/warm-up', { data: { action: 'vote', options: [] }, timeout: 120_000 })).status()).toBe(404);
  const [row] = await sql('SELECT provider_message_id FROM groups_messages WHERE id = ?', [messageId]);
  const pid = String(row.provider_message_id);
  await events(request, line.hook, [{ type: 'poll_vote', chatId: gid, pollProviderMessageId: pid, voterPhone: ANA, voterName: 'Ana Test', options: ['Tuesday'] }]);
  return { ...line, gid, chatId, messageId, pid };
}

async function openLinesChat(page: Page, chatId: string) {
  await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
  const poll = page.getByRole('group', { name: 'Poll: Which day?' });
  await expect(poll).toBeVisible({ timeout: 60_000 });
  return poll;
}

test('Lines: votar desde el chat, ver los votos y la confirmación del eco, a 1280 y a 390', async ({ browser }) => {
  test.setTimeout(240_000);
  // Local con next dev cada ruta se compila al primer pedido: más margen (en CI corre el build).
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser);
  const errors = watchErrors(page);
  const p = await linesPoll(ctx.request);
  const poll = await openLinesChat(page, p.chatId);
  await expect(poll.getByText('1 person voted')).toBeVisible();
  const monday = poll.getByRole('radio', { name: /^Monday/ });
  const tuesday = poll.getByRole('radio', { name: /^Tuesday/ });
  await expect(tuesday).toHaveAccessibleName('Tuesday, 1 vote');
  await expect(monday).toHaveAttribute('aria-checked', 'false');
  await tapTargets(poll);

  // Votar: se ve enseguida y el pedido sale.
  const voted = page.waitForResponse((r) => r.url().endsWith(`/api/groups/messages/${p.messageId}`) && r.request().method() === 'POST');
  await monday.click();
  await expect(monday).toHaveAttribute('aria-checked', 'true');
  expect((await voted).ok()).toBe(true);
  await expect(poll.getByText('2 people voted')).toBeVisible();
  await expect(monday).toHaveAccessibleName('Monday, 1 vote');
  const sentVote = await sql("SELECT options, pending FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'", [p.messageId]);
  expect(sentVote).toEqual([{ options: '["Monday"]', pending: 1 }]);

  // Quién votó: la línea ("You", esperando a WhatsApp) y Ana. Esc lo cierra y vuelve al botón.
  const more = poll.getByRole('button', { name: 'View votes' });
  await more.click();
  const votes = poll.getByRole('region', { name: 'Votes' });
  await expect(votes.getByText('Ana Test')).toBeVisible();
  await expect(votes.getByText('You')).toBeVisible();
  await expect(votes.getByText('Waiting for WhatsApp')).toBeVisible();
  await shot(poll, 'lines-vote-pending-1280');
  await votes.getByText('Ana Test').click();
  await page.keyboard.press('Escape');
  await expect(votes).toBeHidden();
  await expect(poll.getByRole('button', { name: 'View votes' })).toBeFocused();

  // El eco del webhook (el voto propio) confirma sin contar dos veces; la pantalla se entera sola.
  await events(ctx.request, p.hook, [{ type: 'poll_vote', chatId: p.gid, pollProviderMessageId: p.pid, voterPhone: '', voterName: '', fromMe: true, options: ['Monday'] }]);
  await expect.poll(async () => (await sql("SELECT pending FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'", [p.messageId]))[0]?.pending).toBe(0);
  await poll.getByRole('button', { name: 'View votes' }).click();
  await expect(poll.getByText('Waiting for WhatsApp')).toBeHidden({ timeout: 20_000 });
  await expect(poll.getByText('2 people voted')).toBeVisible();
  // Otro voto que llega por webhook se ve en vivo.
  await events(ctx.request, p.hook, [{ type: 'poll_vote', chatId: p.gid, pollProviderMessageId: p.pid, voterPhone: '5490000000402', voterName: 'Bo Test', options: ['Monday'] }]);
  await expect(poll.getByText('3 people voted')).toBeVisible({ timeout: 20_000 });
  await expect(monday).toHaveAccessibleName('Monday, 2 votes');
  await shot(poll, 'lines-vote-confirmed-1280');

  // Cambiar el voto (una sola respuesta: tocar otra la cambia) y sacarlo (tocar la misma).
  await tuesday.click();
  await expect(tuesday).toHaveAttribute('aria-checked', 'true');
  await expect(monday).toHaveAttribute('aria-checked', 'false');
  await expect(tuesday).toHaveAccessibleName('Tuesday, 2 votes');
  await expect.poll(async () => (await sql("SELECT options FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'", [p.messageId]))[0]?.options).toBe('["Tuesday"]');
  await tuesday.click();
  await expect(tuesday).toHaveAttribute('aria-checked', 'false');
  await expect(poll.getByText('2 people voted')).toBeVisible();

  // 390: entra sin scroll lateral y se sigue votando con el dedo.
  await page.setViewportSize({ width: 390, height: 844 });
  const small = await openLinesChat(page, p.chatId);
  await small.scrollIntoViewIfNeeded();
  await noSideScroll(page);
  await tapTargets(small);
  await small.getByRole('radio', { name: /^Wednesday/ }).click();
  await expect(small.getByRole('radio', { name: /^Wednesday/ })).toHaveAttribute('aria-checked', 'true');
  await expect(small.getByText('3 people voted')).toBeVisible();
  await small.getByRole('button', { name: 'View votes' }).click();
  await noSideScroll(page);
  await shot(small, 'lines-vote-390');
  // Esc cierra la lista de votos y nada más: el chat sigue abierto (a 390, el Esc del chat vuelve a la lista).
  await small.getByRole('region', { name: 'Votes' }).click();
  await page.keyboard.press('Escape');
  await expect(small.getByRole('region', { name: 'Votes' })).toBeHidden();
  await expect(small).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/inbox/${p.chatId}`));

  // Si el voto no sale (un motor sin sendPollVote), vuelve atrás y lo dice.
  await sql('UPDATE groups_messages SET provider_message_id = ? WHERE id = ?', [`novote-${p.pid}`, p.messageId]);
  const wednesday = small.getByRole('radio', { name: /^Wednesday/ });
  await small.getByRole('radio', { name: /^Monday/ }).click();
  await expect(page.locator('.ui-toast[data-tone="error"]')).toHaveText(/can’t vote from here/);
  await expect(wednesday).toHaveAttribute('aria-checked', 'true');
  await expect(small.getByRole('radio', { name: /^Monday/ })).toHaveAttribute('aria-checked', 'false');
  // Y las encuestas del chat vuelven a la nota de votar desde el teléfono, sin otro intento que falle.
  await expect(small.getByTestId('wa-poll-why')).toBeVisible();
  await expect(small.getByRole('radio', { name: /^Monday/ })).toHaveAttribute('aria-disabled', 'true');
  expect(errors.filter((e) => !e.startsWith('502 ')), errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('Lines: una línea de ejemplo no vota desde acá: opciones deshabilitadas con el motivo, a 1280 y a 390', async ({ browser }) => {
  test.setTimeout(180_000);
  // Local con next dev cada ruta se compila al primer pedido: más margen (en CI corre el build).
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page, email } = await person(browser);
  const errors = watchErrors(page);
  const res = await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } });
  expect(res.ok(), await res.text()).toBe(true);
  const [row] = await sql("SELECT m.id, m.chat_id, m.poll FROM groups_messages m JOIN users u ON u.id = m.user_id WHERE u.email = ? AND m.poll != '' LIMIT 1", [email]);
  const question = String((JSON.parse(String(row.poll)) as { question: string }).question);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.goto(`/en/app/lines/inbox/${String(row.chat_id)}`, { waitUntil: 'networkidle' });
    const poll = page.getByRole('group', { name: `Poll: ${question}` });
    await expect(poll).toBeVisible({ timeout: 60_000 });
    await poll.scrollIntoViewIfNeeded();
    // El motivo, debajo de las opciones y como descripción de la lista.
    await expect(poll.getByTestId('wa-poll-why')).toHaveText('Vote from the phone: this line can’t vote from here.');
    const first = poll.locator('.wa-poll-opt').first();
    await expect(first).toHaveAttribute('aria-disabled', 'true');
    const before = await first.getAttribute('aria-checked');
    // Deshabilitada con aria-disabled (sigue en el orden del teclado para leerla): tocarla no hace nada.
    await first.click({ force: true });
    await expect(first).toHaveAttribute('aria-checked', before!);
    // Los votos de ejemplo se ven igual.
    await expect(poll.getByText(/people voted/)).toBeVisible();
    await noSideScroll(page);
    await shot(poll, `lines-sample-disabled-${width}`);
  }
  expect((await sql("SELECT COUNT(*) AS n FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'", [String(row.id)]))[0].n).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

async function inboxPoll(ctx: BrowserContext, email: string, opts: { dm?: boolean; multi?: boolean; pidPrefix?: string } = {}) {
  await ctx.request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 15_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const hook = `/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`;
  const name = `Poll chat ${uid()}`;
  // Un 1:1 con una persona propia (su nombre es el del chat) o un grupo.
  const phone = `54900000${Math.floor(10000 + Math.random() * 89999)}`;
  const gid = opts.dm ? `${phone}@s.whatsapp.net` : GROUP();
  const voter = opts.dm ? phone : ANA;
  const sender = opts.dm ? name : 'Ana Test';
  const pid = `${opts.pidPrefix ?? 'in-poll'}-${uid()}`;
  await events(ctx.request, hook, [
    { type: 'message', chatId: gid, isGroup: !opts.dm, ...(opts.dm ? {} : { chatName: name }), fromMe: false, senderPhone: voter, senderName: sender, providerMessageId: pid, body: '', poll: { question: 'Which time?', options: ['10:00', '11:00', '12:00'], multi: opts.multi ?? true }, timestamp: new Date().toISOString() },
    { type: 'poll_vote', chatId: gid, pollProviderMessageId: pid, voterPhone: voter, voterName: sender, options: ['11:00'] },
  ]);
  const hit = (await (await ctx.request.get(`/api/inbox/threads?q=${encodeURIComponent(name)}`)).json()) as { threads: Array<{ id: string; title: string }> };
  const thread = hit.threads.find((t) => t.title === name)!;
  // La ruta del voto, compilada antes (con next dev la primera vez tarda): un id que no existe da 404.
  expect((await ctx.request.patch('/api/inbox/messages/warm-up', { data: { action: 'vote', options: [] }, timeout: 120_000 })).status()).toBe(404);
  return { accountId: String(acc.id), hook, gid, pid, threadId: thread.id };
}

async function openInboxChat(page: Page, threadId: string) {
  await page.goto(`/en/app/inbox?t=${encodeURIComponent(threadId)}`, { waitUntil: 'networkidle' });
  const poll = page.getByRole('group', { name: 'Poll: Which time?' });
  await expect(poll).toBeVisible({ timeout: 60_000 });
  return poll;
}

test('Inbox: votar con varias respuestas, el eco y quién votó, a 1280 y a 390', async ({ browser }) => {
  test.setTimeout(240_000);
  // Local con next dev cada ruta se compila al primer pedido: más margen (en CI corre el build).
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page, email } = await person(browser);
  const errors = watchErrors(page);
  const p = await inboxPoll(ctx, email);
  const poll = await openInboxChat(page, p.threadId);
  await expect(poll.getByText('Select one or more')).toBeVisible();
  await expect(poll.getByText('1 person voted')).toBeVisible();
  await tapTargets(poll);
  // Con varias respuestas cada casilla tiene su lugar en el Tab (sin roving tabindex).
  for (const l of ['10:00', '11:00', '12:00']) expect(await poll.getByRole('checkbox', { name: new RegExp(`^${l}`) }).getAttribute('tabindex')).toBeNull();
  const ten = poll.getByRole('checkbox', { name: /^10:00/ });
  const eleven = poll.getByRole('checkbox', { name: /^11:00/ });
  await ten.click();
  await expect(ten).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await sql("SELECT v.options FROM inbox_poll_votes v JOIN inbox_messages m ON m.id = v.message_id WHERE m.external_id = ? AND v.voter = 'me'", [p.pid]))[0]?.options).toBe('["10:00"]');
  await eleven.click();
  await expect(eleven).toHaveAttribute('aria-checked', 'true');
  await expect(ten).toHaveAttribute('aria-checked', 'true');
  await expect(eleven).toHaveAccessibleName('11:00, 2 votes');
  await expect(poll.getByText('2 people voted')).toBeVisible();
  await expect.poll(async () => (await sql("SELECT v.options FROM inbox_poll_votes v JOIN inbox_messages m ON m.id = v.message_id WHERE m.external_id = ? AND v.voter = 'me'", [p.pid]))[0]?.options).toBe('["10:00","11:00"]');
  const sent = await sql("SELECT COUNT(*) AS n FROM inbox_poll_votes v JOIN inbox_messages m ON m.id = v.message_id WHERE m.external_id = ?", [p.pid]);
  expect(sent[0].n).toBe(2);

  // El eco confirma; nada se cuenta dos veces.
  await events(ctx.request, p.hook, [{ type: 'poll_vote', chatId: p.gid, pollProviderMessageId: p.pid, voterPhone: '', voterName: '', fromMe: true, options: ['10:00', '11:00'] }]);
  await poll.getByRole('button', { name: 'View votes' }).click();
  const votes = poll.getByRole('region', { name: 'Votes' });
  // El voto propio sale una vez por opción elegida; ya confirmado, ninguna dice "esperando".
  await expect(votes.getByText('Waiting for WhatsApp')).toHaveCount(0, { timeout: 20_000 });
  await expect(votes.getByText('Ana Test')).toBeVisible();
  await expect(votes.getByText('You').first()).toBeVisible();
  await expect(poll.getByText('2 people voted')).toBeVisible();
  await shot(poll, 'inbox-vote-1280');
  await page.keyboard.press('Escape');
  await expect(votes).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  const small = await openInboxChat(page, p.threadId);
  await small.scrollIntoViewIfNeeded();
  await noSideScroll(page);
  await tapTargets(small);
  await small.getByRole('checkbox', { name: /^10:00/ }).click();
  await expect(small.getByRole('checkbox', { name: /^10:00/ })).toHaveAttribute('aria-checked', 'false');
  await expect(small.getByRole('checkbox', { name: /^11:00/ })).toHaveAccessibleName('11:00, 2 votes');
  await shot(small, 'inbox-vote-390');
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('Inbox: una cuenta que no vota desde acá deja las opciones deshabilitadas con el motivo', async ({ browser }) => {
  test.setTimeout(180_000);
  // Local con next dev cada ruta se compila al primer pedido: más margen (en CI corre el build).
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page, email } = await person(browser);
  const errors = watchErrors(page);
  // Un chat 1:1: los ajustes de un grupo le preguntan al servidor qué deja hacer, y en las pruebas no hay Evolution.
  const p = await inboxPoll(ctx, email, { dm: true });
  // Como el Evolution administrado (sin endpoint para votar). Desconectada: en las pruebas no hay servidor de Evolution,
  // y con la cuenta conectada abrir el chat le pediría datos (privacidad, fotos) y daría "no conectada".
  await sql("UPDATE inbox_accounts SET provider = 'managed', status = 'disconnected' WHERE id = ?", [p.accountId]);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    const poll = await openInboxChat(page, p.threadId);
    await poll.scrollIntoViewIfNeeded();
    await expect(poll.getByTestId('wa-poll-why')).toHaveText('Vote from the phone: this WhatsApp can’t vote from here.');
    const opt = poll.getByRole('checkbox', { name: /^10:00/ });
    await expect(opt).toHaveAttribute('aria-disabled', 'true');
    await opt.click({ force: true });
    await expect(opt).toHaveAttribute('aria-checked', 'false');
    await noSideScroll(page);
    await shot(poll, `inbox-disabled-${width}`);
  }
  expect((await sql("SELECT COUNT(*) AS n FROM inbox_poll_votes v JOIN inbox_messages m ON m.id = v.message_id WHERE m.external_id = ? AND v.voter = 'me'", [p.pid]))[0].n).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('Inbox: si el servidor de WhatsApp no sabe votar, el voto vuelve atrás y queda la nota', async ({ browser }) => {
  test.setTimeout(180_000);
  // Local con next dev cada ruta se compila al primer pedido: más margen (en CI corre el build).
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page, email } = await person(browser);
  const errors = watchErrors(page);
  // Una encuesta "novote-…": el WhatsApp falso responde como un Evolution sin el parche 0017.
  const p = await inboxPoll(ctx, email, { pidPrefix: 'novote' });
  const poll = await openInboxChat(page, p.threadId);
  await poll.scrollIntoViewIfNeeded();
  await expect(poll.getByTestId('wa-poll-why')).toHaveCount(0);
  const ten = poll.getByRole('checkbox', { name: /^10:00/ });
  const voted = page.waitForResponse((r) => /\/api\/inbox\/messages\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH');
  await ten.click();
  expect((await voted).status()).toBe(400);
  await expect(ten).toHaveAttribute('aria-checked', 'false');
  await expect(poll.getByTestId('wa-poll-why')).toBeVisible();
  await expect(ten).toHaveAttribute('aria-disabled', 'true');
  await noSideScroll(page);
  await shot(poll, 'inbox-vote-unsupported-1280');
  expect((await sql("SELECT COUNT(*) AS n FROM inbox_poll_votes v JOIN inbox_messages m ON m.id = v.message_id WHERE m.external_id = ? AND v.voter = 'me'", [p.pid]))[0].n).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

// ---------------------------------------------------------------------------
// Teclado
// ---------------------------------------------------------------------------

/**
 * Una sola respuesta: un grupo de radios con un solo lugar en el Tab (roving tabindex). Sin voto propio el lugar es de
 * la primera; las flechas (y Inicio/Fin) mueven el foco sin votar; Tab sale del grupo y Mayús+Tab vuelve a la elegida;
 * Espacio vota.
 */
async function radioKeys(page: Page, poll: Locator, labels: string[], mine: () => Promise<string>) {
  const votes: string[] = [];
  const onRequest = (r: { method(): string; url(): string; postData(): string | null }) => {
    if ((r.method() === 'POST' || r.method() === 'PATCH') && /\/messages\/[^/]+$/.test(r.url()) && (r.postData() ?? '').includes('"vote"')) votes.push(r.url());
  };
  page.on('request', onRequest);
  const radio = (label: string) => poll.getByRole('radio', { name: new RegExp(`^${label}`) });
  const stops = async () => Promise.all(labels.map(async (l) => (await radio(l).getAttribute('tabindex')) ?? ''));
  const focusedOn = (label: string) => expect(radio(label)).toBeFocused();
  try {
    await expect.poll(stops).toEqual(['0', '-1', '-1']);
    await radio(labels[0]).focus();
    await page.keyboard.press('ArrowDown');
    await focusedOn(labels[1]);
    await expect.poll(stops).toEqual(['-1', '0', '-1']);
    await page.keyboard.press('End');
    await focusedOn(labels[2]);
    await page.keyboard.press('ArrowDown');
    await focusedOn(labels[0]);
    await page.keyboard.press('ArrowUp');
    await focusedOn(labels[2]);
    await page.keyboard.press('Home');
    await focusedOn(labels[0]);
    // Recorrer no votó nada.
    for (const l of labels) await expect(radio(l)).toHaveAttribute('aria-checked', 'false');
    expect(votes).toEqual([]);
    // Espacio vota la que tiene el foco; el lugar en el Tab pasa a la elegida.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(radio(labels[1])).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => votes.length).toBe(1);
    // Espacio otra vez sobre la elegida no saca el voto (como un radio); Suprimir sí.
    await page.keyboard.press('Space');
    await expect(radio(labels[1])).toHaveAttribute('aria-checked', 'true');
    expect(votes).toHaveLength(1);
    // Tab sale del grupo (ninguna otra opción lo toma) y Mayús+Tab vuelve a la elegida.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    for (const l of labels) await expect(radio(l)).not.toBeFocused();
    await expect.poll(stops).toEqual(['-1', '0', '-1']);
    await page.keyboard.press('Shift+Tab');
    await focusedOn(labels[1]);
    expect(votes).toHaveLength(1);
    await expect.poll(mine).toBe(JSON.stringify([labels[1]]));
    // Suprimir sobre la elegida saca el voto (también en lo guardado).
    await page.keyboard.press('Delete');
    await expect(radio(labels[1])).toHaveAttribute('aria-checked', 'false');
    await expect.poll(mine).not.toContain(labels[1]);
    // Vuelve a votar para lo que sigue.
    await page.keyboard.press('Space');
    await expect(radio(labels[1])).toHaveAttribute('aria-checked', 'true');
    await expect.poll(mine).toBe(JSON.stringify([labels[1]]));
  } finally {
    page.off('request', onRequest);
  }
}

for (const width of [1280, 390]) {
  test(`teclado: una sola respuesta es un grupo de radios, en Lines y en Inbox (${width})`, async ({ browser }) => {
    test.setTimeout(240_000);
    // Local con next dev cada ruta se compila al primer pedido: más margen (en CI corre el build).
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page, email } = await person(browser, { width });
    const errors = watchErrors(page);
    const lines = await linesPoll(ctx.request);
    const lp = await openLinesChat(page, lines.chatId);
    await lp.scrollIntoViewIfNeeded();
    await radioKeys(page, lp, ['Monday', 'Tuesday', 'Wednesday'], async () => String((await sql("SELECT options FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'", [lines.messageId]))[0]?.options ?? ''));
    await noSideScroll(page);
    await shot(lp, `keys-lines-${width}`);

    const inbox = await inboxPoll(ctx, email, { multi: false });
    const ip = await openInboxChat(page, inbox.threadId);
    await ip.scrollIntoViewIfNeeded();
    await expect(ip.getByText('Select one')).toBeVisible();
    await radioKeys(page, ip, ['10:00', '11:00', '12:00'], async () =>
      String((await sql("SELECT v.options FROM inbox_poll_votes v JOIN inbox_messages m ON m.id = v.message_id WHERE m.external_id = ? AND v.voter = 'me'", [inbox.pid]))[0]?.options ?? ''),
    );
    await noSideScroll(page);
    await shot(ip, `keys-inbox-${width}`);
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

// ---------------------------------------------------------------------------
// Aspectos
// ---------------------------------------------------------------------------

test('la encuesta en los cinco aspectos: claro a 1280 y oscuro a 390, en Lines y en Inbox', async ({ browser }) => {
  test.setTimeout(420_000);
  // Local con next dev cada ruta se compila al primer pedido: más margen (en CI corre el build).
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser);
  const lines = await linesPoll(owner.ctx.request);
  const inbox = await inboxPoll(owner.ctx, owner.email);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
        await ctx.addCookies([
          { name: 'zs_e2e_as', value: owner.email, url: baseURL },
          { name: 'zs_theme', value: theme, url: baseURL },
        ]);
        const page = await ctx.newPage();
        const errors = watchErrors(page);
        const lp = await openLinesChat(page, lines.chatId);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await lp.scrollIntoViewIfNeeded();
        await noSideScroll(page);
        await tapTargets(lp);
        await shot(lp, `looks-lines-${look}-${theme}-${width}`);
        const ip = await openInboxChat(page, inbox.threadId);
        await ip.scrollIntoViewIfNeeded();
        await noSideScroll(page);
        await tapTargets(ip);
        await shot(ip, `looks-inbox-${look}-${theme}-${width}`);
        expect(errors, errors.join('\n')).toEqual([]);
        await ctx.close();
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
