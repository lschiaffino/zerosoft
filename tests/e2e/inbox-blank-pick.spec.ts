import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Sin un chat abierto, el panel de Inbox pide elegir uno si la lista tiene chats, como Lines y WhatsApp Web, aunque el
 * WhatsApp se esté vinculando o se haya desconectado. Antes decía "Conectá una cuenta para empezar" al lado de una
 * lista llena. Con la lista vacía y nada conectado sigue pidiendo conectar. Cuenta propia, datos inventados.
 */

const email = ownWorkspace('inbox-blank-pick');

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

test('el panel vacío pide elegir un chat cuando la lista tiene chats, aunque nada esté conectado', async ({ page, request }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Sin cuentas ni chats: pide conectar una cuenta.
  await page.goto('/en/app/inbox');
  await expect(page.getByTestId('inbox-blank')).toHaveAttribute('data-state', 'no-account', { timeout: 60_000 });

  // Un WhatsApp vinculado que quedó desconectado, con un chat en la lista.
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const who = phone();
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
    data: {
      events: [
        { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: `BP ${uid()}`, providerMessageId: `bp-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  let threadId = '';
  await expect
    .poll(async () => (threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(acc.id), who]))[0]?.id ?? '')))
    .not.toBe('');
  await sql("UPDATE inbox_accounts SET status = 'disconnected' WHERE id = ?", [String(acc.id)]);

  await page.goto('/en/app/inbox');
  await expect(page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('inbox-blank')).toHaveAttribute('data-state', 'pick');
});
