import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Los atajos de WhatsApp Web (Ctrl+Alt+…) en Inbox, con el WhatsApp falso (GROUPS_FAKE=1): fijar, silenciar,
 * no leído, archivar, chat siguiente y chat nuevo, con el foco en el campo del mensaje como en WhatsApp. La lista
 * de atajos está en la ayuda (?). El estado se mira en la base.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function linkWhatsapp(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return { id: String(row.id), secret: String(row.webhook_secret) };
}

const threadOf = async (accountId: string, name: string) =>
  (await sql('SELECT id, pinned_at, muted_until, unread, archived_at FROM inbox_threads WHERE account_id = ? AND title = ?', [accountId, name]))[0] ?? {};

test('Inbox: los atajos de WhatsApp Web sobre el chat abierto y la lista', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const acc = await linkWhatsapp(request);
  const tag = uid();
  const [a, b] = [`KeyA${tag}`, `KeyB${tag}`];
  for (const [i, name] of [a, b].entries()) {
    const p = phone();
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, {
      data: {
        events: [
          { type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `k-${uid()}`, body: 'hola', timestamp: new Date(Date.now() + i * 1000).toISOString() },
        ],
      },
    });
    expect(res.ok()).toBe(true);
  }

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  // La ayuda (?) lista los de WhatsApp Web.
  await page.keyboard.press('?');
  await expect(page.getByTestId('wa-shortcuts')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wa-shortcuts')).toBeHidden();

  await page.locator('.ib-item', { hasText: a }).locator('.ib-row-btn').click();
  await expect(page).toHaveURL(/[?&]t=/);
  const opened = new URL(page.url()).searchParams.get('t');
  const field = page.locator('.ib-wa-thread .wa-composer textarea').first();
  await field.focus();

  await page.keyboard.press('Control+Alt+Shift+P');
  await expect.poll(async () => (await threadOf(acc.id, a)).pinned_at).not.toBeNull();
  await page.keyboard.press('Control+Alt+Shift+M');
  await expect.poll(async () => (await threadOf(acc.id, a)).muted_until).not.toBeNull();
  // Como en la lista de WhatsApp: el chat silenciado lleva el ícono; el atajo de nuevo lo quita.
  const rowA = page.locator('.ib-item', { hasText: a });
  await expect(rowA.getByRole('img', { name: 'Muted' })).toBeVisible();
  await page.keyboard.press('Control+Alt+Shift+M');
  await expect.poll(async () => (await threadOf(acc.id, a)).muted_until).toBeNull();
  await expect(rowA.getByRole('img', { name: 'Muted' })).toHaveCount(0);
  await page.keyboard.press('Control+Alt+Shift+U');
  await expect.poll(async () => Number((await threadOf(acc.id, a)).unread)).toBeGreaterThan(0);
  await expect(field).toHaveValue('');

  await page.keyboard.press('Control+Alt+Tab');
  await expect.poll(() => new URL(page.url()).searchParams.get('t')).not.toBe(opened);

  // Archivar va sobre el chat que quedó abierto (el siguiente de la lista, sea cual sea).
  const next = new URL(page.url()).searchParams.get('t') as string;
  await page.keyboard.press('Control+Alt+Shift+E');
  await expect.poll(async () => (await sql('SELECT archived_at FROM inbox_threads WHERE id = ?', [next]))[0]?.archived_at ?? null).not.toBeNull();

  await page.keyboard.press('Control+Alt+N');
  await expect(page.getByTestId('new-chat-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('new-chat-panel')).toBeHidden();
  // Grupo nuevo (Ctrl+Alt+Shift+N): el mismo panel, ya en la elección de participantes (lista de selección múltiple).
  await page.keyboard.press('Control+Alt+Shift+N');
  await expect(page.getByTestId('new-chat-panel')).toBeVisible();
  await expect(page.getByTestId('new-chat-panel').getByRole('listbox')).toHaveAttribute('aria-multiselectable', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('new-chat-panel')).toBeHidden();
  // Ctrl+Alt+N después vuelve a abrir el chat nuevo, no el grupo.
  await page.keyboard.press('Control+Alt+N');
  await expect(page.getByTestId('new-chat-panel').getByRole('listbox')).not.toHaveAttribute('aria-multiselectable', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('new-chat-panel')).toBeHidden();
});

test('Inbox: Ctrl+Alt+Backspace borra el chat con su confirmación; Ctrl+Alt+P y Ctrl+Alt+, abren el perfil y Ajustes', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const acc = await linkWhatsapp(request);
  const name = `KeyDel${uid()}`;
  const p = phone();
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, {
    data: { events: [{ type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `k-${uid()}`, body: 'hola' }] },
  });
  expect(res.ok()).toBe(true);
  const removedAt = async () => (await sql('SELECT removed_at FROM inbox_threads WHERE account_id = ? AND title = ?', [acc.id, name]))[0]?.removed_at ?? null;

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const row = page.locator('.ib-item', { hasText: name });
  await row.locator('.ib-row-btn').click();
  await expect(page).toHaveURL(/[?&]t=/);
  await page.locator('.ib-wa-thread .wa-composer textarea').first().focus();

  // La confirmación de Más › Eliminar, con Cancelar enfocado; Esc la cierra y el chat sigue.
  await page.keyboard.press('Control+Alt+Backspace');
  await expect(page.getByTestId('inbox-delete-cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inbox-delete-cancel')).toBeHidden();
  expect(await removedAt()).toBeNull();
  await page.keyboard.press('Control+Alt+Backspace');
  await page.getByTestId('inbox-delete-confirm').click();
  await expect.poll(removedAt).not.toBeNull();
  await expect(row).toHaveCount(0);

  // Perfil: Ajustes con el perfil de WhatsApp del número abierto; Esc lo cierra.
  await page.keyboard.press('Control+Alt+P');
  await expect(page).toHaveURL(/\/app\/inbox\/settings\?profile=/);
  const profile = page.getByRole('dialog').filter({ has: page.getByTestId('wa-profile') });
  await expect(profile.getByTestId('wa-profile-name-value')).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(profile).toBeHidden();

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.keyboard.press('Control+Alt+Comma');
  await expect(page).toHaveURL(/\/app\/inbox\/settings(\?|#|$)/);
});
