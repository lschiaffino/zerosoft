import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Lines, mensajes destacados de todos los chats ("Mensajes destacados" de WhatsApp Web): la estrella junto al buscador
 * abre la lista, lo más nuevo primero, con un filtro; un clic abre el chat en ese mensaje; la estrella de cada fila le
 * quita el destacado; Esc cierra; sin destacados, el estado vacío. En los cinco aspectos, claro y oscuro, a 1280 y a
 * 390, sin scroll de costado. Con los datos de ejemplo; todo por testid, rol o atributo. La consulta (acceso por
 * línea, máscara de teléfonos) la prueba tests/unit/wa-starred-all.test.ts.
 */

test.describe.configure({ timeout: 360_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function newPerson(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const email = `lines-starred-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await ctx.request.get('/api/groups/numbers');
  const db = e2eDb();
  try {
    await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", args: [email] });
  } finally {
    db.close();
  }
  // Una cuenta nueva ve el tour de Lines la primera vez que abre la bandeja (lib/tours): acá no se prueba eso.
  expect((await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } })).ok()).toBe(true);
  return ctx;
}

test('Lines, mensajes destacados: la lista, el filtro, abrir en el mensaje, quitar, Esc, vacío y los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const ctx = await newPerson(browser, baseURL!);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
    const numbers = ((await (await ctx.request.get('/api/groups/numbers')).json()) as { numbers: Array<{ id: string }> }).numbers;
    // Dos mensajes con texto de dos chats distintos (el más nuevo de cada uno).
    const db = e2eDb();
    let picks: Array<{ id: string; chat_id: string; body: string; created_at: string }> = [];
    try {
      const rows = (
        await db.execute({
          sql: `SELECT id, chat_id, body, created_at FROM groups_messages WHERE number_id = ? AND direction IN ('in', 'out') AND deleted_at IS NULL AND length(body) > 8 ORDER BY created_at DESC`,
          args: [numbers[0].id],
        })
      ).rows as unknown as Array<{ id: string; chat_id: string; body: string; created_at: string }>;
      for (const r of rows) if (!picks.some((p) => p.chat_id === r.chat_id) && picks.length < 2) picks.push(r);
    } finally {
      db.close();
    }
    expect(picks).toHaveLength(2);
    picks = picks.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const star = async (id: string, on: boolean) => expect((await ctx.request.post(`/api/groups/messages/${id}`, { data: { action: on ? 'star' : 'unstar' } })).ok()).toBe(true);
    for (const p of picks) await star(p.id, true);
    // La API, antes de la pantalla: los dos, lo más nuevo primero.
    const api = (await (await ctx.request.get('/api/groups/starred', { timeout: 120_000 })).json()) as { items: Array<{ id: string }> };
    expect(api.items.map((i) => i.id)).toEqual(picks.map((p) => p.id));

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    const dialog = page.getByRole('dialog');
    const items = dialog.getByTestId('starred-all-item');
    await page.getByTestId('starred-all-button').click();
    await expect(dialog).toBeVisible();
    await expect(items).toHaveCount(2);
    // Lo más nuevo primero.
    await expect(items.nth(0)).toHaveAttribute('data-id', picks[0].id);
    await expect(items.nth(1)).toHaveAttribute('data-id', picks[1].id);

    // El filtro: algo que no está en ninguno deja el aviso; vaciarlo vuelve a mostrar los dos.
    await dialog.getByTestId('starred-all-search').fill(`zz${uid()}zz`);
    await expect(dialog.getByTestId('starred-all-nomatch')).toBeVisible();
    await dialog.getByTestId('starred-all-search').fill('');
    await expect(items).toHaveCount(2);

    // Esc cierra.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Abrir el segundo: el chat abre en ese mensaje, marcado.
    await page.getByTestId('starred-all-button').click();
    await expect(items).toHaveCount(2);
    await items.nth(1).getByTestId('starred-all-open').click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/app/lines/inbox/${picks[1].chat_id}`));
    const target = page.locator(`#m-${picks[1].id}`);
    await expect(target).toBeVisible();
    await expect(target).toBeInViewport();
    await expect(target).toHaveClass(/is-target/);

    // Con ese chat abierto, el otro destacado abre el otro chat.
    await page.getByTestId('starred-all-button').click();
    await items.nth(0).getByTestId('starred-all-open').click();
    await expect(page).toHaveURL(new RegExp(`/app/lines/inbox/${picks[0].chat_id}`));
    await expect(page.locator(`#m-${picks[0].id}`)).toBeInViewport();

    // Quitar el destacado desde la lista: sale de la lista y queda así después de recargar.
    await page.getByTestId('starred-all-button').click();
    await expect(items).toHaveCount(2);
    const unstarred = page.waitForResponse((r) => r.url().includes(`/api/groups/messages/${picks[1].id}`) && r.request().method() === 'POST');
    await items.nth(1).getByTestId('starred-all-unstar').click();
    expect((await unstarred).ok()).toBe(true);
    await expect(items).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('starred-all-button').click();
    await expect(items).toHaveCount(1);
    await page.keyboard.press('Escape');

    // Sin destacados: el estado vacío.
    await star(picks[0].id, false);
    await page.getByTestId('starred-all-button').click();
    await expect(dialog.getByTestId('starred-all-empty')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    for (const p of picks) await star(p.id, true);

    // El botón y la lista en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
    for (const [i, look] of LOOKS.entries()) {
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const button = page.getByTestId('starred-all-button');
          await expect(button).toBeVisible();
          await expect(button).toBeInViewport();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`lines-starred-list-${look}-${theme}-${width}.png`) });
          await button.click();
          await expect(dialog).toBeVisible();
          await expect(items).toHaveCount(2);
          await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)));
          expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`lines-starred-dialog-${look}-${theme}-${width}.png`) });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        });
      }
    }
    expect((await ctx.request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
