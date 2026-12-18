import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox, mensajes destacados de todos los chats ("Mensajes destacados" de WhatsApp Web; lo mismo que Lines): la
 * estrella junto al buscador abre la lista, lo último destacado primero; un clic abre el chat en ese mensaje; la
 * estrella de cada fila le quita el destacado; Esc cierra; sin destacados, el estado vacío. En los cinco aspectos,
 * claro y oscuro, a 1280 y a 390, sin scroll de costado. WhatsApp de prueba, cuenta propia, textos inventados.
 */

test.describe.configure({ timeout: 360_000 });

const email = ownWorkspace('inbox-starred-all');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

test('Inbox, mensajes destacados: la lista, abrir en el mensaje, quitar, Esc, vacío y los cinco aspectos', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const accountId = String(acc.id);

  // Dos chats con un mensaje cada uno.
  const chats = [
    { who: phone(), name: `Star A ${uid()}`, body: `Pedido confirmado ${uid()}` },
    { who: phone(), name: `Star B ${uid()}`, body: `Factura enviada ${uid()}` },
  ];
  const at = Date.now() - 10 * 60_000;
  const hook = await request.post(`/api/inbox/webhook/${accountId}/${acc.webhook_secret}`, {
    data: {
      events: chats.map((c, i) => ({
        type: 'message',
        chatId: `${c.who}@s.whatsapp.net`,
        isGroup: false,
        fromMe: false,
        senderPhone: c.who,
        senderName: c.name,
        providerMessageId: `st-${uid()}`,
        body: c.body,
        timestamp: new Date(at + i * 60_000).toISOString(),
      })),
    },
  });
  expect(hook.ok(), await hook.text()).toBe(true);
  const ids: Array<{ msg: string; thread: string }> = [];
  for (const c of chats) {
    let row: Record<string, unknown> | undefined;
    await expect.poll(async () => ((row = (await sql('SELECT m.id, m.thread_id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.account_id = ? AND m.body = ?', [accountId, c.body]))[0]), Boolean(row))).toBe(true);
    ids.push({ msg: String(row!.id), thread: String(row!.thread_id) });
  }
  const star = async (id: string, on: boolean) => {
    const res = await request.patch(`/api/inbox/messages/${id}`, { data: { action: on ? 'star' : 'unstar' } });
    expect(res.ok(), await res.text()).toBe(true);
  };
  // B se destaca después: va primero.
  await star(ids[0].msg, true);
  await star(ids[1].msg, true);
  // La API, antes de la pantalla: los dos, lo último destacado primero.
  const api = (await (await request.get('/api/inbox/starred', { timeout: 120_000 })).json()) as { items: Array<{ id: string }> };
  expect(api.items.map((i) => i.id)).toEqual([ids[1].msg, ids[0].msg]);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const dialog = page.getByRole('dialog');
  const items = dialog.getByTestId('starred-all-item');
  await page.getByTestId('starred-all-button').click();
  await expect(dialog).toBeVisible();
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toHaveAttribute('data-id', ids[1].msg);
  await expect(items.nth(1)).toHaveAttribute('data-id', ids[0].msg);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Abrir: el chat abre en ese mensaje.
  await page.getByTestId('starred-all-button').click();
  await items.nth(1).getByTestId('starred-all-open').click();
  await expect(dialog).toBeHidden();
  const target = page.locator(`#m-${ids[0].msg}`);
  await expect(target).toBeVisible({ timeout: 30_000 });
  await expect(target).toBeInViewport();

  // Quitar el destacado desde la lista.
  await page.getByTestId('starred-all-button').click();
  await expect(items).toHaveCount(2);
  const unstarred = page.waitForResponse((r) => r.url().includes(`/api/inbox/messages/${ids[1].msg}`) && r.request().method() === 'PATCH');
  await items.nth(0).getByTestId('starred-all-unstar').click();
  expect((await unstarred).ok()).toBe(true);
  await expect(items).toHaveCount(1);
  await page.keyboard.press('Escape');
  expect((await sql('SELECT starred_at FROM inbox_messages WHERE id = ?', [ids[1].msg]))[0].starred_at).toBeNull();

  // Sin destacados: el estado vacío.
  await star(ids[0].msg, false);
  await page.getByTestId('starred-all-button').click();
  await expect(dialog.getByTestId('starred-all-empty')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await star(ids[0].msg, true);
  await star(ids[1].msg, true);

  try {
    for (const [i, look] of LOOKS.entries()) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const button = page.getByTestId('starred-all-button');
          await expect(button).toBeInViewport();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`inbox-starred-list-${look}-${theme}-${width}.png`) });
          await button.click();
          await expect(dialog).toBeVisible();
          await expect(items).toHaveCount(2);
          await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)));
          expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`inbox-starred-dialog-${look}-${theme}-${width}.png`) });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  expect(errors).toEqual([]);
});
