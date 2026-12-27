import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Lines, la vista Enviados (/app/lines/sent; la contraparte de Enviados de Inbox): los chats donde escribiste, del
 * último mensaje tuyo al más viejo, con lo que mandaste y Espera respuesta mientras el contacto no contestó. La entrada
 * de la barra lateral queda marcada y abrir uno lleva al chat. En los cinco aspectos, claro y oscuro, a 1280 y a 390,
 * sin scroll de costado. Con los datos de ejemplo; todo por testid, rol o href; textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function newPerson(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const email = `lines-sent-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await ctx.request.get('/api/groups/numbers');
  const db = e2eDb();
  try {
    await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", args: [email] });
  } finally {
    db.close();
  }
  return ctx;
}

type Chat = { id: string; name: string; kind: string };

test('Lines, enviados: tus chats por tu último mensaje, espera respuesta, abrir, en los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const ctx = await newPerson(browser, baseURL!);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
    const chats = ((await (await ctx.request.get('/api/groups/chats?limit=100')).json()) as { rows: Chat[] }).rows.filter((c) => c.name && c.kind === 'dm');
    expect(chats.length).toBeGreaterThan(1);
    const [a, b] = chats;
    for (const chat of [a, b]) {
      const sent = await ctx.request.post(`/api/groups/chats/${chat.id}/messages`, { data: { body: `Te paso el presupuesto ${uid()}` } });
      expect(sent.ok(), await sent.text()).toBe(true);
    }

    const items = page.getByTestId('lines-sent');
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    await page.locator('a[href$="/app/lines/sent"]').first().click();
    await expect(page).toHaveURL(/\/app\/lines\/sent$/);
    await expect(page.locator('a[href$="/app/lines/sent"][aria-current="page"]').first()).toBeVisible();
    // El último al que escribiste, primero; los dos esperan respuesta.
    await expect(items.nth(0)).toHaveAttribute('data-chat', b.id);
    await expect(items.nth(1)).toHaveAttribute('data-chat', a.id);
    await expect(items.nth(0).getByTestId('lines-sent-awaiting')).toBeVisible();
    await expect(items.nth(1).getByTestId('lines-sent-awaiting')).toBeVisible();

    // En los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
    for (const look of LOOKS) {
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const width of [1280, 390]) {
        for (const theme of ['light', 'dark'] as const) {
          await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
            await page.goto('/en/app/lines/sent', { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await expect(items.nth(1)).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
            await page.screenshot({ path: testInfo.outputPath(`lines-sent-${look}-${theme}-${width}.png`) });
          });
        }
      }
    }
    expect((await ctx.request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);

    // Abrir uno lleva al chat.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/sent', { waitUntil: 'networkidle' });
    await items.nth(0).getByTestId('lines-sent-open').click();
    await expect(page).toHaveURL(new RegExp(`/app/lines/inbox/${b.id}$`));
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
