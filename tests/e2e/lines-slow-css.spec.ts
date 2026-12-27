import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Lines con una red lenta: lo que se precarga después de abrir un chat (paneles, cuadros) no frena el composer. Un CSS
 * que llegaba con esa precarga dejaba a React sin pintar hasta que se bajaba: lo escrito no aparecía y Enter no
 * mandaba nada (components/groups/wa/lazy-panels.tsx, lazy-dialogs.tsx). Acá todo CSS que se pide después de cargar
 * la bandeja tarda 1,5 s.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function fakeNumber(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `E2E ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return info.webhookUrl;
}

// Sin service worker: los pedidos de CSS pasan por page.route (el worker los serviría de su caché).
test.use({ serviceWorkers: 'block' });

test('con el CSS lento, lo escrito se ve y sale con Enter', async ({ page, request }) => {
  const webhookUrl = await fakeNumber(request);
  const who = `Lenta${uid()}`;
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: {
      events: [
        { type: 'message', chatId: `120363${Date.now()}@g.us`, isGroup: true, chatName: `Cliente ${who}`, fromMe: false, senderPhone: '5491155550000', senderName: who, providerMessageId: `e2e-${uid()}`, body: 'hola' },
      ],
    },
  });
  expect(res.ok()).toBe(true);

  let slow = false;
  await page.route('**/_next/static/css/**', async (route) => {
    if (slow) await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto('/en/app/lines/inbox', { waitUntil: 'load' });
  slow = true;
  await page.locator('.gr-row', { hasText: `Cliente ${who}` }).click();
  const composer = page.getByTestId('composer-input');
  await composer.fill('Respuesta con la red lenta');
  // Lo escrito queda en el campo (no lo borra un render frenado).
  await expect(composer).toHaveValue('Respuesta con la red lenta', { timeout: 500 });
  await composer.press('Enter');
  await expect(page.locator('.gr-msg-out', { hasText: 'Respuesta con la red lenta' })).toBeVisible();
  await expect(composer).toHaveValue('');
});
