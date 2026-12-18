import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox, link y código QR para chatear con el número de WhatsApp (el link corto de WhatsApp Business; lo mismo que
 * Lines): en Ajustes, el número conectado abre un diálogo con su wa.me, un mensaje que ya aparece escrito, copiar, el
 * QR para descargar y Esc que cierra. En los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
 * WhatsApp de prueba, cuenta propia, textos inventados; todo por testid, rol o atributo.
 */

test.describe.configure({ timeout: 360_000 });

const email = ownWorkspace('inbox-chat-link');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

test('Inbox, link y QR para chatear: el link, el mensaje escrito, copiar, el QR, Esc y los cinco aspectos', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL! });

  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  let acc: Record<string, unknown> = {};
  await expect
    .poll(async () => {
      [acc] = await sql("SELECT a.id, a.address FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
      return String(acc?.address ?? '').replace(/\D/g, '').length;
    })
    .toBeGreaterThanOrEqual(7);
  const accountId = String(acc.id);
  const digits = String(acc.address).split('@')[0].replace(/\D/g, '');

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="inbox-chat-link"]');
  const row = section.locator(`[data-testid="chat-link-line"][data-line="${accountId}"]`);
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();

  const dialog = page.getByRole('dialog');
  await row.getByTestId('chat-link-open').click();
  await expect(dialog).toBeVisible();
  const url = dialog.getByTestId('chat-link-url');
  await expect(url).toHaveValue(`https://wa.me/${digits}`);
  await expect(dialog.getByTestId('chat-link-qr')).toHaveAttribute('data-ready', 'true');
  await expect(dialog.getByTestId('chat-link-download')).toHaveAttribute('href', /^data:image\/png;base64,/);

  const text = `Hi ${uid()}, I want to book a call`;
  await dialog.getByTestId('chat-link-text').fill(text);
  await expect(url).toHaveValue(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`);
  await expect(dialog.getByTestId('chat-link-test')).toHaveAttribute('href', `https://wa.me/${digits}?text=${encodeURIComponent(text)}`);
  await dialog.getByTestId('chat-link-copy').click();
  await expect(dialog.getByTestId('chat-link-copy')).toHaveAttribute('data-state', 'ok');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`);

  // Esc cierra; el mensaje queda para la próxima vez.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await row.getByTestId('chat-link-open').click();
  await expect(dialog.getByTestId('chat-link-text')).toHaveValue(text);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  try {
    for (const [i, look] of LOOKS.entries()) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await row.scrollIntoViewIfNeeded();
          await expect(row).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`inbox-chatlink-list-${look}-${theme}-${width}.png`) });
          await row.getByTestId('chat-link-open').click();
          await expect(dialog).toBeVisible();
          await expect(dialog.getByTestId('chat-link-qr')).toHaveAttribute('data-ready', 'true');
          await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)));
          expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`inbox-chatlink-dialog-${look}-${theme}-${width}.png`) });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  expect(errors).toEqual([]);
});
