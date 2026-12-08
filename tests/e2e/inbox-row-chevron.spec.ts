import { e2eDb } from './helpers/db';
import { expect, test } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lista de Inbox, como WhatsApp Web y la de Lines: al pasar el mouse por un chat aparece la flecha de opciones
 * abajo a la derecha y abre el mismo menú que el clic derecho (Esc lo cierra y el foco vuelve a la flecha; un clic
 * afuera también lo cierra). Sin el mouse encima no se ve. Proveedor falso, datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('Inbox: la flecha de un chat abre sus opciones, como en WhatsApp Web', async ({ page, request }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const db = e2eDb();
  let acc: Record<string, unknown>;
  try {
    [acc] = (await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
  const title = `Flecha ${uid()}`;
  const phone = `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
    data: { events: [{ type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, chatName: title, fromMe: false, senderPhone: phone, senderName: title, providerMessageId: `chev-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok()).toBe(true);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const row = page.getByTestId('inbox-row').filter({ hasText: title });
  const chevron = row.getByTestId('inbox-row-chevron');
  await expect(row).toBeVisible({ timeout: 30_000 });
  await page.mouse.move(5, 5);
  await expect(chevron).toHaveCSS('opacity', '0');

  await row.hover();
  await expect(chevron).toHaveCSS('opacity', '1');
  // La flecha queda dentro de la fila, sin tapar la hora.
  const [r, c] = [(await row.boundingBox())!, (await chevron.boundingBox())!];
  expect(c.x + c.width).toBeLessThanOrEqual(r.x + r.width);
  await chevron.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem').first()).toBeVisible();
  // Dentro de la ventana y sin tapar la flecha (un segundo clic no cae en una opción).
  const m = (await menu.boundingBox())!;
  expect(m.x + m.width).toBeLessThanOrEqual(1280);
  expect(m.y).toBeGreaterThanOrEqual(0);
  const overlaps = m.x < c.x + c.width && c.x < m.x + m.width && m.y < c.y + c.height && c.y < m.y + m.height;
  expect(overlaps).toBe(false);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(chevron).toBeFocused();

  // Un clic afuera también lo cierra.
  await chevron.click();
  await expect(menu).toBeVisible();
  await page.mouse.click(900, 400);
  await expect(menu).toBeHidden();
});
