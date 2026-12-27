import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Velocidad de Lines, como la ve la persona, en computadora y en un celular lento (pantalla de 390 px y CPU 4 veces
 * más lenta): la lista a la vista, abrir un chat y que lo mandado aparezca. Topes generosos (detectan una regresión
 * grande, no ruido de la máquina de CI): docs/perf-budgets.md tiene los presupuestos de verdad, que se miden en
 * producción (sección Velocidad de status.zerosoft.ai). También: el navegador manda sus tiempos (muestra forzada) y
 * la página de estado muestra la sección. Proveedor falso; números y nombres inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function fakeNumber(request: APIRequestContext): Promise<{ id: string; webhookUrl: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Perf ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, webhookUrl: info.webhookUrl };
}

async function seedChats(request: APIRequestContext, n: { webhookUrl: string }, names: string[]) {
  const list = names.map((name, i) => {
    const chatId = `549${String(Date.now()).slice(-8)}${i}@c.us`;
    return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `perf-${uid()}`, body: `hola ${name}` };
  });
  const res = await request.post(new URL(n.webhookUrl).pathname, { data: { events: list } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Celular lento: 390 px, toque, CPU 4x (solo Chromium: CDP). */
async function slowPhone(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

async function measure(page: Page, label: string, limits: { list: number; open: number; send: number }, name: string, otherName: string) {
  // La muestra de velocidad forzada en esta pestaña (lib/speed/client.ts).
  await page.addInitScript(() => window.localStorage.setItem('zs.speed.sample', '1'));
  const t0 = Date.now();
  await page.goto('/en/app/lines/inbox');
  await expect(page.locator('.gr-row', { hasText: name })).toBeVisible({ timeout: limits.list });
  const list = Date.now() - t0;

  const t1 = Date.now();
  await page.locator('.gr-row', { hasText: name }).click();
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: limits.open });
  const open = Date.now() - t1;

  const box = page.getByLabel('WhatsApp', { exact: true });
  const text = `perf ${uid()}`;
  await box.fill(text);
  const t2 = Date.now();
  await box.press('Enter');
  await expect(page.getByText(text).first()).toBeVisible({ timeout: limits.send });
  const send = Date.now() - t2;

  // Volver a un chat ya visto: con la copia de la pestaña (components/groups/chat-cache.ts), sin esperar al servidor.
  if (page.viewportSize()!.width < 720) await page.goBack();
  await page.locator('.gr-row', { hasText: otherName }).click();
  await expect(page.getByRole('heading', { level: 2, name: otherName })).toBeVisible({ timeout: limits.open });
  if (page.viewportSize()!.width < 720) await page.goBack();
  const t3 = Date.now();
  await page.locator('.gr-row', { hasText: name }).click();
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: limits.open });
  const reopen = Date.now() - t3;

  const line = `PERF lines ${label}: list ${list} ms, open ${open} ms, send ${send} ms, reopen ${reopen} ms`;
  console.log(line);
  test.info().annotations.push({ type: 'perf', description: line });
  expect(list).toBeLessThan(limits.list);
  expect(open).toBeLessThan(limits.open);
  expect(send).toBeLessThan(limits.send);
  expect(reopen).toBeLessThan(limits.open);
}

test.describe('Lines: velocidad', () => {
  test('computadora: lista, abrir un chat y mandar dentro de los topes', async ({ page, request }) => {
    const n = await fakeNumber(request);
    const name = `Perf Desk ${uid()}`;
    const other = `Otro ${uid()}`;
    await seedChats(request, n, [name, other, `Otro ${uid()}`]);
    await measure(page, 'desktop', { list: 15_000, open: 6_000, send: 2_000 }, name, other);
  });

  test('celular lento (390 px, CPU 4x): lista, abrir un chat y mandar dentro de los topes', async ({ page, request, browserName }) => {
    test.skip(browserName !== 'chromium', 'CPU throttling por CDP');
    const n = await fakeNumber(request);
    const name = `Perf Phone ${uid()}`;
    const other = `Otro ${uid()}`;
    await seedChats(request, n, [name, other]);
    await slowPhone(page);
    await measure(page, 'phone', { list: 25_000, open: 10_000, send: 3_000 }, name, other);
  });

  test('el navegador manda sus tiempos sin ids ni URLs, y la página de estado muestra Velocidad', async ({ page, request }) => {
    const n = await fakeNumber(request);
    const name = `Perf Beacon ${uid()}`;
    await seedChats(request, n, [name]);
    await page.addInitScript(() => {
      window.localStorage.setItem('zs.speed.sample', '1');
      // Sin sendBeacon sale por fetch (keepalive), cuyo cuerpo Playwright sí deja leer.
      Object.defineProperty(Navigator.prototype, 'sendBeacon', { value: undefined, configurable: true });
    });
    await page.goto('/en/app/lines/inbox');
    await page.locator('.gr-row', { hasText: name }).click();
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    const beacon = page.waitForRequest((r) => r.url().endsWith('/api/status/speed') && r.method() === 'POST');
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const body = JSON.parse((await beacon).postData() ?? '{}') as { d: string; s: Array<[string, number]> };
    expect(['m', 'd']).toContain(body.d);
    expect(body.s.length).toBeGreaterThan(0);
    for (const [id, ms] of body.s) {
      expect(id).toMatch(/^(lines|inbox|shell)\.rum\.[a-z]+$/);
      expect(typeof ms).toBe('number');
    }
    expect(JSON.stringify(body)).not.toContain(n.id);

    await page.goto('/en/status');
    await expect(page.getByTestId('status-speed')).toBeVisible();
    await expect(page.getByTestId('speed-log')).toBeVisible();
  });
});
