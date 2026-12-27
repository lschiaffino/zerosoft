import { e2eDb } from './helpers/db';
import { expect, test, type APIResponse } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function conversationOf(externalKey: string): Promise<string> {
  const db = e2eDb();
  try {
    const rows = (await db.execute({ sql: 'SELECT c.id FROM chat_conversations c JOIN chat_visitors v ON v.id = c.visitor_id WHERE v.external_id = ?', args: [externalKey] })).rows;
    return String(rows[0].id);
  } finally {
    db.close();
  }
}

for (const width of [1280, 390]) {
  test(`importar de Intercom trae las notas internas y quién las escribió (${width})`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const w = await ok<{ id: string }>(request.post('/api/chat/widgets', { data: { name: `Import notes ${uid()}` } }));
    const id = `n${uid()}`;
    const reply = `reply ${uid()}`;
    const note = `note ${uid()}`;
    const file = {
      name: 'intercom.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          conversations: [
            {
              id,
              created_at: 1790000000,
              state: 'open',
              source: { body: '<p>Question</p>', author: { type: 'user', name: 'Nora Import' } },
              conversation_parts: {
                conversation_parts: [
                  { part_type: 'comment', body: `<p>${reply}</p>`, created_at: 1790000100, author: { type: 'admin', name: 'Ana Agent' } },
                  { part_type: 'note', body: `<p>${note}</p>`, created_at: 1790000200, author: { type: 'admin', name: 'Ana Agent' } },
                ],
              },
            },
          ],
        }),
      ),
    };
    await page.goto('/en/app/chat/import');
    await page.locator('#import-widget').selectOption(w.id);
    await page.locator('#import-file').setInputFiles(file);
    const done = page.waitForResponse((r) => r.url().endsWith('/api/chat/import') && r.request().method() === 'POST');
    await page.getByTestId('chat-import-submit').click();
    const res = await done;
    expect(res.status()).toBe(201);
    expect(await res.json()).toMatchObject({ imported: 1, messages: 2, notes: 1 });
    await expect(page.getByTestId('chat-import-result')).not.toBeEmpty();

    await page.goto(`/en/app/chat/inbox/${await conversationOf(`mail.import.intercom:${id}`)}`);
    const noteRow = page.locator('li.chat-message[data-note]');
    await expect(noteRow).toHaveCount(1);
    await expect(noteRow.locator('.chat-message-text')).toHaveText(note);
    await expect(noteRow.locator('.chat-message-name')).toHaveText('Ana Agent');
    const replyRow = page.locator('li.chat-message[data-sender="user"]:not([data-note])');
    await expect(replyRow.locator('.chat-message-name')).toHaveText('Ana Agent');
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
}
