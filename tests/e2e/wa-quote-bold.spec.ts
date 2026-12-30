import { expect, test, type APIRequestContext, type Locator } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * La cita de una respuesta, como en WhatsApp: el autor va en su color y una *negrita* del texto citado va en el color
 * del texto, en negrita. Con `.gr-quote strong` la negrita salía del color del autor y con peso 500. Lines e Inbox,
 * en un grupo (el autor en el color de su remitente) y en claro. Cuenta propia, datos inventados.
 */

const email = ownWorkspace('wa-quote-bold');

const uid = () => Math.random().toString(36).slice(2, 8);
const groupId = () => `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un mensaje con negrita y una respuesta que lo cita, en un grupo. */
function events(chatId: string, tag: string): Array<Record<string, unknown>> {
  const t0 = Date.now() - 60_000;
  const at = (s: number) => new Date(t0 + s * 1000).toISOString();
  const base = { type: 'message', chatId, isGroup: true, fromMe: false, chatName: `Cita ${tag}` };
  return [
    { ...base, providerMessageId: `qb-1-${tag}`, senderPhone: '15550007001', senderName: 'Beto Prueba', body: 'Traigan *hielo* para el sábado', timestamp: at(1) },
    { ...base, providerMessageId: `qb-2-${tag}`, senderPhone: '15550007002', senderName: 'Carla Prueba', body: `Dale ${tag}`, replyToProviderId: `qb-1-${tag}`, timestamp: at(2) },
  ];
}

async function checkQuote(quote: Locator, label: string) {
  await expect(quote).toBeVisible({ timeout: 60_000 });
  await expect(quote.locator(':scope > span strong')).toBeVisible();
  const s = await quote.evaluate((el) => {
    const css = (sel: string) => getComputedStyle(el.querySelector(sel)!);
    return { author: css(':scope > strong').color, text: css(':scope > span').color, bold: css(':scope > span strong').color, weight: Number(css(':scope > span strong').fontWeight) };
  });
  expect(s.bold, `${label}: la negrita va en el color del texto citado`).toBe(s.text);
  expect(s.author, `${label}: el autor sigue en su color`).not.toBe(s.text);
  expect(s.weight, `${label}: la negrita es negrita`).toBeGreaterThanOrEqual(600);
}

async function post(request: APIRequestContext, path: string, list: Array<Record<string, unknown>>) {
  const res = await request.post(path, { data: { events: list } });
  expect(res.ok(), await res.text()).toBe(true);
}

test('la negrita de una cita va en el color del texto, en Lines e Inbox', async ({ page, request }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const tag = uid();

  await test.step('Lines', async () => {
    const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `QB ${tag}` } });
    expect(line.ok(), await line.text()).toBe(true);
    const { id: numberId } = (await line.json()) as { id: string };
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    await post(request, new URL(webhookUrl).pathname, events(groupId(), tag));
    let chatId = '';
    await expect
      .poll(async () => {
        chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ?', [numberId]))[0]?.id ?? '');
        return chatId;
      })
      .not.toBe('');
    await page.goto(`/en/app/lines/inbox/${chatId}`);
    await checkQuote(page.locator('.wa-messages').getByTestId('wa-quote').first(), 'Lines');
  });

  await test.step('Inbox', async () => {
    const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
    expect(linked.ok(), await linked.text()).toBe(true);
    const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
    await post(request, `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, events(groupId(), tag));
    await page.goto('/en/app/inbox');
    // Un grupo no tiene handle en inbox_threads: la fila se busca por el texto inventado del último mensaje.
    const row = page.getByTestId('inbox-row').filter({ hasText: `Dale ${tag}` });
    await row.locator('.ib-row-btn').click({ timeout: 60_000 });
    await checkQuote(page.locator('.ib-wa-thread').getByTestId('wa-quote').first(), 'Inbox');
  });
});
