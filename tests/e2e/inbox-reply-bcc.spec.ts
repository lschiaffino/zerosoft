import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, pasar a alguien a Cco en una respuesta de correo (como el Instant Intro de Superhuman; cuenta de Gmail de
 * prueba, lib/inbox/reply-recipients.ts › moveToBcc). El selector "Cco" sobre el campo lista a quienes reciben la
 * respuesta; elegir a alguien lo saca de Para y Cc, escribe el renglón que lo avisa arriba del texto y apaga
 * programar. El menú cierra con Esc y con un clic afuera. El correo sale con esa persona en copia oculta y el
 * mensaje enviado lo muestra. Se ve en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
 * Todo por rol, id y testid; direcciones inventadas.
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('mail-reply-bcc');
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba y deja un hilo cuyo último correo (de otra persona) llegó a mí y a Bruno, con copia a Carla. */
async function introThread(request: APIRequestContext): Promise<{ threadId: string; sender: string }> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string; address: string }>("SELECT a.id, a.address FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? ORDER BY id LIMIT 1', [String(account.id)]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  const threadId = String(thread.id);
  await query('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]);
  await query('UPDATE inbox_messages SET email_to = ?, email_cc = ? WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1)', [
    `${String(account.address)}, Bruno Demo <bruno.demo@example.test>`,
    'carla.demo@example.test',
    threadId,
  ]);
  // Con next dev (E2E_DEV) la ruta del hilo compila en el primer pedido: que no sea el de la pantalla.
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state', '/api/inbox/threads?view=inbox&cursor=&limit=60', '/api/inbox/scheduled']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  const [last] = await query<{ sender_handle: string }>('SELECT sender_handle FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1', [threadId]);
  return { threadId, sender: String(last.sender_handle).toLowerCase() };
}

test('move the person who made the intro to Bcc: menu, line in the body, sent in Bcc', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const { threadId, sender } = await introThread(request);
  const line = page.getByTestId('ib-reply-recipients');
  const bcc = page.getByTestId('ib-reply-bcc');
  const field = page.getByTestId('ib-composer-input');
  const later = page.getByTestId('ib-send-later');
  const menu = page.getByRole('listbox');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(line).toBeVisible({ timeout: 90_000 });
  await expect(bcc).toHaveAttribute('aria-expanded', 'false');

  // El menú lista "nadie" y a las tres personas de la respuesta; Esc y un clic afuera lo cierran.
  await bcc.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option')).toHaveCount(4);
  await expect(menu.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(bcc).toBeFocused();
  await bcc.click();
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(menu).toBeHidden();

  // Elegir a quien escribió: sale de Para y el renglón aparece arriba del texto.
  await field.fill(`Great to meet you ${uid()}`);
  await bcc.click();
  await menu.locator(`[data-value="${sender}"]`).click();
  await expect(menu).toBeHidden();
  await expect(line.getByTestId('ib-reply-to')).not.toHaveAttribute('title', new RegExp(sender.replace(/[.+]/g, '\\$&')));
  await expect(line.getByTestId('ib-reply-to')).toHaveAttribute('title', /bruno\.demo@example\.test/);
  await expect(field).toHaveValue(/^\(.+\)\n\nGreat to meet you/);
  await page.screenshot({ path: testInfo.outputPath('bcc-picked.png') });

  // Volver a nadie saca el renglón; elegir otra vez lo pone.
  await bcc.click();
  await menu.getByRole('option').first().click();
  await expect(field).toHaveValue(/^Great to meet you/);
  await bcc.click();
  await menu.locator(`[data-value="${sender}"]`).click();
  await expect(field).toHaveValue(/^\(.+\)\n\n/);

  // El borrador vuelve con la persona en Cco: el renglón arriba del texto la recuerda.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(field).toHaveValue(/^\(.+\)\n\nGreat to meet you/, { timeout: 60_000 });
  await bcc.click();
  await expect(menu.locator(`[data-value="${sender}"]`)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');

  // Programarla: el pedido lleva bcc, la lista de programados lo muestra, y la elección sigue en el campo.
  const scheduled = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/scheduled');
  await later.click();
  const when = page.getByRole('dialog');
  await expect(when).toBeVisible();
  await when.locator('[data-when-n="1"]').click();
  const sres = await scheduled;
  expect(sres.status()).toBe(201);
  expect(JSON.parse(sres.request().postData() ?? '{}')).toMatchObject({ bcc: [sender] });
  await expect(when).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('scheduled-bcc')).toHaveAttribute('title', sender, { timeout: 30_000 });
  const [plan] = ((await sres.json()) as { scheduled: Array<{ id: string; bcc: string[] }> }).scheduled;
  expect(plan.bcc).toEqual([sender]);
  expect((await request.delete(`/api/inbox/scheduled/${plan.id}?all=1`)).ok()).toBe(true);
  await bcc.click();
  await expect(menu.locator(`[data-value="${sender}"]`)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await field.fill(`Great to meet you ${uid()}`);

  // Mandar: el pedido lleva bcc y el correo guardado va a Bruno y Carla, con quien escribió en copia oculta.
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
  await field.press('ControlOrMeta+Enter');
  const res = await sent;
  expect(res.status()).toBe(201);
  expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ bcc: [sender] });
  await expect(field).toHaveValue('');
  const [mine] = await query<{ id: string; email_to: string; email_cc: string; meta: string }>('SELECT id, email_to, email_cc, meta FROM inbox_messages WHERE thread_id = ? AND from_me = 1 ORDER BY sent_at DESC, rowid DESC LIMIT 1', [threadId]);
  expect(mine.email_to).toBe('bruno.demo@example.test');
  expect(mine.email_cc).toBe('carla.demo@example.test');
  expect(JSON.parse(mine.meta)).toMatchObject({ bcc: sender });
  await expect(page.locator(`[data-msg="${mine.id}"]`).getByTestId('mail-bcc')).toHaveAttribute('title', sender, { timeout: 30_000 });

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: el selector y su lista dentro de la pantalla, sin scroll de costado.
  await query('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]);
  for (const [i, look] of LOOKS.entries()) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    // Claro y oscuro alternados por aspecto (los dos temas en cada ancho a lo largo de la vuelta).
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(bcc).toBeVisible({ timeout: 60_000 });
        const composer = (await page.locator('.ib-composer').boundingBox())!;
        const box = (await bcc.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(composer.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(composer.x + composer.width + 1);
        await bcc.click();
        await expect(menu).toBeVisible();
        const list = (await menu.boundingBox())!;
        expect(list.x).toBeGreaterThanOrEqual(0);
        expect(list.x + list.width).toBeLessThanOrEqual(width + 1);
        // Hover estable: pasar por una opción no mueve la lista.
        await menu.getByRole('option').nth(1).hover();
        expect((await menu.boundingBox())!.x).toBe(list.x);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: testInfo.outputPath(`bcc-${look}-${theme}-${width}.png`) });
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
