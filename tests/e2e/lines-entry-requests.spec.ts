import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Entrar a Lines pide la primera página de la lista una sola vez. Antes el `focus` que manda el navegador al cargar
 * la página encolaba una segunda lectura de la lista apenas llegaba la primera (lib/page-return-client.ts); volver a
 * la pestaña sí la relee. Proveedor falso; nombres inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function fakeNumber(request: APIRequestContext): Promise<{ id: string; webhookUrl: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Entrada ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, webhookUrl: info.webhookUrl };
}

test('Lines: entrar pide la lista una vez; volver a la pestaña la relee', async ({ page, request }) => {
  const n = await fakeNumber(request);
  const name = `Entrada ${uid()}`;
  const chatId = `549${String(Date.now()).slice(-8)}1@c.us`;
  const res = await request.post(new URL(n.webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `in-${uid()}`, body: `hola ${uid()}` }] },
  });
  expect(res.ok(), await res.text()).toBe(true);

  const firstPage: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/groups/chats' && u.searchParams.get('cursor') === '') firstPage.push(u.search);
  });
  await page.goto('/en/app/lines/inbox');
  await expect(page.locator('.gr-row', { hasText: name })).toBeVisible({ timeout: 30_000 });
  // Lo que la página pide al entrar ya salió: la lista, una vez.
  await page.waitForLoadState('networkidle');
  expect(firstPage).toHaveLength(1);

  // Volver a la pestaña después de irse: la lista se relee en el acto.
  const again = page.waitForRequest((r) => {
    const u = new URL(r.url());
    return u.pathname === '/api/groups/chats' && u.searchParams.get('cursor') === '';
  });
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await again;
  expect(firstPage.length).toBeGreaterThanOrEqual(2);
});
