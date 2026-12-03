import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox con dos números de WhatsApp (el WhatsApp falso): la lista es de todos, con los últimos dígitos del número en
 * cada chat, o de uno solo, elegido arriba de la lista como la línea en Lines. La elección queda al recargar y el chat
 * nuevo sale de ese número. A 1280 y a 390 (donde el chat nuevo se abre desde el botón de la lista), sin scroll
 * lateral. Cada test con su propia persona; los números se inventan en la base (el falso da el mismo a los dos).
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `wnl-${uid()}@${uid()}.wnl-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Numbers', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage() };
}

async function waitConnected(ctx: BrowserContext, query = '') {
  await expect
    .poll(async () => ((await (await ctx.request.get(`/api/inbox/whatsapp${query}`)).json()) as { state: { status: string } }).state.status, { timeout: 15_000 })
    .toBe('connected');
}

/** Dos números vinculados, con teléfonos distintos y su webhook; cada uno recibe un chat. */
async function twoNumbers(ctx: BrowserContext) {
  expect((await ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await waitConnected(ctx);
  const add = await ctx.request.post('/api/inbox/whatsapp?add=1', waLinkIp());
  expect(add.ok(), await add.text()).toBe(true);
  const second = ((await add.json()) as { account: { id: string } }).account.id;
  await waitConnected(ctx, `?account=${second}`);
  const accs = ((await (await ctx.request.get('/api/inbox/accounts')).json()) as { accounts: Array<{ id: string; kind: string }> }).accounts.filter((a) => a.kind === 'whatsapp');
  expect(accs.map((a) => a.id)).toContain(second);
  const tails = ['1111', '2222'];
  const db = e2eDb();
  const hooks: string[] = [];
  try {
    for (const [i, a] of accs.entries()) {
      await db.execute({ sql: 'UPDATE inbox_accounts SET address = ? WHERE id = ?', args: [`1555000${tails[i]}`, a.id] });
      const [row] = (await db.execute({ sql: 'SELECT webhook_secret FROM inbox_accounts WHERE id = ?', args: [a.id] })).rows;
      hooks.push(`/api/inbox/webhook/${a.id}/${String(row.webhook_secret)}`);
    }
  } finally {
    db.close();
  }
  const names = [`Uno ${uid()}`, `Dos ${uid()}`];
  for (const [i, hook] of hooks.entries()) {
    const p = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
    const res = await ctx.request.post(hook, {
      data: { events: [{ type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: names[i], providerMessageId: `wnl-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
    });
    expect(res.ok(), await res.text()).toBe(true);
  }
  return { ids: accs.map((a) => a.id), tails, names };
}

for (const width of [1280, 390]) {
  test(`Inbox: la lista de todos los números o de uno (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    try {
      const { ids, tails, names } = await twoNumbers(ctx);
      await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
      const rowOf = (name: string) => page.locator('.ib-item', { hasText: name });

      // Todos: cada chat dice de qué número es.
      await expect(rowOf(names[0]).getByTestId('inbox-row-number')).toContainText(tails[0]);
      await expect(rowOf(names[1]).getByTestId('inbox-row-number')).toContainText(tails[1]);

      // Uno: solo sus chats, sin la marca (ya se sabe de qué número son).
      const filter = page.getByTestId('inbox-number-filter');
      await filter.click();
      await page.getByRole('listbox').getByRole('option', { name: new RegExp(tails[1]) }).click();
      await expect(rowOf(names[0])).toHaveCount(0);
      await expect(rowOf(names[1])).toBeVisible();
      await expect(page.getByTestId('inbox-row-number')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

      // Queda al recargar, y el chat nuevo sale de ese número.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(rowOf(names[1])).toBeVisible();
      await expect(rowOf(names[0])).toHaveCount(0);
      await page.getByTestId(width < 500 ? 'ib-compose' : 'side-new').click();
      const panel = page.getByRole('dialog', { name: 'New chat' });
      await expect(panel.getByTestId('inbox-nc-account')).toHaveValue(ids[1]);
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();

      // El menú cierra con Esc sin cambiar nada; "Todos" vuelve a mostrar los dos.
      await filter.click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toBeHidden();
      await expect(rowOf(names[0])).toHaveCount(0);
      await filter.click();
      // La primera opción del menú es "Todos" (a 390 también está el <select> de vistas: se busca dentro del menú).
      await page.getByRole('listbox').getByRole('option').first().click();
      await expect(rowOf(names[0])).toBeVisible();
      await expect(rowOf(names[1])).toBeVisible();
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}
