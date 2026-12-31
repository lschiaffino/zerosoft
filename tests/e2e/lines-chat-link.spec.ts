import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Lines, link y código QR para chatear con una línea (el link corto de WhatsApp Business): en Ajustes › Respuestas
 * rápidas cada línea con número abre un diálogo con su wa.me, un mensaje opcional que ya aparece escrito (queda en el
 * dispositivo), copiar, el QR para descargar y Esc que cierra. En los cinco aspectos, claro y oscuro, a 1280 y a 390,
 * sin scroll de costado. Con los datos de ejemplo; todo por testid, rol o atributo; textos inventados. El armado del
 * link lo prueba tests/unit/wa-chat-link.test.ts.
 */

test.describe.configure({ timeout: 360_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function newPerson(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const email = `lines-chatlink-${uid()}@darwin-e2e.io`;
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

test('Lines, link y QR para chatear: el link, el mensaje escrito, copiar, el QR, Esc y los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const ctx = await newPerson(browser, baseURL!);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL! });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
    const numbers = ((await (await ctx.request.get('/api/groups/numbers')).json()) as { numbers: Array<{ id: string; phone: string }> }).numbers;
    const target = numbers.find((n) => n.phone.replace(/\D/g, '').length >= 7)!;
    expect(target).toBeTruthy();
    const digits = target.phone.replace(/\D/g, '');

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/settings?tab=quick', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('chat-link');
    const row = panel.locator(`[data-testid="chat-link-line"][data-line="${target.id}"]`);
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeVisible();

    const dialog = page.getByRole('dialog');
    await row.getByTestId('chat-link-open').click();
    await expect(dialog).toBeVisible();
    const url = dialog.getByTestId('chat-link-url');
    await expect(url).toHaveValue(`https://wa.me/${digits}`);
    await expect(dialog.getByTestId('chat-link-qr')).toHaveAttribute('data-ready', 'true');
    await expect(dialog.getByTestId('chat-link-qr').getByRole('img')).toBeVisible();
    await expect(dialog.getByTestId('chat-link-download')).toHaveAttribute('href', /^data:image\/png;base64,/);
    await expect(dialog.getByTestId('chat-link-test')).toHaveAttribute('href', `https://wa.me/${digits}`);

    // El mensaje escrito de antemano va en el link (y cambia el QR).
    const qrBefore = await dialog.getByTestId('chat-link-download').getAttribute('href');
    const text = `Hola ${uid()}, quiero precios & planes`;
    await dialog.getByTestId('chat-link-text').fill(text);
    await expect(url).toHaveValue(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`);
    await expect.poll(async () => dialog.getByTestId('chat-link-download').getAttribute('href')).not.toBe(qrBefore);

    // Copiar deja el link en el portapapeles.
    await dialog.getByTestId('chat-link-copy').click();
    await expect(dialog.getByTestId('chat-link-copy')).toHaveAttribute('data-state', 'ok');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`);

    // Esc cierra; al volver a abrir, el mensaje sigue ahí (queda en el dispositivo), también después de recargar.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.reload({ waitUntil: 'networkidle' });
    await row.getByTestId('chat-link-open').click();
    await expect(dialog.getByTestId('chat-link-text')).toHaveValue(text);
    // Cerrar con el botón del pie.
    await dialog.getByTestId('chat-link-close').click();
    await expect(dialog).toBeHidden();

    // La lista y el diálogo en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
    for (const [i, look] of LOOKS.entries()) {
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/lines/settings?tab=quick', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await row.scrollIntoViewIfNeeded();
          await expect(row).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`lines-chatlink-list-${look}-${theme}-${width}.png`) });
          await row.getByTestId('chat-link-open').click();
          await expect(dialog).toBeVisible();
          await expect(dialog.getByTestId('chat-link-qr')).toHaveAttribute('data-ready', 'true');
          await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)));
          expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`lines-chatlink-dialog-${look}-${theme}-${width}.png`) });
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
