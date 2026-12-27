import path from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Llegar a cero en Lines (components/groups/wa/LinesZeroDialog.tsx), como el de Inbox: el botón aparece al elegir chats (en su
 * propia fila, sin achicar el buscador), cuenta los chats de la lista más viejos que el corte (los fijados quedan), los archiva de una vez y el aviso trae
 * Deshacer. Esc y un clic afuera cierran sin archivar. En los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll
 * de costado. Una persona nueva con los datos de ejemplo (su propio workspace). Por testid y por la base.
 */

test.describe.configure({ timeout: 360_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const shotPath = (testInfo: TestInfo, name: string) => (SHOTS ? path.join(SHOTS, name) : testInfo.outputPath(name));
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function newLinesPerson(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const who = `lines-zero-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: who, url: baseURL }]);
  await ctx.request.get('/api/groups/numbers');
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [who]);
  expect((await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } })).ok()).toBe(true);
  return ctx;
}

test('Lines: llegar a cero archiva lo viejo de la lista, deja los fijados, deshace y se ve en los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const ctx = await newLinesPerson(browser, baseURL!);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // Que la recarga en caliente de otro worktree no recargue la página en local.
  await page.route('**/_next/webpack-hmr', (r) => r.abort());
  try {
    expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
    const numbers = ((await (await ctx.request.get('/api/groups/numbers')).json()) as { numbers: Array<{ id: string }> }).numbers;
    expect(numbers.length).toBeGreaterThan(0);
    const marks = numbers.map(() => '?').join(',');
    const numberIds = numbers.map((n) => n.id);
    // Punto de partida: todo con actividad de recién y nada fijado; dos chats de hace diez días, uno de ellos fijado.
    const now = new Date().toISOString();
    await sql(`UPDATE groups_chats SET last_message_at = ?, pinned_at = NULL WHERE number_id IN (${marks})`, [now, ...numberIds]);
    const [oldChat, pinnedChat] = (
      await sql(
        `SELECT id FROM groups_chats WHERE number_id IN (${marks}) AND status = 'open' AND archived_at IS NULL AND hidden_at IS NULL AND snoozed_until IS NULL ORDER BY id LIMIT 2`,
        numberIds,
      )
    ).map((r) => String(r.id));
    expect(pinnedChat).toBeTruthy();
    const tenDays = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await sql('UPDATE groups_chats SET last_message_at = ? WHERE id IN (?, ?)', [tenDays, oldChat, pinnedChat]);
    await sql('UPDATE groups_chats SET pinned_at = ? WHERE id = ?', [now, pinnedChat]);
    const archivedAt = async (id: string) => (await sql('SELECT archived_at FROM groups_chats WHERE id = ?', [id]))[0]?.archived_at ?? null;

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    const button = page.getByTestId('lines-zero-button');
    const selectMode = page.getByTestId('lines-select-mode');
    // Sin elegir chats no está (el buscador entra entero); al elegir, aparece en su fila.
    await expect(selectMode).toBeVisible({ timeout: 60_000 });
    await expect(button).toHaveCount(0);
    await selectMode.click();
    await expect(button).toBeVisible();
    const dialog = page.getByTestId('lines-zero-dialog');
    const count = page.getByTestId('lines-zero-count');

    // Esc cierra sin archivar.
    await button.click();
    await expect(dialog).toBeVisible();
    // La primera vez la lista entera se pide de cero (con next dev, la ruta además compila).
    await expect(count).toHaveAttribute('data-n', '1', { timeout: 90_000 });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await archivedAt(oldChat)).toBeNull();

    // Con "todos" entran más (el resto de la bandeja), con "más de un mes" ninguno; el fijado nunca.
    // (Si el Esc también dejó de elegir chats, se vuelve a elegir.)
    if ((await selectMode.getAttribute('aria-pressed')) !== 'true') await selectMode.click();
    await button.click();
    await expect(count).toHaveAttribute('data-n', '1', { timeout: 30_000 });
    await page.getByTestId('lines-zero-age-month').check();
    await expect(count).toHaveAttribute('data-n', '0');
    await expect(page.getByTestId('lines-zero-confirm')).toBeDisabled();
    await page.getByTestId('lines-zero-age-all').check();
    await expect.poll(async () => Number(await count.getAttribute('data-n'))).toBeGreaterThan(1);
    await page.getByTestId('lines-zero-age-week').check();
    await expect(count).toHaveAttribute('data-n', '1');

    // Archivar: la acción en masa, el chat viejo queda archivado y el fijado no.
    const bulk = page.waitForResponse((r) => r.url().includes('/api/groups/chats/bulk') && r.request().method() === 'POST');
    await page.getByTestId('lines-zero-confirm').click();
    expect((await bulk).ok()).toBe(true);
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => archivedAt(oldChat), { timeout: 30_000 }).not.toBeNull();
    expect(await archivedAt(pinnedChat)).toBeNull();
    await expect(page.locator(`[data-chat-list] [data-chat-id="${oldChat}"]`)).toHaveCount(0);

    // Deshacer: vuelve a la bandeja.
    await page.getByTestId('toast-action').click();
    await expect.poll(() => archivedAt(oldChat), { timeout: 30_000 }).toBeNull();

    try {
      for (const [i, look] of LOOKS.entries()) {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        for (const [j, width] of [1280, 390].entries()) {
          const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
          await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
            await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await selectMode.click();
            await expect(button).toBeInViewport({ ratio: 1, timeout: 60_000 });
            expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
            await button.click();
            await expect(count).toHaveAttribute('data-n', '1', { timeout: 30_000 });
            // Hover estable: pasar por una opción no mueve la de abajo (medido con el diálogo quieto, ya entrado).
            await page.locator('dialog.ui-modal[open]').evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
            const ages = page.locator('.wa-zero-age');
            const before = (await ages.last().boundingBox())!;
            await ages.first().hover();
            expect((await ages.last().boundingBox())!.y).toBeCloseTo(before.y, 0);
            expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
            await page.screenshot({ path: shotPath(testInfo, `lines-zero-${look}-${theme}-${width}.png`), animations: 'disabled' });
            // Un clic afuera (en el telón) cierra, como Esc.
            await page.mouse.click(4, 4);
            await expect(dialog).toHaveCount(0);
          });
        }
      }
    } finally {
      await ctx.request.put('/api/profile/look', { data: { look: 'current' } });
    }
    expect(await archivedAt(oldChat)).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
