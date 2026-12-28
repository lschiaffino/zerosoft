import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Lines: el aviso "espera respuesta" de arriba del hilo se va solo cuando el
 * equipo responde, sin "Marcar como atendido": al mandar desde el composer y
 * cuando llega lo que se mandó desde el teléfono de la línea (con el chat
 * abierto, sin recargar). Y los números del equipo en Ajustes › Contactos
 * internos: se guardan normalizados, lo inválido da error y un grupo donde
 * esa persona ya había respondido deja de esperar. Con el WhatsApp falso, a
 * 1280 y a 390. Números inventados.
 */

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54900${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const groupId = () => `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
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

async function fakeLinesNumber(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Atendido ${uid()}` } });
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

/** El chat espera respuesta desde hace un rato y ya pasó el límite (lo que deja el cron), sin depender de los ajustes. */
async function overdue(numberId: string, jid: string): Promise<string> {
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  await sql('UPDATE groups_chats SET awaiting_since = ?, flagged_at = ? WHERE number_id = ? AND provider_chat_id = ?', [since, new Date().toISOString(), numberId, jid]);
  const [row] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]);
  return String(row.id);
}

for (const width of [1280, 390]) {
  test(`Lines: responder saca el aviso de espera, desde acá o desde el teléfono (${width})`, async ({ page, request }) => {
    test.setTimeout(240_000);
    const errors = watchErrors(page);
    const n = await fakeLinesNumber(request);
    const who = `Atendido ${uid()}`;
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    await n.post([message(jid, { senderPhone: p, senderName: who, body: 'Hola, ¿me ayudan?', timestamp: new Date(Date.now() - 30 * 60_000).toISOString() })]);
    const chatId = await overdue(n.id, jid);

    await page.setViewportSize({ width, height: width < 600 ? 844 : 800 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    await page.locator('.gr-row', { hasText: who }).click({ timeout: 90_000 });
    const banner = page.getByTestId('chat-waiting-banner');
    await expect(banner).toBeVisible({ timeout: 90_000 });
    await expect(banner).toHaveAttribute('data-flagged', 'true');

    // Responder desde el composer (con el teclado): el aviso se va y el chat ya no espera en el servidor.
    const input = page.getByTestId('composer-input');
    await input.fill('Hola, ya te ayudo');
    await input.press('Enter');
    await expect(banner).toBeHidden({ timeout: 30_000 });
    await expect.poll(async () => (await sql('SELECT awaiting_since, flagged_at FROM groups_chats WHERE id = ?', [chatId]))[0], { timeout: 30_000 }).toMatchObject({
      awaiting_since: null,
      flagged_at: null,
    });

    // El cliente vuelve a escribir y pasa el límite: el aviso vuelve con el chat abierto, sin recargar.
    await n.post([message(jid, { senderPhone: p, senderName: who, body: 'Una cosa más', timestamp: new Date(Date.now() - 60_000).toISOString() })]);
    await overdue(n.id, jid);
    await expect(banner).toBeVisible({ timeout: 45_000 });

    // Responden desde el teléfono de la línea (fromMe por el webhook): el aviso se va solo, sin recargar.
    await n.post([message(jid, { fromMe: true, senderPhone: undefined, body: 'Respondido desde el teléfono' })]);
    await expect(banner).toBeHidden({ timeout: 45_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

test('Lines: un número del equipo cargado en Ajustes deja atendido el grupo donde ya respondió', async ({ page, request }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const n = await fakeLinesNumber(request);
  const tag = uid();
  const teammate = phone();
  const customer = phone();
  const gid = groupId();
  await n.post([
    message(gid, { chatName: `Grupo ${tag}`, senderPhone: customer, senderName: `Cliente ${tag}`, body: `pregunta ${tag}`, timestamp: new Date(Date.now() - 20 * 60_000).toISOString() }),
    message(gid, { chatName: `Grupo ${tag}`, senderPhone: teammate, senderName: `Equipo ${tag}`, body: `respuesta ${tag}`, timestamp: new Date(Date.now() - 10 * 60_000).toISOString() }),
  ]);
  // Todavía nadie dijo que es del equipo: el grupo sigue esperando (desde el mensaje del cliente).
  const chatId = await overdue(n.id, gid);
  await sql('UPDATE groups_chats SET awaiting_since = ? WHERE id = ?', [new Date(Date.now() - 20 * 60_000).toISOString(), chatId]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/lines/settings?tab=internal', { waitUntil: 'networkidle' });
  const panel = page.getByTestId('internal-contacts');
  await expect(panel.getByTestId('internal-lines')).toBeVisible({ timeout: 60_000 });

  // Lo que no es un teléfono ni un correo: error, y no se guarda.
  await panel.getByTestId('internal-handle').fill('no es un número');
  await panel.getByTestId('internal-add').click();
  await expect(page.locator('.ui-toast[data-tone="error"]')).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByTestId('internal-row').filter({ hasText: 'no es un número' })).toHaveCount(0);

  // Escrito como lo escribe la gente (espacios, guiones, paréntesis): se guarda como +<dígitos>. Enter confirma.
  const written = `+${teammate.slice(0, 2)} (${teammate.slice(2, 5)}) ${teammate.slice(5, 9)}-${teammate.slice(9)}`;
  await panel.getByTestId('internal-handle').fill(written);
  await panel.getByTestId('internal-name').fill(`Equipo ${tag}`);
  await panel.getByTestId('internal-name').press('Enter');
  const row = panel.getByTestId('internal-row').filter({ hasText: `Equipo ${tag}` });
  await expect(row).toHaveAttribute('data-state', 'internal');
  await expect(row).toContainText(`+${teammate}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Ya había respondido en el grupo: deja de esperar y de estar vencido.
  await expect.poll(async () => (await sql('SELECT awaiting_since, flagged_at FROM groups_chats WHERE id = ?', [chatId]))[0], { timeout: 30_000 }).toMatchObject({
    awaiting_since: null,
    flagged_at: null,
  });
  // Lo que escriba de ahora en más en el grupo tampoco lo hace esperar.
  await n.post([message(gid, { chatName: `Grupo ${tag}`, senderPhone: teammate, senderName: `Equipo ${tag}`, body: `otra ${tag}` })]);
  expect((await sql('SELECT awaiting_since FROM groups_chats WHERE id = ?', [chatId]))[0].awaiting_since).toBeNull();

  // Se saca de la lista con el botón (limpia lo que dejó este test en la base compartida).
  await row.getByRole('button').click();
  await expect(row).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});
