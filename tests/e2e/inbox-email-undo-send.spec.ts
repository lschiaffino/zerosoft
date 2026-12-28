import { expect, test, type APIRequestContext, type Page, type Request } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, deshacer envío en un correo (cuenta de Gmail de prueba, Ajustes › Visualización › Deshacer envío): el
 * correo espera con el texto en el campo. Deshacer lo deja como estaba y no sale nada; Esc en la barra lo manda ya;
 * sin tocar nada sale solo al cumplirse el tiempo, una vez. Si la pestaña se va mientras espera, no sale y queda
 * como borrador del hilo. A 390 la barra va arriba del campo, sin taparlo ni correr la página de costado. Todo por
 * rol y testid; textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

const email = ownWorkspace('mail-undo-send');
const uid = () => Math.random().toString(36).slice(2, 8);
const SEND = /^\/api\/inbox\/threads\/[^/]+\/messages$/;

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba, lo sincroniza y devuelve un hilo de correo. */
async function mailThread(request: APIRequestContext): Promise<string> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? ORDER BY id LIMIT 1', [String(account.id)]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  return String(thread.id);
}

/** Los POST de envío de la página, con su texto. */
function watchSends(page: Page): string[] {
  const sends: string[] = [];
  page.on('request', (r: Request) => {
    if (r.method() !== 'POST' || !SEND.test(new URL(r.url()).pathname)) return;
    sends.push(String(((r.postDataJSON() ?? {}) as { body?: string }).body ?? ''));
  });
  return sends;
}

const draftOf = async (id: string) => String((await query<{ draft: string }>('SELECT draft FROM inbox_threads WHERE id = ?', [id]))[0]?.draft ?? '');

for (const width of [1280, 390]) {
  test(`email: undo keeps the draft, Esc sends now, the timer sends once (${width})`, async ({ page, request }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    expect((await request.put('/api/chat-style', { data: { display: { undoSend: '5' } } })).ok()).toBe(true);
    const id = await mailThread(request);
    const sends = watchSends(page);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.goto(`/en/app/inbox?t=${id}`, { waitUntil: 'networkidle' });
    const field = page.getByTestId('ib-composer-input');
    await expect(field).toBeVisible({ timeout: 90_000 });
    const bar = page.getByTestId('undo-send-bar');

    // Deshacer: el texto sigue en el campo, se puede editar y no sale nada.
    const one = `Undo this email ${uid()}`;
    await field.fill(one);
    await field.press('ControlOrMeta+Enter');
    await expect(bar).toBeVisible();
    await expect(field).toHaveValue(one);
    // La barra va arriba del campo, sin taparlo, y la página no se corre de costado.
    const b = (await bar.boundingBox())!;
    const f = (await field.boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(f.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.getByTestId('undo-send').click();
    await expect(bar).toBeHidden();
    await expect(field).toHaveValue(one);
    await expect(field).toBeEditable();
    expect(sends).toEqual([]);

    // Esc con el foco en la barra: sale ya, una vez, y el foco vuelve al campo.
    await field.press('ControlOrMeta+Enter');
    await expect(bar).toBeVisible();
    await page.getByTestId('undo-send-now').focus();
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await expect.poll(() => sends.filter((s) => s === one).length).toBe(1);
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();

    // Sin tocar nada: sale solo al cumplirse el tiempo, una vez.
    const two = `Let this one go ${uid()}`;
    await field.fill(two);
    await field.press('ControlOrMeta+Enter');
    await expect(bar).toBeVisible();
    expect(sends.filter((s) => s === two)).toHaveLength(0);
    await expect(bar).toBeHidden({ timeout: 15_000 });
    await expect.poll(() => sends.filter((s) => s === two).length).toBe(1);
    await expect(field).toHaveValue('');
    expect(errors).toEqual([]);
  });
}

test('email: leaving the page while it waits keeps it as a draft and sends nothing', async ({ page, request }) => {
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: '5' } } })).ok()).toBe(true);
  const id = await mailThread(request);
  const sends = watchSends(page);
  await page.goto(`/en/app/inbox?t=${id}`, { waitUntil: 'networkidle' });
  const field = page.getByTestId('ib-composer-input');
  await expect(field).toBeVisible({ timeout: 90_000 });

  const three = `Keep me as a draft ${uid()}`;
  await field.fill(three);
  await field.press('ControlOrMeta+Enter');
  await expect(page.getByTestId('undo-send-bar')).toBeVisible();
  // Irse pide confirmación (beforeunload, si el navegador la muestra); se acepta y la página se va.
  page.on('dialog', (d) => void d.accept());
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect.poll(() => draftOf(id), { timeout: 15_000 }).toBe(three);
  // Pasado el tiempo, no salió.
  await page.waitForTimeout(6_000);
  expect(sends.filter((s) => s === three)).toHaveLength(0);

  // Al volver, el correo está en el campo para mandarlo o seguirlo.
  await page.goto(`/en/app/inbox?t=${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ib-composer-input')).toHaveValue(three, { timeout: 90_000 });
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
});
