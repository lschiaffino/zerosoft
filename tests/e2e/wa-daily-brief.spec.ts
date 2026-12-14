import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Resumen del día (lib/daily-brief.ts) arriba de la bandeja de Lines y de
 * Inbox, con el WhatsApp falso: arranca apagada (no aparece ni se pide) y se
 * prende en Ajustes › Avisos › Resumen del día › Avanzado; prendida, cuenta lo que espera, cada fila
 * lleva a lo suyo, se cierra hasta mañana (y sigue cerrada al recargar), y el
 * email de la mañana se prende en Ajustes › Avisos. A 1280 y a 390, sin
 * scroll lateral y con objetivos de 40 px. Nombres y números inventados.
 * Con WA_BRIEF_SHOTS=<carpeta> guarda capturas para la pasada visual.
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
const phone = () => `54900${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(page: Page, name: string) {
  const dir = process.env.WA_BRIEF_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

function message(chatId: string, over: Record<string, unknown> = {}) {
  return {
    type: 'message',
    chatId,
    isGroup: chatId.endsWith('@g.us'),
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName: '',
    providerMessageId: `e2e-${uid()}`,
    body: 'hola',
    timestamp: new Date().toISOString(),
    ...over,
  };
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function tapTargets(page: Page) {
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('[data-testid="daily-brief"] button')) {
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.height < 40) out.push(`${el.textContent?.trim().slice(0, 20)} ${Math.round(box.height)}`);
    }
    return out;
  });
  expect(small).toEqual([]);
}

/** El id de la persona de prueba. Primero un pedido: si este spec corre primero, así ya existe (y la base, migrada). */
async function demo(request: APIRequestContext): Promise<string> {
  expect((await request.get(`/api/groups/brief?day=${new Date().toISOString().slice(0, 10)}`)).ok()).toBe(true);
  const [u] = await sql("SELECT id FROM users WHERE email = 'demo@zerosoft.ai'");
  return String(u.id);
}

/** Prende o apaga la tarjeta "Hoy" de la persona de prueba (arranca apagada). */
async function briefCard(request: APIRequestContext, on: boolean) {
  const res = await request.patch('/api/daily-brief', { data: { card: on } });
  expect(res.ok(), await res.text()).toBe(true);
  expect(((await res.json()) as { card: boolean }).card).toBe(on);
}

async function fakeLinesNumber(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Brief ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const post = async (list: unknown[]) => {
    const res = await request.post(new URL(info.webhookUrl).pathname, { data: { events: list } });
    expect(res.ok(), await res.text()).toBe(true);
  };
  return { id, post };
}

for (const width of [1280, 390]) {
  test(`Lines: el resumen del día arriba de la bandeja (${width})`, async ({ page, request }) => {
    test.setTimeout(300_000);
    const errors = watchErrors(page);
    const me = await demo(request);
    await sql("DELETE FROM daily_brief_dismissals WHERE user_id = ? AND app LIKE 'lines%'", [me]);
    await briefCard(request, true);
    const n = await fakeLinesNumber(request);
    const tag = uid();
    const customer = phone();
    await n.post([message(`${customer}@s.whatsapp.net`, { senderName: `Cliente ${tag}`, body: `consulta ${tag}` })]);
    const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND kind = ?', [n.id, 'dm']);
    expect((await request.patch(`/api/groups/chats/${chat.id}`, { data: { assignedTo: me } })).ok()).toBe(true);

    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    const card = page.getByTestId('daily-brief');
    await expect(card).toBeVisible({ timeout: 90_000 });
    await expect(card.getByRole('heading', { name: 'Today' })).toBeVisible();
    const waiting = card.locator('[data-kind="waiting"]');
    await expect(waiting).toBeVisible();
    await expect(waiting).toContainText('waiting for your reply');
    await noSideScroll(page);
    await tapTargets(page);
    await shot(page, `lines-brief-${width}`);

    // La fila pone el filtro de los que esperan respuesta (asignados a mí): el nuestro está en la lista.
    await waiting.click();
    await expect(page.getByTestId('lines-tab-unanswered')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.gr-row', { hasText: `Cliente ${tag}` })).toBeVisible({ timeout: 30_000 });

    // Cerrar: queda "Oculto hasta mañana" con Deshacer; deshacer la trae de vuelta (cada pedido, esperado).
    const post = () => page.waitForResponse((r) => r.url().includes('/api/groups/brief') && r.request().method() === 'POST');
    await Promise.all([post(), card.getByTestId('daily-brief-dismiss').click()]);
    const undo = page.getByTestId('daily-brief-undo');
    await expect(undo).toBeVisible();
    await shot(page, `lines-brief-undo-${width}`);
    await Promise.all([post(), undo.getByRole('button', { name: 'Undo' }).click()]);
    await expect(page.getByTestId('daily-brief')).toBeVisible();
    // Cerrada otra vez: sigue cerrada al recargar (es por hoy).
    await Promise.all([post(), page.getByTestId('daily-brief-dismiss').click()]);
    await expect(page.getByTestId('daily-brief')).toBeHidden();
    const answered = page.waitForResponse((r) => r.url().includes('/api/groups/brief') && r.request().method() === 'GET');
    await page.reload({ waitUntil: 'networkidle' });
    expect(((await (await answered).json()) as { dismissed: boolean }).dismissed).toBe(true);
    await expect(page.locator('.gr-row').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('daily-brief')).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test(`Inbox: el resumen del día arriba de la bandeja (${width})`, async ({ page, request }) => {
    test.setTimeout(300_000);
    const errors = watchErrors(page);
    const me = await demo(request);
    await sql("DELETE FROM daily_brief_dismissals WHERE user_id = ? AND app = 'inbox'", [me]);
    await briefCard(request, true);
    await request.post('/api/inbox/whatsapp', waLinkIp());
    await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
    const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a WHERE a.owner_id = ? AND a.kind = 'whatsapp'", [me]);
    const tag = uid();
    const customer = phone();
    expect(
      (await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [message(`${customer}@s.whatsapp.net`, { senderName: `Cliente ${tag}`, body: `consulta ${tag}` })] } })).ok(),
    ).toBe(true);

    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const card = page.getByTestId('daily-brief');
    await expect(card).toBeVisible({ timeout: 90_000 });
    // Viene con la página (en el HTML): ya está cuando se ven los chats y no los corre al llegar.
    expect(await (await request.get('/en/app/inbox')).text()).toContain('data-testid="daily-brief"');
    const reply = card.locator('[data-kind="reply"]');
    await expect(reply).toContainText('to reply');
    await noSideScroll(page);
    await tapTargets(page);
    await shot(page, `inbox-brief-${width}`);

    // La fila lleva a Por responder.
    await reply.click();
    await expect(page).toHaveURL(/\/app\/inbox\/v\/reply/);
    await expect(page.locator('.ib-item', { hasText: `consulta ${tag}` })).toBeVisible({ timeout: 30_000 });

    // De vuelta en la bandeja: cerrar la deja cerrada por hoy.
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('daily-brief')).toBeVisible({ timeout: 60_000 });
    await Promise.all([page.waitForResponse((r) => r.url().includes('/api/inbox/brief') && r.request().method() === 'POST'), page.getByTestId('daily-brief-dismiss').click()]);
    await expect(page.getByTestId('daily-brief')).toBeHidden();
    await expect(page.getByTestId('daily-brief-undo')).toBeVisible();
    // La página la trae armada (sin pedido aparte): al recargar, la lista está y la tarjeta no.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.ib-item').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('daily-brief')).toHaveCount(0);
    expect((await sql("SELECT dismissed_day FROM daily_brief_dismissals WHERE user_id = ? AND app = 'inbox'", [me])).length).toBe(1);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

test('Sin prenderla, la tarjeta no aparece en Lines ni en Inbox y no se pide', async ({ page, request }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const me = await demo(request);
  // Como quien nunca tocó el ajuste (también quien ya tenía el email prendido).
  await sql("INSERT INTO daily_brief_prefs (user_id, email, time_zone, updated_at) VALUES (?, 1, '', '2026-12-14') ON CONFLICT(user_id) DO UPDATE SET email = 1", [me]);
  await sql('UPDATE daily_brief_prefs SET card = 0 WHERE user_id = ?', [me]);
  await sql('DELETE FROM daily_brief_dismissals WHERE user_id = ?', [me]);
  // Algo que esperaría en los dos, así prendida se vería.
  const n = await fakeLinesNumber(request);
  await n.post([message(`${phone()}@s.whatsapp.net`, { senderName: `Cliente ${uid()}` })]);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND kind = ?', [n.id, 'dm']);
  expect((await request.patch(`/api/groups/chats/${chat.id}`, { data: { assignedTo: me } })).ok()).toBe(true);
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a WHERE a.owner_id = ? AND a.kind = 'whatsapp'", [me]);
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [message(`${phone()}@s.whatsapp.net`)] } })).ok()).toBe(true);

  const asked: string[] = [];
  page.on('request', (r) => {
    if (/\/api\/(groups|inbox)\/brief/.test(r.url())) asked.push(r.url());
  });
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await expect(page.locator('.gr-row').first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('daily-brief')).toHaveCount(0);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page.locator('.ib-item').first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('daily-brief')).toHaveCount(0);
  expect(await (await request.get('/en/app/inbox')).text()).not.toContain('data-testid="daily-brief"');
  expect(asked).toEqual([]);
  // La ruta tampoco arma nada ni pide IA.
  const day = new Date().toISOString().slice(0, 10);
  expect(await (await request.get(`/api/groups/brief?day=${day}`)).json()).toMatchObject({ off: true, brief: null });
  expect((await request.post('/api/inbox/brief', { data: { action: 'digest', start: new Date().toISOString(), locale: 'en' } })).status()).toBe(403);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Ajustes › Avisos: la tarjeta se prende bajo Avanzado y queda', async ({ page, request }) => {
  test.setTimeout(180_000);
  const me = await demo(request);
  await sql('DELETE FROM daily_brief_prefs WHERE user_id = ?', [me]);
  await page.goto('/en/app/settings/notifications', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.removeItem('zs-advanced:settings.daily-brief'));
  await page.reload({ waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="notifications-daily-brief"]');
  await expect(section).toBeVisible({ timeout: 60_000 });
  // Escondida: hay que abrir Avanzado.
  const box = page.getByTestId('daily-brief-card');
  await expect(box).toBeHidden();
  const advanced = section.getByRole('button', { name: 'Advanced' });
  await expect(advanced).toHaveAttribute('aria-expanded', 'false');
  await advanced.click();
  await expect(box).toBeVisible();
  await expect(box).not.toBeChecked();
  await box.check();
  await section.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => Number((await sql('SELECT card FROM daily_brief_prefs WHERE user_id = ?', [me]))[0]?.card ?? 0)).toBe(1);
  // El email sigue como estaba.
  expect(Number((await sql('SELECT email FROM daily_brief_prefs WHERE user_id = ?', [me]))[0]?.email ?? 0)).toBe(0);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('daily-brief-card')).toBeChecked();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await noSideScroll(page);
    await shot(page, `settings-brief-card-${width}`);
  }
});

test('Ajustes › Avisos: el email del resumen del día se prende y queda', async ({ page, request }) => {
  test.setTimeout(180_000);
  const me = await demo(request);
  await sql('DELETE FROM daily_brief_prefs WHERE user_id = ?', [me]);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await page.goto('/en/app/settings/notifications', { waitUntil: 'networkidle' });
    const box = page.getByTestId('daily-brief-email');
    await expect(box).toBeVisible({ timeout: 60_000 });
    await noSideScroll(page);
    await shot(page, `settings-brief-${width}`);
  }
  const box = page.getByTestId('daily-brief-email');
  await expect(box).not.toBeChecked();
  await box.check();
  const section = page.locator('[data-setting="notifications-daily-brief"]');
  await section.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => Number((await sql('SELECT email FROM daily_brief_prefs WHERE user_id = ?', [me]))[0]?.email ?? 0)).toBe(1);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('daily-brief-email')).toBeChecked();
});

test('Email del resumen: la baja sin sesión (página que confirma y clic único del cliente de correo)', async ({ page, request }) => {
  test.setTimeout(180_000);
  const me = await demo(request);
  // El servidor de los e2e firma con este secreto (playwright.config.ts); el token sale de la misma función.
  const before = process.env.NEXTAUTH_SECRET;
  let token = '';
  try {
    process.env.NEXTAUTH_SECRET = 'e2e-secret';
    const { briefUnsubscribeToken } = await import('../../lib/daily-brief-unsub');
    token = briefUnsubscribeToken(me)!;
  } finally {
    if (before === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = before;
  }
  const emailOn = async () => Number((await sql('SELECT email FROM daily_brief_prefs WHERE user_id = ?', [me]))[0]?.email ?? 0);
  await sql("INSERT INTO daily_brief_prefs (user_id, email, time_zone, updated_at) VALUES (?, 1, '', '2026-11-28') ON CONFLICT(user_id) DO UPDATE SET email = 1", [me]);

  // Abrir el link no apaga nada (los escáneres de links abren todo); el botón confirma.
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await page.goto(`/en/email/unsubscribe?t=${encodeURIComponent(token)}`, { waitUntil: 'networkidle' });
    const card = page.getByTestId('email-unsubscribe');
    await expect(card).toContainText('the daily brief email');
    await noSideScroll(page);
    const button = card.getByRole('button', { name: 'Unsubscribe' });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await shot(page, `unsubscribe-brief-${width}`);
  }
  expect(await emailOn()).toBe(1);
  await page.getByTestId('email-unsubscribe').getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(page.getByRole('status')).toContainText("You won't get the daily brief email anymore");
  expect(await emailOn()).toBe(0);

  // El POST de un clic (RFC 8058), como lo manda el cliente de correo; con la firma cambiada, nada.
  await sql('UPDATE daily_brief_prefs SET email = 1 WHERE user_id = ?', [me]);
  expect((await request.post(`/api/daily-brief/unsubscribe?t=${encodeURIComponent(`${token.slice(0, -2)}xx`)}`, { form: { 'List-Unsubscribe': 'One-Click' } })).status()).toBe(400);
  expect(await emailOn()).toBe(1);
  expect((await request.post(`/api/daily-brief/unsubscribe?t=${encodeURIComponent(token)}`, { form: { 'List-Unsubscribe': 'One-Click' } })).ok()).toBe(true);
  expect(await emailOn()).toBe(0);
});
