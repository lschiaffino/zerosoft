import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox (WhatsApp falso): un documento sin texto muestra en la lista su ícono y su nombre, como WhatsApp Web y
 * Lines; antes decía solo "Document". Nombres y números inventados.
 */

test.describe.configure({ timeout: 300_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function linkWhatsapp(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [row] = (
      await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")
    ).rows as unknown as Array<Record<string, unknown>>;
    return { id: String(row.id), secret: String(row.webhook_secret) };
  } finally {
    db.close();
  }
}

test('Inbox: un documento muestra su nombre en la lista de chats', async ({ page, request }) => {
  const acc = await linkWhatsapp(request);
  const tag = uid();
  const p = phone();
  const chatId = `${p}@s.whatsapp.net`;
  const msgId = `doc-${tag}`;
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, {
    data: {
      events: [
        {
          type: 'message',
          chatId,
          isGroup: false,
          fromMe: false,
          senderPhone: p,
          senderName: `Doc ${tag}`,
          providerMessageId: msgId,
          body: '',
          timestamp: new Date().toISOString(),
          media: { url: '', type: 'application/pdf', name: `informe-${tag}.pdf`, fetchRef: { providerMessageId: msgId, chatId, fromMe: false }, info: { kind: 'document', pages: 2 } },
        },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 820 });
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const row = page.locator('.ib-item', { hasText: `Doc ${tag}` });
    await expect(row.getByTestId('row-kind')).toHaveAttribute('data-kind', 'document', { timeout: 30_000 });
    await expect(row).toContainText(`informe-${tag}.pdf`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});
