import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lines e Inbox en los cinco aspectos (Actual, Líneas, Clásico, Líquido, Retro), en claro y en oscuro, a 1280 y a 390:
 * - el buscador de chats se lee entero (#904; Retro usa Tahoma/Verdana, más ancha);
 * - en Inbox con tres números de WhatsApp, el selector de número entra en su lugar y su menú cierra con Esc;
 * - nada da scroll lateral.
 * Una sola persona (equipo) con una línea falsa en Lines y tres números falsos en Inbox. Nombres y números inventados.
 */

test.describe.configure({ timeout: 600_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const THEMES = ['light', 'dark'] as const;
const WIDTHS = [1280, 390] as const;

async function waitConnected(ctx: BrowserContext, query = '') {
  await expect
    .poll(async () => ((await (await ctx.request.get(`/api/inbox/whatsapp${query}`)).json()) as { state: { status: string } }).state.status, { timeout: 30_000 })
    .toBe('connected');
}

/** Tres números en Inbox, cada uno con un chat de nombre largo. */
async function inboxNumbers(ctx: BrowserContext) {
  expect((await ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await waitConnected(ctx);
  for (let i = 0; i < 2; i++) {
    const add = await ctx.request.post('/api/inbox/whatsapp?add=1', waLinkIp());
    expect(add.ok(), await add.text()).toBe(true);
    await waitConnected(ctx, `?account=${((await add.json()) as { account: { id: string } }).account.id}`);
  }
  const accs = ((await (await ctx.request.get('/api/inbox/accounts')).json()) as { accounts: Array<{ id: string; kind: string }> }).accounts.filter((a) => a.kind === 'whatsapp');
  expect(accs).toHaveLength(3);
  const db = e2eDb();
  try {
    for (const [i, a] of accs.entries()) {
      await db.execute({ sql: 'UPDATE inbox_accounts SET address = ? WHERE id = ?', args: [`1555000${i + 1}${i + 1}${i + 1}${i + 1}`, a.id] });
      const [row] = (await db.execute({ sql: 'SELECT webhook_secret FROM inbox_accounts WHERE id = ?', args: [a.id] })).rows;
      const p = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
      const res = await ctx.request.post(`/api/inbox/webhook/${a.id}/${String(row.webhook_secret)}`, {
        data: { events: [{ type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: `Bartolomeo Fernández de la Cuesta ${uid()}`, providerMessageId: `lil-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
      });
      expect(res.ok(), await res.text()).toBe(true);
    }
  } finally {
    db.close();
  }
}

/** Una línea falsa en Lines con un chat. */
async function linesChat(ctx: BrowserContext) {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Ventas ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await ctx.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await ctx.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await ctx.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const from = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}5`;
  const res = await ctx.request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: `${from}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: from, senderName: `Bartolomeo Fernández de la Cuesta ${uid()}`, providerMessageId: `lil-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

/** El texto de ayuda del buscador entra en la caja (ancho del texto con la fuente del campo contra el lugar sin relleno ni borde). */
async function placeholderFits(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const field = el as HTMLInputElement;
    const cs = getComputedStyle(field);
    const probe = document.createElement('span');
    probe.textContent = field.placeholder;
    probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${cs.font};letter-spacing:${cs.letterSpacing}`;
    document.body.appendChild(probe);
    const text = probe.getBoundingClientRect().width;
    probe.remove();
    const px = (v: string) => parseFloat(v) || 0;
    const room = field.getBoundingClientRect().width - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth);
    return { ok: field.placeholder.length > 0 && text <= room + 1, text: Math.round(text), room: Math.round(room) };
  });
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('Lines e Inbox: buscador, selector de número y sin scroll lateral en cada aspecto, claro y oscuro, 1280 y 390', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL });
  try {
    await ctx.addCookies([{ name: 'zs_e2e_as', value: `lil-${uid()}@${uid()}.lil-e2e.test`, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Looks', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    await linesChat(ctx);
    await inboxNumbers(ctx);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    const problems: string[] = [];

    for (const look of LOOKS) {
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of THEMES) {
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
          const tag = `${look}/${theme}/${width}`;

          await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          const linesSearch = '[data-tour="lines-search"] input[type="search"]';
          await expect(page.locator(linesSearch)).toBeVisible({ timeout: 30_000 });
          const lf = await placeholderFits(page, linesSearch);
          if (!lf.ok) problems.push(`${tag} Lines search ${lf.text}>${lf.room}`);
          if ((await sideScroll(page)) > 0) problems.push(`${tag} Lines side scroll`);

          await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('.ib-item').first()).toBeVisible({ timeout: 30_000 });
          const inf = await placeholderFits(page, '#ib-search');
          if (!inf.ok) problems.push(`${tag} Inbox search ${inf.text}>${inf.room}`);
          const filter = page.getByTestId('inbox-number-filter');
          await expect(filter).toBeVisible();
          const fit = await filter.evaluate((el) => {
            const box = el.getBoundingClientRect();
            const pane = (el.closest('.ib-list-pane') ?? document.body).getBoundingClientRect();
            const value = el.querySelector('.zs-msel-value') as HTMLElement | null;
            return { inside: box.left >= pane.left - 1 && box.right <= pane.right + 1, clipped: !!value && value.scrollWidth > value.clientWidth + 1 };
          });
          if (!fit.inside || fit.clipped) problems.push(`${tag} Inbox number filter ${JSON.stringify(fit)}`);
          await filter.click();
          const list = page.getByRole('listbox');
          await expect(list).toBeVisible();
          await expect(list.getByRole('option')).toHaveCount(4);
          await page.keyboard.press('Escape');
          await expect(list).toBeHidden();
          if ((await sideScroll(page)) > 0) problems.push(`${tag} Inbox side scroll`);
        }
      }
    }
    expect(problems, problems.join('\n')).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
