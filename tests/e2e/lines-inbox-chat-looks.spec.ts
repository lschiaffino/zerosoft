import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Un recorrido por el chat de Lines y de Inbox en los cinco aspectos (Ajustes › Apariencia), claro y oscuro, a 1280
 * y a 390: la lista, el chat abierto, flecha arriba para editar tu último mensaje, la búsqueda dentro del chat y el
 * panel de detalles. En cada paso nada hace scroll de costado y lo que se usa (el campo, la barra de edición, la
 * búsqueda y su campo, el panel) entra entero de ancho en la ventana. Con el WhatsApp falso; nombres y textos
 * inventados. Por rol, testid y clase del componente, nunca por el texto visible.
 */

test.describe.configure({ timeout: 600_000 });

const email = ownWorkspace('chat-looks');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// En CI las capturas van a e2e-results/shots, que se sube como artifact (e2e-results-<parte>) para la QA visual.
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string, body: string) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `cl-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

/** Lo que se pasa del ancho de la ventana (para el mensaje de un fallo). */
const overflowing = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && el.getBoundingClientRect().width > 0)
      .slice(0, 12)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')}:${Math.round(el.getBoundingClientRect().right)}`),
  );

async function noSideScroll(page: Page, where: string) {
  const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(side, `${where}: scroll de costado ${JSON.stringify(await overflowing(page))}`).toBeLessThanOrEqual(0);
}

/** Entero de ancho dentro de la ventana. */
async function insideWidth(page: Page, el: Locator, what: string) {
  const vw = page.viewportSize()!.width;
  const box = (await el.boundingBox())!;
  expect(box, what).not.toBeNull();
  expect(box.x, `${what} empieza fuera de la ventana`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${what} termina fuera de la ventana`).toBeLessThanOrEqual(vw + 1);
}

/** En el teléfono hay un panel por vez: sin borde derecho, que se veía como una raya en el borde de la pantalla. */
async function noEdgeBorder(el: Locator, what: string) {
  expect(await el.evaluate((n) => getComputedStyle(n).borderRightWidth), `${what} con borde derecho`).toBe('0px');
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/chat-looks-${name}.png`, animations: 'disabled' });
}

/**
 * Manda un mensaje tuyo desde el campo, para editarlo con la flecha. Si la página todavía no estaba lista para
 * escribir (recién cargada), el texto no sale: se vuelve a intentar hasta ver la burbuja enviada.
 */
async function sendOwn(field: Locator, ticks: Locator) {
  await expect(async () => {
    if (!(await ticks.count())) {
      await field.fill(`sí, ya te lo mando ${uid()}`);
      await field.press('Enter');
    }
    await expect(ticks).toBeVisible({ timeout: 10_000 });
    await expect(ticks).not.toContainText('Sending', { timeout: 15_000 });
  }).toPass({ timeout: 90_000 });
}

/** Cada aspecto a los dos anchos, alternando claro y oscuro. */
async function eachLook(page: Page, baseURL: string, run: (tag: string, width: number) => Promise<void>) {
  try {
    for (const [i, look] of LOOKS.entries()) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await test.step(`${look} ${theme} ${width}`, async () => {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
          await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
          await run(`${look}-${theme}-${width}`, width);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
        });
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
  }
}

/** La búsqueda del chat: la lupa de la cabecera o, si en el teléfono no está, el ítem del ⋯. */
async function openSearch(page: Page, scope: Locator, more: Locator) {
  const lupa = scope.getByTestId('chat-search-open');
  if (await lupa.isVisible()) await lupa.click();
  else {
    await more.click();
    await page.getByRole('menu').locator('[role="menuitem"][data-key="search"]').click();
  }
  const panel = page.getByTestId('chat-search');
  await expect(panel).toBeVisible();
  return panel;
}

/** Los pasos comunes con el chat ya abierto: flecha arriba, búsqueda y sin scroll de costado. */
async function walkChat(page: Page, opts: { tag: string; scope: Locator; field: Locator; more: Locator; word: string }) {
  const { tag, scope, field, more, word } = opts;
  await noSideScroll(page, `${tag} chat`);
  await insideWidth(page, field, `${tag} campo`);

  // Flecha arriba con el campo vacío: tu último mensaje vuelve al campo, con la barra de edición encima.
  await field.focus();
  await page.keyboard.press('ArrowUp');
  await expect(field).not.toHaveValue('');
  const editing = scope.locator('.wa-editing').first();
  await expect(editing).toBeVisible();
  await insideWidth(page, editing, `${tag} barra de edición`);
  await insideWidth(page, field, `${tag} campo editando`);
  await noSideScroll(page, `${tag} editando`);
  await shot(page, `${tag}-edit`);
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('');

  // Búsqueda dentro del chat: el panel y su campo enteros en la ventana, con resultados.
  const panel = await openSearch(page, scope, more);
  const input = panel.getByTestId('chat-search-input');
  await insideWidth(page, panel, `${tag} búsqueda`);
  await insideWidth(page, input, `${tag} campo de búsqueda`);
  await input.fill(word);
  await expect(panel.getByTestId('chat-search-hit').first()).toBeVisible({ timeout: 15_000 });
  await insideWidth(page, panel.getByTestId('chat-search-hit').first(), `${tag} resultado`);
  await noSideScroll(page, `${tag} búsqueda`);
  await shot(page, `${tag}-search`);
  await panel.getByTestId('chat-search-close').click();
  await expect(panel).toBeHidden();
}

test('Lines: lista, editar el último, búsqueda y detalles en los cinco aspectos', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Looks ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const word = `presupuesto${uid()}`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Looks Lines con un nombre bastante largo ${uid()}`, `hola, ¿me pasás el ${word} del pedido grande para la sucursal?`)] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

    // Un mensaje tuyo, para editar con la flecha.
    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
    const field = page.getByLabel('WhatsApp', { exact: true });
    await expect(field).toBeVisible({ timeout: 90_000 });
    await sendOwn(field, page.locator('.gr-msg-out .wa-ticks').first());

    await eachLook(page, baseURL!, async (tag, width) => {
      await page.goto('/en/app/lines/inbox', { waitUntil: 'domcontentloaded' });
      const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`);
      await expect(row).toBeVisible({ timeout: 90_000 });
      await insideWidth(page, row, `${tag} fila`);
      await noSideScroll(page, `${tag} lista`);
      if (width < 500) await noEdgeBorder(page.locator('.gr-inbox .gr-list:visible').first(), `lines-${tag} lista`);
      await shot(page, `lines-${tag}-list`);

      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
      // Mientras cambia la vista puede quedar un segundo campo oculto: el visible.
      const box = page.locator('textarea.wa-input:visible');
      await expect(box).toBeVisible({ timeout: 90_000 });
      const more = page.locator('.wa-head').getByRole('button', { name: 'More chat actions', exact: true });
      if (width < 500) await noEdgeBorder(page.locator('.gr-inbox .gr-thread:visible').first(), `lines-${tag} chat`);
      await walkChat(page, { tag: `lines-${tag}`, scope: page.locator('body'), field: box, more, word });

      // Panel de detalles: en la computadora el botón Detalles, en el teléfono la foto de la cabecera.
      const details = page.locator('.gr-details');
      if (!(await details.isVisible())) {
        if (width < 500) await page.locator('.gr-thread-head .wa-head-avatar').click();
        else await page.getByRole('button', { name: 'Details', exact: true }).click();
      }
      await expect(details).toBeVisible();
      await insideWidth(page, details, `lines-${tag} detalles`);
      await noSideScroll(page, `lines-${tag} detalles`);
      await shot(page, `lines-${tag}-details`);
    });
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: lista, editar el último, búsqueda y detalles en los cinco aspectos', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const word = `presupuesto${uid()}`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Looks Inbox con un nombre bastante largo ${uid()}`, `buenas, ¿me pasás el ${word} del pedido grande?`)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);

  const thread = page.locator('.ib-wa-thread');
  const field = thread.locator('.wa-composer textarea').first();
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(field).toBeVisible({ timeout: 90_000 });
  await sendOwn(field, thread.locator('.gr-msg-out .wa-ticks').first());

  await eachLook(page, baseURL!, async (tag, width) => {
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const row = page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`);
    await expect(row).toBeVisible({ timeout: 90_000 });
    await insideWidth(page, row, `${tag} fila`);
    await noSideScroll(page, `${tag} lista`);
    if (width < 500) await noEdgeBorder(page.locator('.ib-list-pane'), `inbox-${tag} lista`);
    await shot(page, `inbox-${tag}-list`);

    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
    await expect(field).toBeVisible({ timeout: 90_000 });
    const more = thread.locator('.wa-head').getByRole('button', { name: 'More actions', exact: true });
    await walkChat(page, { tag: `inbox-${tag}`, scope: thread, field, more, word });

    // Info del chat: un clic en el nombre de la cabecera.
    const details = page.locator('.ib-wa-details');
    if (!(await details.isVisible())) await thread.locator('.wa-head-who').click();
    await expect(details).toBeVisible();
    await insideWidth(page, details, `inbox-${tag} detalles`);
    await noSideScroll(page, `inbox-${tag} detalles`);
    await shot(page, `inbox-${tag}-details`);
  });
});
