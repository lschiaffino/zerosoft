import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox, el error al abrir un chat: el aviso queda centrado en el panel, con "Reintentar" y "Volver a la lista" de su
 * ancho (antes "Reintentar" ocupaba todo el panel, pegado arriba a la izquierda). Reintentar abre el chat cuando el
 * servidor vuelve a responder. A 1280 y 390, sin scroll lateral. WhatsApp falso, datos inventados.
 */

test.describe.configure({ timeout: 240_000 });

const uid = () => Math.random().toString(36).slice(2, 8);

for (const size of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Inbox: el error al abrir un chat queda centrado y Reintentar lo abre (${size.name})`, async ({ page, request }) => {
    await request.post('/api/inbox/whatsapp', waLinkIp());
    await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
    const db = e2eDb();
    let acc: Record<string, unknown>;
    try {
      [acc] = (await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")).rows as unknown as Array<Record<string, unknown>>;
    } finally {
      db.close();
    }
    const title = `Error ${uid()}`;
    const phone = `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
      data: { events: [{ type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, chatName: title, fromMe: false, senderPhone: phone, senderName: title, providerMessageId: `err-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() }] },
    });
    expect(res.ok()).toBe(true);

    await page.setViewportSize({ width: size.width, height: size.height });
    // El chat no se puede abrir: el servidor responde con error.
    let fail = true;
    await page.route(
      (url) => /^\/api\/inbox\/threads\/[^/]+$/.test(url.pathname),
      (route) => (fail && route.request().method() === 'GET' ? route.fulfill({ status: 500, json: { error: 'generic' } }) : route.fallback()),
    );
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const row = page.getByTestId('inbox-row').filter({ hasText: title });
    await expect(row).toBeVisible({ timeout: 30_000 });
    const alert = page.getByTestId('inbox-convo-error');
    // La fila llega en el HTML del servidor y abre con un botón (onClick): un toque antes de que React
    // hidrate no abre nada. Se vuelve a tocar mientras no aparezca el aviso; abrir dos veces el mismo
    // chat pide lo mismo y da el mismo error.
    await expect(async () => {
      if (!(await alert.isVisible())) await row.click();
      await expect(alert).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    const retry = alert.getByRole('button').first();
    const pane = (await page.locator('.ib-convo-pane').boundingBox())!;
    const box = (await alert.boundingBox())!;
    const btn = (await retry.boundingBox())!;
    // Los botones de su ancho, no del panel; el botón centrado en el panel.
    expect(btn.width).toBeLessThan(pane.width * 0.6);
    expect(Math.abs(btn.x + btn.width / 2 - (pane.x + pane.width / 2))).toBeLessThan(4);
    // El aviso centrado en el alto del panel, no pegado arriba.
    expect(box.height).toBeGreaterThan(pane.height * 0.5);
    expect(btn.y).toBeGreaterThan(pane.y + pane.height * 0.3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (process.env.GP_SHOTS) await page.screenshot({ path: `${process.env.GP_SHOTS}/inbox-convo-error-${size.width}.png` });

    // Vuelve a responder: Reintentar abre el chat.
    fail = false;
    await retry.click();
    await expect(alert).toBeHidden();
    await expect(page.locator('.ib-wa-thread')).toBeVisible();
  });
}
