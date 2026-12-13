import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox, llegar a cero (lib/inbox/zero.ts, components/inbox/ZeroDialog.tsx): el botón al lado de la búsqueda abre el
 * diálogo, cada opción dice cuántos chats archivaría, confirmar los saca de la lista (los fijados y los nuevos quedan)
 * y Deshacer del aviso los trae de vuelta. Esc cierra. Después, el diálogo en los cinco aspectos, claro y oscuro, a
 * 1280 y 390, sin scroll de costado. Cuenta propia, WhatsApp falso, nombres inventados; todo por rol y testid.
 */

test.describe.configure({ timeout: 300_000, mode: 'serial' });

const email = ownWorkspace('inbox-zero');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const DAY = 86_400_000;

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

let hook = '';
let accountId = '';

async function link(request: APIRequestContext) {
  if (hook) return;
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  accountId = String(acc.id);
  hook = `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`;
}

/** Un chat nuevo con un mensaje; su última actividad queda `daysAgo` días atrás. */
async function chat(request: APIRequestContext, daysAgo: number): Promise<string> {
  const who = phone();
  const res = await request.post(hook, {
    data: { events: [{ type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: `Zero ${uid()}`, providerMessageId: `z-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  let id = '';
  await expect.poll(async () => (id = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id LIKE ?', [accountId, `%${who}%`]))[0]?.id ?? ''))).not.toBe('');
  if (daysAgo) await sql('UPDATE inbox_threads SET last_message_at = ? WHERE id = ?', [new Date(Date.now() - daysAgo * DAY).toISOString(), id]);
  return id;
}

const row = (page: Page, id: string) => page.locator(`[data-testid="inbox-row"][data-thread="${id}"]`);
const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function openZero(page: Page) {
  const button = page.getByTestId('inbox-zero-button');
  await expect(button).toBeVisible({ timeout: 60_000 });
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Get to zero' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('get to zero archives the older chats of the view, keeps pinned and new ones, and undoes', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await link(request);
  const fresh = await chat(request, 0);
  const tenDays = await chat(request, 10);
  const fortyDays = await chat(request, 40);
  const pinned = await chat(request, 40);
  expect((await request.post('/api/inbox/threads', { data: { ids: [pinned], action: 'pin' } })).ok()).toBe(true);

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  for (const id of [fresh, tenDays, fortyDays, pinned]) await expect(row(page, id)).toBeVisible({ timeout: 60_000 });

  // Esc cierra sin tocar nada.
  let dialog = await openZero(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(row(page, tenDays)).toBeVisible();

  // Cada opción cuenta lo suyo: una semana (por defecto) 2, un mes 1, todos 3; los fijados nunca.
  dialog = await openZero(page);
  const count = dialog.getByTestId('inbox-zero-count');
  await expect(dialog.getByTestId('inbox-zero-age-week')).toBeChecked();
  await expect(count).toHaveAttribute('data-n', '2');
  await dialog.getByTestId('inbox-zero-age-month').check();
  await expect(count).toHaveAttribute('data-n', '1');
  await dialog.getByTestId('inbox-zero-age-all').check();
  await expect(count).toHaveAttribute('data-n', '3');
  await dialog.getByTestId('inbox-zero-age-week').check();
  await expect(count).toHaveAttribute('data-n', '2');
  await expect(dialog.getByTestId('inbox-zero-confirm')).toBeEnabled();
  await dialog.getByTestId('inbox-zero-confirm').click();
  await expect(dialog).toBeHidden();

  // Los viejos salen; el nuevo y el fijado quedan.
  await expect(row(page, tenDays)).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page, fortyDays)).toHaveCount(0);
  await expect(row(page, fresh)).toBeVisible();
  await expect(row(page, pinned)).toBeVisible();
  const done = await sql('SELECT id FROM inbox_threads WHERE id IN (?, ?) AND done_at IS NOT NULL', [tenDays, fortyDays]);
  expect(done).toHaveLength(2);

  // Deshacer los trae de vuelta.
  await page.locator('.ib-toast').getByRole('button').click();
  await expect(row(page, tenDays)).toBeVisible({ timeout: 15_000 });
  await expect(row(page, fortyDays)).toBeVisible();

  // Sin nada tan viejo: el botón de confirmar queda apagado.
  await sql('UPDATE inbox_threads SET last_message_at = ? WHERE account_id = ?', [new Date().toISOString(), accountId]);
  dialog = await openZero(page);
  await dialog.getByTestId('inbox-zero-age-month').check();
  await expect(dialog.getByTestId('inbox-zero-count')).toHaveAttribute('data-n', '0');
  await expect(dialog.getByTestId('inbox-zero-confirm')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('the get to zero dialog in the five looks, light and dark, at 1280 and 390', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await link(request);
  await chat(request, 10);
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const dialog = await openZero(page);
        await expect(dialog.getByTestId('inbox-zero-count')).not.toHaveAttribute('data-n', '');
        const d = (await dialog.boundingBox())!;
        for (const el of [dialog.getByTestId('inbox-zero-age-all'), dialog.getByTestId('inbox-zero-confirm')]) {
          const box = (await el.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(d.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(d.x + d.width + 1);
        }
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
      });
    }
  }
  expect((await page.request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
