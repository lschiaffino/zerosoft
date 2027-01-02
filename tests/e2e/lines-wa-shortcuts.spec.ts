import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Los atajos de WhatsApp Web (Ctrl+Alt+…) en Lines, con el WhatsApp falso (GROUPS_FAKE=1): fijar, silenciar,
 * archivar, no leído, buscar en el chat, chat siguiente y chat nuevo, con el foco en el campo del mensaje como
 * en WhatsApp. El estado se mira en la base; la lista de atajos, por su testid.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
let seq = 0;
const dm = () => `549${Date.now().toString().slice(-7)}${String(++seq % 1000).padStart(3, '0')}@c.us`;

async function chatRow(id: string): Promise<Record<string, unknown>> {
  const db = e2eDb();
  try {
    const r = await db.execute({ sql: 'SELECT pinned_at, muted_until, archived_at, marked_unread FROM groups_chats WHERE id = ?', args: [id] });
    return (r.rows[0] ?? {}) as Record<string, unknown>;
  } finally {
    db.close();
  }
}

async function fakeNumber(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Keys ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  return ((await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string }).webhookUrl;
}

test('Lines: los atajos de WhatsApp Web sobre el chat y la lista', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const hook = await fakeNumber(request);
  const tag = uid();
  const [a, b] = [`KeyA${tag}`, `KeyB${tag}`];
  for (const name of [a, b]) {
    const chatId = dm();
    const res = await request.post(new URL(hook).pathname, {
      data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `k-${uid()}`, body: 'hola' }] },
    });
    expect(res.ok()).toBe(true);
  }

  // Sin chat elegido, la lista de atajos de WhatsApp Web.
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('wa-shortcuts')).toBeVisible();

  await page.locator('.gr-row', { hasText: a }).click();
  await page.waitForURL(/\/app\/lines\/inbox\/[^/?]+/);
  const id = new URL(page.url()).pathname.split('/').pop() as string;
  const field = page.locator('.wa-composer textarea').first();
  await field.focus();

  await page.keyboard.press('Control+Alt+Shift+P');
  await expect.poll(async () => (await chatRow(id)).pinned_at).not.toBeNull();
  // Silenciar abre el cuadro de WhatsApp Web (8 horas por defecto); Enter lo confirma.
  await page.keyboard.press('Control+Alt+Shift+M');
  await expect(page.getByTestId('mute-choice-8h')).toBeFocused({ timeout: 30_000 });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('mute-dialog')).toBeHidden();
  await expect.poll(async () => (await chatRow(id)).muted_until).not.toBeNull();
  await page.keyboard.press('Control+Alt+Shift+U');
  await expect.poll(async () => Number((await chatRow(id)).marked_unread)).toBe(1);
  await page.keyboard.press('Control+Alt+Shift+E');
  await expect.poll(async () => (await chatRow(id)).archived_at).not.toBeNull();
  // Como en WhatsApp, el chat archivado sale de la lista; el atajo de nuevo lo devuelve.
  const rowA = page.locator('.gr-row', { hasText: a });
  await expect(rowA).toHaveCount(0);
  await page.keyboard.press('Control+Alt+Shift+E');
  await expect.poll(async () => (await chatRow(id)).archived_at).toBeNull();
  await expect(rowA).toBeVisible();
  // El campo no recibió letras: los atajos no escriben.
  await expect(field).toHaveValue('');

  await page.keyboard.press('Control+Alt+Shift+F');
  await expect(page.getByTestId('chat-search-close')).toBeVisible();
  await page.getByTestId('chat-search-close').click();

  await page.keyboard.press('Control+Alt+Tab');
  await expect.poll(() => new URL(page.url()).pathname.split('/').pop()).not.toBe(id);

  await page.keyboard.press('Control+Alt+N');
  const panel = page.getByTestId('new-chat-panel');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // Grupo nuevo (Ctrl+Alt+Shift+N): la misma página que "Grupo nuevo" del panel, con el formulario abierto.
  // La página cambia en el momento (app/[locale]/app/lines/list/loading.tsx); el formulario llega con la página,
  // que con el servidor cargado puede tardar más que los 5 s de siempre: se espera lo que espera la persona.
  await page.keyboard.press('Control+Alt+Shift+N');
  await expect(page).toHaveURL(/\/app\/lines\/list\?new=1/);
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 });
});

async function hiddenAt(id: string): Promise<unknown> {
  const db = e2eDb();
  try {
    const r = await db.execute({ sql: 'SELECT hidden_at FROM groups_chats WHERE id = ?', args: [id] });
    return r.rows[0]?.hidden_at ?? null;
  } finally {
    db.close();
  }
}

test('Lines: Ctrl+Alt+Backspace borra el chat con su confirmación; Ctrl+Alt+P y Ctrl+Alt+, abren el perfil y Ajustes', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const hook = await fakeNumber(request);
  const name = `KeyDel${uid()}`;
  const chatId = dm();
  const res = await request.post(new URL(hook).pathname, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `k-${uid()}`, body: 'hola' }] },
  });
  expect(res.ok()).toBe(true);

  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.locator('.gr-row', { hasText: name }).click();
  await page.waitForURL(/\/app\/lines\/inbox\/[^/?]+/);
  const id = new URL(page.url()).pathname.split('/').pop() as string;
  await page.locator('.wa-composer textarea').first().focus();

  // Perfil: Ajustes › Números con el perfil de WhatsApp de la línea del chat abierto; Esc lo cierra.
  await page.keyboard.press('Control+Alt+P');
  await expect(page).toHaveURL(/\/app\/lines\/settings\?tab=numbers&profile=/);
  const profile = page.getByRole('dialog').filter({ has: page.getByTestId('wa-profile') });
  await expect(profile.getByTestId('wa-profile-name-value')).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(profile).toBeHidden();
  await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
  await page.locator('.wa-composer textarea').first().focus();

  // Esc cancela: el chat sigue ahí.
  const confirm = page.getByRole('alertdialog');
  await page.keyboard.press('Control+Alt+Backspace');
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  expect(await hiddenAt(id)).toBeNull();
  await expect(page.locator('.gr-row', { hasText: name })).toBeVisible();
  // Confirmar lo saca de la lista y vuelve a la bandeja, como "Borrar chat" del menú.
  await page.keyboard.press('Control+Alt+Backspace');
  await confirm.getByTestId('confirm-dialog-confirm').click();
  await expect.poll(() => hiddenAt(id)).not.toBeNull();
  await expect(page.locator('.gr-row', { hasText: name })).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/lines\/inbox(\?|$)/);

  // Ajustes, desde la bandeja.
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.keyboard.press('Control+Alt+Comma');
  await expect(page).toHaveURL(/\/app\/lines\/settings(\?|$)/);
});
