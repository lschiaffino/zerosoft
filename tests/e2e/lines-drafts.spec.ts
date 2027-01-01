import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Lines, la vista Borradores (/app/lines/drafts; la contraparte de Borradores de Inbox): lo escrito en un chat sin
 * mandar aparece en la lista con su chat, abrirlo deja el texto en el campo, descartarlo lo saca (con Deshacer) y
 * mandarlo también. Sin borradores, el estado vacío. La entrada de la barra lateral queda marcada. En los cinco
 * aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Con los datos de ejemplo; todo por testid, rol o
 * href; textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function newPerson(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const email = `lines-drafts-${uid()}@darwin-e2e.io`;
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

type Chat = { id: string; name: string };

/** Escribe en el chat sin mandar y espera a que el borrador quede guardado (lo que la vista lee). */
async function writeDraft(page: Page, chat: Chat, text: string) {
  await page.goto(`/en/app/lines/inbox/${chat.id}`, { waitUntil: 'networkidle' });
  const composer = page.getByLabel('WhatsApp', { exact: true });
  // El chat ya está vivo (hidratado): con el campo vacío, Enviar deja lugar al micrófono, que se decide en el
  // navegador. Escribir antes deja el texto en la página sin que el chat lo tome.
  await expect(page.getByTestId('composer-send')).toHaveCount(0);
  await composer.fill(text);
  await expect(page.getByTestId('composer-send')).toBeEnabled();
  await expect
    .poll(() => page.evaluate((id) => Object.keys(localStorage).some((k) => k.startsWith('gr-draft:') && k.endsWith(`:${id}`) && localStorage.getItem(k)), chat.id))
    .toBe(true);
}

test('Lines, borradores: lista, abrir, descartar con deshacer, mandar y vacío, en los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const ctx = await newPerson(browser, baseURL!);
  let page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
    const chats = ((await (await ctx.request.get('/api/groups/chats?limit=100')).json()) as { rows: Chat[] }).rows.filter((c) => c.name);
    expect(chats.length).toBeGreaterThan(2);
    const [a, b] = chats;

    // Sin borradores: el estado vacío y la entrada de la barra lateral marcada.
    await page.goto('/en/app/lines/drafts', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('lines-drafts-page').locator('.ui-empty')).toBeVisible();
    await expect(page.getByTestId('lines-draft')).toHaveCount(0);
    await expect(page.locator('a[href$="/app/lines/drafts"][aria-current="page"]').first()).toBeVisible();

    const textA = `Te confirmo mañana ${uid()}`;
    await writeDraft(page, a, textA);
    await writeDraft(page, b, `Gracias, lo reviso ${uid()}`);

    // Cerrar la pestaña no los pierde, como en WhatsApp Web: en una pestaña nueva el chat tiene el texto en el campo.
    await page.close();
    page = await ctx.newPage();
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(`/en/app/lines/inbox/${a.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByLabel('WhatsApp', { exact: true })).toHaveValue(textA);
    const items = page.getByTestId('lines-draft');

    // Desde la barra lateral: los dos, cada uno con su chat.
    await page.locator('a[href$="/app/lines/drafts"]').first().click();
    await expect(page).toHaveURL(/\/app\/lines\/drafts$/);
    await expect(items).toHaveCount(2);
    await expect(page.locator(`[data-testid="lines-draft"][data-chat="${a.id}"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="lines-draft"][data-chat="${b.id}"]`)).toBeVisible();

    // En los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
    for (const [i, look] of LOOKS.entries()) {
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/lines/drafts', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(items).toHaveCount(2);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`lines-drafts-${look}-${theme}-${width}.png`) });
        });
      }
    }
    expect((await ctx.request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
    await ctx.addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/drafts', { waitUntil: 'networkidle' });

    // Descartar saca el borrador; Deshacer lo devuelve.
    const rowB = page.locator(`[data-testid="lines-draft"][data-chat="${b.id}"]`);
    await rowB.getByTestId('lines-draft-discard').click();
    await expect(items).toHaveCount(1);
    await page.locator('.ui-toast-action').click();
    await expect(items).toHaveCount(2);
    await rowB.getByTestId('lines-draft-discard').click();
    await expect(items).toHaveCount(1);

    // Abrir el que queda: el texto está en el campo. Mandarlo lo saca de la lista y queda vacía.
    await page.locator(`[data-testid="lines-draft"][data-chat="${a.id}"]`).getByTestId('lines-draft-open').click();
    await expect(page).toHaveURL(new RegExp(`/app/lines/inbox/${a.id}`));
    const composer = page.getByLabel('WhatsApp', { exact: true });
    await expect(composer).not.toHaveValue('');
    await expect(page.getByTestId('composer-send')).toBeEnabled();
    await composer.press('Enter');
    await expect(composer).toHaveValue('');
    await page.goto('/en/app/lines/drafts', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('lines-drafts-page').locator('.ui-empty')).toBeVisible();
    await expect(items).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
