import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Lines: la primera página de la lista se pide desde el HTML (lib/groups-list-prefetch.ts) y la bandeja usa esa
 * respuesta: un solo pedido de la lista al entrar, no dos. Además mide, en un celular lento (390 px, CPU 4x, 150 ms de
 * latencia), cuánto tarda la lista con el pedido anticipado y sin él (se anula desde la página): lo deja en la
 * salida del test, sin tope estricto. Proveedor falso; nombres inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function setup(request: APIRequestContext, name: string) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Pre ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const list = Array.from({ length: 30 }, (_, i) => {
    const chatId = `549${String(Date.now()).slice(-7)}${String(i).padStart(2, '0')}@c.us`;
    return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: i === 0 ? name : `Persona ${i}`, providerMessageId: `pre-${uid()}`, body: `hola ${i}` };
  });
  const res = await request.post(new URL(info.webhookUrl).pathname, { data: { events: list } });
  expect(res.ok()).toBe(true);
}

async function slowPhone(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });
}

test('la lista se pide una vez, desde el HTML, y la bandeja la usa', async ({ page, request }) => {
  const name = `Pre Uno ${uid()}`;
  await setup(request, name);
  const isFirstPage = (url: string) => /\/api\/groups\/chats\?.*&cursor=&limit=60$/.test(url);
  const firstPages: string[] = [];
  // Cuántos pedidos de la primera página había cuando llegó la primera respuesta (después, las relecturas de fondo
  // piden la misma URL y no cuentan).
  let atFirstResponse = -1;
  page.on('request', (r) => {
    if (r.method() === 'GET' && isFirstPage(r.url())) firstPages.push(r.url());
  });
  page.on('response', (r) => {
    if (atFirstResponse < 0 && isFirstPage(r.url())) atFirstResponse = firstPages.length;
  });
  await page.goto('/en/app/lines/inbox');
  await expect(page.locator('.gr-row', { hasText: name })).toBeVisible();
  expect(atFirstResponse, firstPages.join('\n')).toBe(1);
  // La bandeja usó esa respuesta: no la volvió a pedir al hidratar (sin cambios, la lista no se relee sola).
  await page.waitForTimeout(1500);
  expect(firstPages.length, firstPages.join('\n')).toBe(1);
});

test('celular lento: lista a la vista con y sin el pedido anticipado (medición)', async ({ browser, request, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP');
  test.setTimeout(240_000);
  const name = `Pre Medir ${uid()}`;
  await setup(request, name);
  const out: Record<'on' | 'off', number[]> = { on: [], off: [] };
  for (let i = 0; i < 4; i++) {
    for (const mode of ['off', 'on'] as const) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      // Sin el pedido anticipado: la bandeja no lo ve y pide como antes (el pedido del script igual sale y se suelta).
      if (mode === 'off')
        await page.addInitScript(() =>
          Object.defineProperty(window, '__zsLinesList', {
            set(v: { res: Promise<Response> }) {
              void v.res.then((r) => r.body?.cancel()).catch(() => null);
            },
            get() {
              return undefined;
            },
          }),
        );
      await slowPhone(page);
      await page.goto('/en/app/lines/inbox', { waitUntil: 'commit' });
      await expect(page.locator('.gr-row', { hasText: name })).toBeVisible({ timeout: 60_000 });
      if (i > 0) out[mode].push(Math.round(await page.evaluate(() => performance.now())));
      await ctx.close();
    }
  }
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const line = `PERF lines list visible (phone 4x CPU, 150 ms RTT): without prefetch ${JSON.stringify(out.off)} median ${med(out.off)} ms; with prefetch ${JSON.stringify(out.on)} median ${med(out.on)} ms`;
  console.log(line);
  test.info().annotations.push({ type: 'perf', description: line });
});
