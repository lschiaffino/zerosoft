import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Lines, como WhatsApp Web (y como Inbox): el chat se abre abajo de todo y se queda ahí cuando algo crece después de
 * pintarse (la vista previa de un link que llega del servidor, una reacción). Antes quedaba ~50 px corto: la reacción
 * del último mensaje y su hora quedaban tapadas abajo. Si la persona subió a leer, nada la mueve.
 * Cuenta propia, una línea falsa, 1280 y 390.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-stick-bottom');

const uid = () => Math.random().toString(36).slice(2, 8);

async function lineWebhook(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Fondo ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return new URL(webhookUrl).pathname;
}

const fromEnd = (page: Page) => page.locator('.gr-messages').evaluate((b) => Math.round(b.scrollHeight - b.scrollTop - b.clientHeight));

test('Lines: el chat queda abajo de todo cuando la vista previa del link y una reacción llegan después; arriba no se mueve', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const hook = await lineWebhook(request);
  const tag = uid();
  const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const chatId = `${phone}@s.whatsapp.net`;
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const base = { type: 'message', chatId, isGroup: false, senderPhone: phone, senderName: `Fondo ${tag}` };
  // Suficientes mensajes para que la lista tenga scroll, y al final uno con un link y otro propio con una reacción.
  const events: Array<Record<string, unknown>> = Array.from({ length: 16 }, (_, i) => ({
    ...base,
    fromMe: i % 3 === 0,
    providerMessageId: `sb-${tag}-${i}`,
    body: `Mensaje ${i + 1}`,
    timestamp: at(60 - i),
  }));
  events.push({ ...base, fromMe: false, providerMessageId: `sb-${tag}-link`, body: `Mirá https://example.test/${tag}`, timestamp: at(10) });
  events.push({ ...base, fromMe: true, providerMessageId: `sb-${tag}-last`, body: 'Último', timestamp: at(5), status: 'read' });
  events.push({ type: 'reaction', chatId, targetProviderMessageId: `sb-${tag}-last`, emoji: '👍', senderPhone: phone, senderName: `Fondo ${tag}`, fromMe: false });
  expect((await request.post(hook, { data: { events } })).ok()).toBe(true);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: new RegExp(`Fondo ${tag}`) }).first().click();
    const log = page.getByRole('log');
    await expect(log).toBeVisible({ timeout: 90_000 });
    // La vista previa la lee el servidor (lector falso en e2e) y llega después del primer pintado: la lista sigue abajo.
    await expect(log.locator('.wa-linkcard')).toBeVisible({ timeout: 45_000 });
    await expect(log.getByTestId('wa-reactions-chip').last()).toBeVisible();
    await expect.poll(() => fromEnd(page), { timeout: 10_000 }).toBeLessThanOrEqual(1);
    await expect(log.getByTestId('wa-reactions-chip').last()).toBeInViewport({ ratio: 1 });
  }

  // Arriba, leyendo: una reacción nueva al final no mueve la lista.
  await page.locator('.gr-messages').evaluate((b) => b.scrollTo({ top: 0 }));
  await expect.poll(() => page.locator('.gr-messages').evaluate((b) => b.scrollTop)).toBeLessThan(250);
  const top = await page.locator('.gr-messages').evaluate((b) => b.scrollTop);
  expect(
    (await request.post(hook, { data: { events: [{ type: 'reaction', chatId, targetProviderMessageId: `sb-${tag}-link`, emoji: '😂', senderPhone: phone, senderName: `Fondo ${tag}`, fromMe: false }] } })).ok(),
  ).toBe(true);
  await expect(page.getByRole('log').getByTestId('wa-reactions-chip')).toHaveCount(2, { timeout: 30_000 });
  expect(Math.abs((await page.locator('.gr-messages').evaluate((b) => b.scrollTop)) - top)).toBeLessThanOrEqual(1);
  expect(errors, errors.join('\n')).toEqual([]);
});
