import { expect, test } from '@playwright/test';

/**
 * Lines: un chat 1:1 sin nombre guardado se llama como su número con formato, como Inbox y WhatsApp Web
 * ("+54 9 11 7000-0123"), en la lista, en el encabezado del chat y en sus detalles. Antes eran los dígitos
 * pegados ("+5491170000123"). Proveedor falso, número inventado.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('Lines: un chat sin nombre muestra el número con formato', async ({ page, request }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Numero ${uid()}` } });
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const phone = `5491170${Math.floor(100_000 + Math.random() * 899_999)}`;
  const res = await request.post(new URL(info.webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, chatName: '', fromMe: false, senderPhone: phone, senderName: '', providerMessageId: `pn-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const list = (await (await request.get(`/api/groups/chats?number=${id}&limit=60`)).json()) as { rows: Array<{ id: string; phone: string; name: string }> };
  const chat = list.rows.find((c) => c.phone === phone);
  expect(chat, 'el chat del número').toBeTruthy();
  // El servidor lo sigue mandando como "+<dígitos>": el formato es de la vista.
  expect(chat!.name).toBe(`+${phone}`);
  const formatted = /^\+54 9 11 \d{4}-\d{4}$/;
  const digits = (s: string | null) => (s ?? '').replace(/\D/g, '');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chat!.id}"]`);
  const name = row.locator('.gr-row-name');
  await expect(name).toHaveText(formatted, { timeout: 30_000 });
  expect(digits(await name.textContent())).toBe(phone);

  await row.getByRole('link').first().click();
  const title = page.getByRole('heading', { level: 2, name: formatted });
  await expect(title).toBeVisible();
  expect(digits(await title.textContent())).toBe(phone);

  await page.getByRole('button', { name: 'Details' }).click();
  const details = page.getByRole('complementary', { name: 'Details' });
  await expect(details.locator('.wa-details-head strong')).toHaveText(formatted);
});
