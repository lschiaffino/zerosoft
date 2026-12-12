import { expect, test, type APIRequestContext, type Locator } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, correo con formato completo (cuenta de Gmail de prueba, lib/inbox/email-format.ts): pegar una imagen en el
 * campo de respuesta la sube y la deja dentro del texto (con su miniatura debajo); subrayado, tachado y cita desde los
 * botones; al mandar, el correo sale con la imagen en línea (cid:) y el hilo lo muestra con su HTML y la imagen. Los
 * botones nuevos y las miniaturas se ven en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
 * Todo por rol, id y testid; datos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('mail-rich');
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** Un PNG de 1×1 de verdad. */
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

async function mailThread(request: APIRequestContext): Promise<string> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>("SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = 'fake-t3'", [String(account.id)]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  return String(thread.id);
}

/** Pega una imagen en el campo como lo hace el navegador (un ClipboardEvent con el archivo). */
async function pasteImage(field: Locator, name: string): Promise<void> {
  await field.evaluate(
    (el, { b64, name }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], name, { type: 'image/png' }));
      (el as HTMLTextAreaElement).focus();
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    },
    { b64: PNG_B64, name },
  );
}

test('paste an image into a reply, format with underline, strikethrough and quote, and see the email with its image', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
  const threadId = await mailThread(request);
  const field = page.getByTestId('ib-composer-input');
  const strip = page.getByTestId('compose-inline-images');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(field).toBeVisible({ timeout: 90_000 });
  const word = `w${uid()}`;
  await field.fill(`Hello ${word}`);
  // Selecciona la palabra (después de cada cambio: el campo vuelve a poner la selección en el cuadro siguiente).
  const selectWord = () =>
    field.evaluate((el, w) => {
      const t = el as HTMLTextAreaElement;
      t.focus();
      const at = t.value.indexOf(w);
      t.setSelectionRange(at, at + w.length);
    }, word);
  // Subrayado sobre la palabra seleccionada.
  await selectWord();
  await page.getByTestId('email-format-underline').click();
  await expect(field).toHaveValue(`Hello ++${word}++`);
  // Tachado con ⌘⇧X y vuelta atrás.
  await selectWord();
  await field.press('ControlOrMeta+Shift+x');
  await expect(field).toHaveValue(`Hello ++~~${word}~~++`);
  await selectWord();
  await field.press('ControlOrMeta+Shift+x');
  await expect(field).toHaveValue(`Hello ++${word}++`);
  // Cita en el renglón del cursor.
  await page.getByTestId('email-format-quote').click();
  await expect(field).toHaveValue(`> Hello ++${word}++`);
  // El cursor al final (pegar sobre una selección la reemplaza, como en cualquier campo). Después del cuadro en que el
  // botón vuelve a seleccionar el renglón.
  await field.evaluate(async (el) => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const t = el as HTMLTextAreaElement;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  });

  // Pegar una imagen: sube y queda la marca en el texto, con su miniatura.
  await pasteImage(field, 'screenshot.png');
  await expect(field).toHaveValue(/!\[screenshot\.png\]\(\/api\/files\/[A-Za-z0-9_-]{22}\/[A-Za-z0-9._-]+\)/, { timeout: 60_000 });
  await expect(strip.getByRole('img')).toHaveCount(1);
  await expect.poll(() => strip.getByRole('img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const marker = /!\[screenshot\.png\]\([^)]+\)/.exec(await field.inputValue())![0];

  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
  await field.press('ControlOrMeta+Enter');
  const res = await sent;
  expect(res.ok(), await res.text()).toBe(true);
  await expect(field).toHaveValue('');
  await expect(strip).toHaveCount(0);

  // El correo enviado guarda su HTML (con la imagen por cid:) y se ve en el hilo en el marco aislado, con la imagen.
  const [own] = await query<{ id: string; meta: string; html: string }>(
    'SELECT m.id, m.meta, h.html FROM inbox_messages m JOIN inbox_email_html h ON h.message_id = m.id WHERE m.thread_id = ? AND m.from_me = 1 ORDER BY m.sent_at DESC LIMIT 1',
    [threadId],
  );
  expect(own, 'el correo con su HTML').toBeTruthy();
  expect(String(own.html)).toContain('src="cid:image1.zs@zerosoft"');
  expect(String(own.html)).toContain(`<u>${word}</u>`);
  expect(String(own.html)).toContain('<blockquote');
  expect((JSON.parse(String(own.meta)) as { inline: Array<{ cid: string }> }).inline[0].cid).toBe('image1.zs@zerosoft');
  await page.reload({ waitUntil: 'networkidle' });
  const frame = page.locator(`[data-msg="${own.id}"] iframe`);
  await expect(frame).toBeVisible({ timeout: 60_000 });
  await expect(page.frameLocator(`[data-msg="${own.id}"] iframe`).locator('img[src^="data:image/png"]')).toHaveCount(1, { timeout: 30_000 });

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: los botones de formato y la miniatura dentro del campo, sin
  // scroll de costado. La miniatura usa una imagen subida de nuevo (la del correo ya se borró al mandarlo).
  await pasteImage(field, 'again.png');
  await expect(strip.getByRole('img')).toHaveCount(1, { timeout: 30_000 });
  const again = /!\[again\.png\]\([^)]+\)/.exec(await field.inputValue())![0];
  expect(again).not.toBe(marker);
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(field).toBeVisible({ timeout: 60_000 });
        await field.fill(`Look ${again}`);
        await expect(strip.getByRole('img')).toHaveCount(1);
        const composer = (await page.locator('.ib-composer').boundingBox())!;
        for (const el of [page.getByTestId('email-format-underline'), page.getByTestId('email-format-strike'), page.getByTestId('email-format-quote'), strip]) {
          await expect(el).toBeVisible();
          const box = (await el.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(composer.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(composer.x + composer.width + 1);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      });
    }
  }
  await field.fill('');
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
