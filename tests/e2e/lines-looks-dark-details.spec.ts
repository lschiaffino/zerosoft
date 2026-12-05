import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Info del chat 1:1 en Lines con un nombre largo: el botón "Bloquear a <nombre>" se salía del panel (el texto quedaba
 * cortado contra el borde, sin "…", y a 390 pasaba el ancho de la pantalla). Ahora entra en el panel y termina en "…",
 * con el texto entero en el title. En Actual, Clásico y Líquido, en oscuro, a 1280 y a 390; sin scroll lateral.
 * Cuenta propia: el aspecto se cambia en la cuenta y no toca al resto. Nombres y números inventados.
 */

test.describe.configure({ timeout: 420_000 });

ownWorkspace('lines-looks-dark-details');

const uid = () => Math.random().toString(36).slice(2, 8);
const LONG = 'Bartolomeo Fernández de la Cuesta y Montenegro Villalobos';

async function chatId(page: Page): Promise<string> {
  const request = page.request;
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Detalles ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const from = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}5`;
  const jid = `${from}@s.whatsapp.net`;
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: from, senderName: `${LONG} ${uid()}`, providerMessageId: `ld-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  try {
    const { rows } = await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [numberId, jid] });
    return String(rows[0].id);
  } finally {
    db.close();
  }
}

test('Lines: "Bloquear a <nombre largo>" entra en el panel de info y termina en "…", en cada aspecto, oscuro, 1280 y 390', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const baseURL = test.info().project.use.baseURL as string;
  const id = await chatId(page);
  await page.context().addCookies([{ name: 'zs_theme', value: 'dark', url: baseURL }]);
  const problems: string[] = [];
  try {
    for (const look of ['current', 'classic', 'liquid'] as const) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const width of [1280, 390] as const) {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
        const tag = `${look}/${width}`;
        await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        const head = page.locator('.wa-head-avatar');
        await expect(head).toBeVisible({ timeout: 45_000 });
        if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
        await expect(head).toHaveAttribute('aria-expanded', 'true');
        const block = page.locator('.gr-details').getByTestId('chat-block');
        await block.scrollIntoViewIfNeeded();
        await expect(block).toBeVisible();
        await expect(block).toHaveAttribute('title', new RegExp(LONG));
        const fit = await block.evaluate((el) => {
          const panel = (el.closest('.gr-details') as HTMLElement).getBoundingClientRect();
          const box = el.getBoundingClientRect();
          const text = el.querySelector('span') as HTMLElement;
          return {
            inside: box.right <= panel.right + 1 && box.right <= window.innerWidth + 1,
            ellipsis: getComputedStyle(text).textOverflow === 'ellipsis' && text.scrollWidth > text.clientWidth,
          };
        });
        if (!fit.inside || !fit.ellipsis) problems.push(`${tag} ${JSON.stringify(fit)}`);
        const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (side > 0) problems.push(`${tag} side scroll ${side}`);
        // Sigue siendo el botón: pide confirmar y Esc lo cancela.
        await block.click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(block).not.toHaveAttribute('data-blocked', 'true');
      }
    }
    expect(problems, problems.join('\n')).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
