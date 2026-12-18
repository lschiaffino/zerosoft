import path from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Marcar todo como leído" de WhatsApp Web en Lines e Inbox: en No leídos, el botón marca leídos todos los chats sin
 * leer de la lista, el aviso trae Deshacer (vuelven a quedar sin leer) y el botón se va cuando no queda nada. En los
 * cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Cada test con su propia cuenta: marcar todo
 * no toca chats de otros specs. Textos y teléfonos inventados.
 */

test.describe.configure({ timeout: 360_000 });

const email = ownWorkspace('wa-mark-all-read');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Las capturas de los aspectos: en CI quedan en el artefacto e2e-results (para mirarlas), en local en test-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const shotPath = (testInfo: TestInfo, name: string) => (SHOTS ? path.join(SHOTS, name) : testInfo.outputPath(name));

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Lines: una persona nueva con los datos de ejemplo (su propio workspace). */
async function newLinesPerson(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const who = `lines-all-read-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: who, url: baseURL }]);
  await ctx.request.get('/api/groups/numbers');
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [who]);
  // Una cuenta nueva ve el tour de Lines la primera vez que abre la bandeja (lib/tours): acá no se prueba eso.
  expect((await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } })).ok()).toBe(true);
  return ctx;
}

test('Lines: marcar todo como leído en No leídos, deshacer y los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const ctx = await newLinesPerson(browser, baseURL!);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
    const numbers = ((await (await ctx.request.get('/api/groups/numbers')).json()) as { numbers: Array<{ id: string }> }).numbers;
    expect(numbers.length).toBeGreaterThan(0);
    const marks = numbers.map(() => '?').join(',');
    const numberIds = numbers.map((n) => n.id);
    // Un punto de partida fijo: todo leído, y tres chats abiertos de la bandeja sin leer.
    await sql(`UPDATE groups_chats SET unread_count = 0, marked_unread = 0 WHERE number_id IN (${marks})`, numberIds);
    const some = (
      await sql(
        `SELECT id FROM groups_chats WHERE number_id IN (${marks}) AND status = 'open' AND archived_at IS NULL AND hidden_at IS NULL AND snoozed_until IS NULL ORDER BY id LIMIT 3`,
        numberIds,
      )
    ).map((r) => String(r.id));
    expect(some).toHaveLength(3);
    expect((await ctx.request.post('/api/groups/chats/bulk', { data: { ids: some, action: 'unread' } })).ok()).toBe(true);
    const unreadOf = async () =>
      (await sql(`SELECT id FROM groups_chats WHERE number_id IN (${marks}) AND (unread_count > 0 OR marked_unread = 1)`, numberIds)).map((r) => String(r.id)).sort();
    const before = await unreadOf();
    expect(before).toEqual([...some].sort());

    const unreadTab = page.getByTestId('lines-tab-unread');
    const openUnread = async () => {
      await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
      // Los filtros duran lo que la pestaña del navegador: se prende solo si no quedó prendido.
      if ((await unreadTab.getAttribute('aria-selected')) !== 'true') await unreadTab.click();
      await expect(unreadTab).toHaveAttribute('aria-selected', 'true');
    };
    await page.setViewportSize({ width: 1280, height: 900 });
    await openUnread();
    const bar = page.getByTestId('mark-all-read-bar');
    const button = page.getByTestId('mark-all-read');
    await expect(button).toBeVisible({ timeout: 30_000 });

    // Marcar todo: la acción en masa, todos leídos y el botón se va.
    const bulk = page.waitForResponse((r) => r.url().includes('/api/groups/chats/bulk') && r.request().method() === 'POST');
    await button.click();
    expect((await bulk).ok()).toBe(true);
    await expect.poll(unreadOf, { timeout: 30_000 }).toEqual([]);
    await expect(bar).toBeHidden({ timeout: 30_000 });

    // Deshacer: vuelven a quedar sin leer y vuelve el botón.
    await page.getByTestId('toast-action').click();
    await expect.poll(unreadOf, { timeout: 30_000 }).toEqual(before);
    await expect(button).toBeVisible({ timeout: 30_000 });

    try {
      for (const [i, look] of LOOKS.entries()) {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        for (const [j, width] of [1280, 390].entries()) {
          const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
          await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
            await openUnread();
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await expect(button).toBeInViewport({ ratio: 1, timeout: 30_000 });
            expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
            await page.screenshot({ path: shotPath(testInfo, `lines-mark-all-read-${look}-${theme}-${width}.png`) });
          });
        }
      }
    } finally {
      await ctx.request.put('/api/profile/look', { data: { look: 'current' } });
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('Inbox: marcar todo como leído en No leídos, deshacer y los cinco aspectos', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const accountId = String(acc.id);

  // Tres chats con un mensaje recibido cada uno: quedan sin leer.
  const at = Date.now() - 10 * 60_000;
  const hook = await request.post(`/api/inbox/webhook/${accountId}/${acc.webhook_secret}`, {
    data: {
      events: [0, 1, 2].map((i) => {
        const who = phone();
        return { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: `Leer ${i} ${uid()}`, providerMessageId: `mar-${uid()}`, body: `Hola ${uid()}`, timestamp: new Date(at + i * 60_000).toISOString() };
      }),
    },
  });
  expect(hook.ok(), await hook.text()).toBe(true);
  const unreadOf = async () => (await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND unread > 0', [accountId])).map((r) => String(r.id)).sort();
  await expect.poll(async () => (await unreadOf()).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
  const before = await unreadOf();

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/app/inbox/v/unread', { waitUntil: 'networkidle' });
  const bar = page.getByTestId('mark-all-read-bar');
  const button = page.getByTestId('mark-all-read');
  await expect(button).toBeVisible({ timeout: 30_000 });

  const bulk = page.waitForResponse((r) => r.url().endsWith('/api/inbox/threads') && r.request().method() === 'POST');
  await button.click();
  expect((await bulk).ok()).toBe(true);
  await expect.poll(unreadOf, { timeout: 30_000 }).toEqual([]);
  await expect(bar).toBeHidden({ timeout: 30_000 });

  await page.getByTestId('toast-action').click();
  await expect.poll(unreadOf, { timeout: 30_000 }).toEqual(before);
  await expect(button).toBeVisible({ timeout: 30_000 });

  try {
    for (const [i, look] of LOOKS.entries()) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/inbox/v/unread', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(button).toBeInViewport({ ratio: 1, timeout: 30_000 });
          expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: shotPath(testInfo, `inbox-mark-all-read-${look}-${theme}-${width}.png`) });
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  expect(errors).toEqual([]);
});
