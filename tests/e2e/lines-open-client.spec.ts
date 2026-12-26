import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Lines: abrir un chat desde la lista no pide la página al servidor (cambia la URL con pushState y el chat se arma en
 * el navegador), como Inbox. La URL queda al día, atrás y adelante andan, recargar abre el mismo chat, y volver a un
 * chat ya visto lo muestra en el acto con su copia y se pone al día. Se puede escribir y mandar en el chat abierto
 * así. Computadora y celular (390 px). Proveedor falso; nombres y textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

const uid = () => Math.random().toString(36).slice(2, 8);

async function fakeNumber(request: APIRequestContext): Promise<{ id: string; webhook: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Abrir ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, webhook: new URL(info.webhookUrl).pathname };
}

let seq = 0;
async function incoming(request: APIRequestContext, n: { webhook: string }, chat: { jid: string; name: string }, body: string) {
  seq++;
  const ev = { type: 'message', chatId: chat.jid, isGroup: false, fromMe: false, senderPhone: chat.jid.replace(/@.*/, ''), senderName: chat.name, providerMessageId: `oc-${uid()}-${seq}`, body };
  const res = await request.post(n.webhook, { data: { events: [ev] } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Pedidos de página (documento o RSC) a un chat de la bandeja: abrir desde la lista no hace ninguno. */
function watchPageLoads(page: Page): string[] {
  const loads: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!/\/app\/lines\/inbox\/[^/]+$/.test(u.pathname)) return;
    if (r.resourceType() === 'document' || r.headers()['rsc'] === '1' || u.searchParams.has('_rsc')) loads.push(u.pathname);
  });
  return loads;
}

const heading = (page: Page, name: string) => page.locator('.gr-thread').getByRole('heading', { level: 2, name });

for (const size of [
  { name: 'desktop', width: 1280, height: 860 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Lines: abrir chats desde la lista sin pedir la página, con atrás, adelante y la copia (${size.name})`, async ({ page, request }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const phone = size.width < 720;
    const n = await fakeNumber(request);
    const tag = uid();
    const base = String(Date.now()).slice(-7);
    const a = { jid: `5491${base}1@c.us`, name: `Ana ${tag}` };
    const b = { jid: `5491${base}2@c.us`, name: `Bruno ${tag}` };
    await incoming(request, n, a, `hola de ana ${tag}`);
    await incoming(request, n, b, `hola de bruno ${tag}`);

    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/en/app/lines/inbox');
    const rowA = page.locator('.gr-row', { hasText: a.name });
    const rowB = page.locator('.gr-row', { hasText: b.name });
    await expect(rowA).toBeVisible({ timeout: 60_000 });
    const loads = watchPageLoads(page);

    // Abrir A: la URL cambia, el chat se ve, no se pidió la página.
    await rowA.click();
    await expect(heading(page, a.name)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/app\/lines\/inbox\/[^/?]+/);
    const urlA = page.url();
    await expect(page.locator('.gr-thread').getByText(`hola de ana ${tag}`)).toBeVisible();

    // Se escribe y se manda en el chat abierto así.
    const box = page.getByLabel('WhatsApp', { exact: true });
    const text = `respuesta ${tag}`;
    await box.fill(text);
    await box.press('Enter');
    await expect(page.locator('.gr-thread').getByText(text).first()).toBeVisible({ timeout: 15_000 });

    // Abrir B (en el celular, desde la lista: atrás del navegador vuelve a A).
    if (phone) {
      await page.goBack();
      await expect(rowB).toBeVisible();
    }
    await rowB.click();
    await expect(heading(page, b.name)).toBeVisible({ timeout: 30_000 });
    expect(page.url()).not.toBe(urlA);
    if (!phone) {
      // Atrás: A (con lo que se mandó); adelante: B.
      await page.goBack();
      await expect(heading(page, a.name)).toBeVisible();
      await expect(page.locator('.gr-thread').getByText(text).first()).toBeVisible();
      expect(page.url()).toBe(urlA);
      await page.goForward();
      await expect(heading(page, b.name)).toBeVisible();
    }

    // Llega algo a A mientras tanto: volver a A lo muestra en el acto (la copia) y el mensaje nuevo aparece solo.
    await incoming(request, n, a, `nuevo de ana ${tag}`);
    if (phone) {
      await page.goBack();
      await expect(rowA).toBeVisible();
    }
    // Sin la red de la apertura todavía: la copia se ve igual, sin esqueleto.
    await page.route('**/api/groups/chats/*?part=page', async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue().catch(() => {});
    });
    const fresh = page.waitForResponse((r) => r.url().includes('?part=page'));
    await rowA.click();
    await expect(heading(page, a.name)).toBeVisible({ timeout: 1000 });
    await expect(page.locator('.gr-thread-loading')).toHaveCount(0);
    await expect(page.locator('.gr-thread').getByText(`nuevo de ana ${tag}`)).toBeVisible({ timeout: 30_000 });
    // La respuesta demorada ya llegó: recién ahí se saca la demora (si no, la respuesta en curso queda sin manejar).
    await fresh;
    await page.unroute('**/api/groups/chats/*?part=page');

    expect(loads, 'abrir desde la lista no pide la página del chat').toEqual([]);

    // Recargar abre el mismo chat (la URL es la de siempre).
    await page.reload();
    await expect(heading(page, a.name)).toBeVisible({ timeout: 60_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test('Lines: un chat que ya no existe, abierto desde la lista, dice que no está', async ({ page, request }) => {
  const n = await fakeNumber(request);
  const tag = uid();
  const c = { jid: `5491${String(Date.now()).slice(-7)}3@c.us`, name: `Carla ${tag}` };
  await incoming(request, n, c, `hola ${tag}`);
  await page.goto('/en/app/lines/inbox');
  const row = page.locator('.gr-row', { hasText: c.name });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await page.route('**/api/groups/chats/*?part=page', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' }));
  await row.click();
  await expect(page.getByTestId('lines-chat-gone')).toBeVisible({ timeout: 15_000 });
});
