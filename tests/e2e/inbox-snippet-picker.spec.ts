import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox, la lista de snippets que abre ";" en el campo de un chat de WhatsApp, en los cinco aspectos (Ajustes ›
 * Apariencia), claro y oscuro, a 1280 y a 390:
 * - el atajo va pegado al borde derecho de su fila (antes quedaba flotando en el medio a 1280);
 * - la lista entra en la ventana, sin scroll de costado, y pasar el mouse no la mueve;
 * - Esc la cierra dejando el texto, y un clic afuera también (antes quedaba abierta);
 * - un ";" o un ";atajo" a medio escribir es la lista abierta, no un mensaje: la fila no muestra "Borrador:".
 * Con el WhatsApp falso; nombres y textos inventados. Por rol, testid y clase del componente, nunca por el texto.
 */

test.describe.configure({ timeout: 480_000 });

// Un workspace propio: la prueba cambia el aspecto de la cuenta.
const email = ownWorkspace('inbox-snippet-picker');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// En CI las capturas van a e2e-results/shots, que se sube como artifact (e2e-results-<parte>) para la QA visual.
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function settled(el: Locator) {
  await el.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished)));
}

test('the ";" snippet list: key on the right, closes outside and with Esc, not a draft', async ({ page, request, baseURL }) => {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const jid = `${p}@s.whatsapp.net`;
  const event = { type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: p, senderName: `Snippets ${uid()}`, providerMessageId: `sp-${uid()}`, body: '¿me pasás los precios?', timestamp: new Date().toISOString() };
  expect((await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [event] } })).ok()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);
  // Dos snippets con el mismo comienzo de atajo, para pasar el mouse de uno al otro.
  const key = `pr${uid()}`;
  for (const n of [1, 2]) {
    const made = await request.post('/api/inbox/snippets', { data: { title: `Precios ${n} ${uid()}`, body: 'Te paso la lista de precios de la temporada.', shortcut: `${key}${n}` } });
    expect(made.ok(), await made.text()).toBe(true);
  }
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state', '/api/inbox/snippets']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);

  const thread = page.locator('.ib-wa-thread');
  const field = thread.locator('.wa-composer textarea').first();
  const list = page.getByTestId('snippet-list');
  const row = page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`);

  try {
    for (const [i, look] of LOOKS.entries()) {
      // Fuera de la app antes de cambiar el aspecto: la página abierta se entera del cambio, se recarga sola y cortaba
      // el goto siguiente (net::ERR_ABORTED en los dos intentos, CI del PR #1694; mismo caso que #1741).
      await page.goto('about:blank');
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        const tag = `${look}-${theme}-${width}`;
        await test.step(tag, async () => {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
          await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
          await expect(field).toBeVisible({ timeout: 90_000 });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);

          await field.click();
          await field.fill('');
          await field.pressSequentially(`;${key}`);
          await expect(list).toBeVisible();
          await expect(list.getByTestId('snippet-option')).toHaveCount(2);
          await settled(list);
          const vp = page.viewportSize()!;
          const box = (await list.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
          expect(await noSideScroll(page)).toBe(true);
          // En la computadora, del ancho del menú "/" (440), no de todo el chat.
          if (width > 720) expect(box.width, `${tag}: lista más ancha que el menú "/"`).toBeLessThanOrEqual(441);

          // El atajo, pegado al borde derecho de su fila (con el relleno de la fila de margen).
          const option = list.getByTestId('snippet-option').first().getByRole('button');
          const keyBox = (await option.getByTestId('snippet-key').boundingBox())!;
          const optBox = (await option.boundingBox())!;
          expect(optBox.x + optBox.width - (keyBox.x + keyBox.width), `${tag}: atajo lejos del borde`).toBeLessThan(16);

          // En la lista abierta, la fila del chat no dice "Borrador:".
          if (width > 500) await expect(row.locator('.wa-row-draft')).toHaveCount(0);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/snippet-picker-${tag}.png`, animations: 'disabled' });

          // Pasar el mouse por la segunda no mueve ni agranda la lista.
          await list.getByTestId('snippet-option').nth(1).hover();
          const after = (await list.boundingBox())!;
          for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after[k] - box[k]), `${tag} hover ${k}`).toBeLessThan(0.5);

          // Esc la cierra y deja el texto en el campo.
          await field.press('Escape');
          await expect(list).toHaveCount(0);
          await expect(field).toHaveValue(`;${key}`);

          // Abierta de nuevo, un clic afuera (en los mensajes, arriba de la lista) la cierra.
          await field.fill('');
          await field.pressSequentially(';');
          await expect(list).toBeVisible();
          const open = (await list.boundingBox())!;
          await page.mouse.click(open.x + 10, Math.max(open.y - 40, 120));
          await expect(list).toHaveCount(0);
          await field.fill('');
        });
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
