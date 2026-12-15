import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { openLine } from './helpers/lines-numbers';
import { setTheme } from './responsive-audit';

/**
 * Lines › Ajustes › Números como tabla: cabecera fija mientras la tabla scrollea en su caja, una fila de una línea
 * por número (nombre, número, dueño, estado, último mensaje, chats abiertos), el texto del historial una sola vez
 * (no en cada fila), los avisos como un ícono con el detalle al abrir la línea, buscar y ordenar, cambiar el nombre
 * en la fila (Enter o salir guarda, Esc cancela), el dueño solo lo cambia un admin, y el detalle con teclado. En los
 * cinco aspectos, claro y oscuro, a 1280 y 390 sin scroll lateral. Proveedor falso (GROUPS_FAKE=1), nombres y
 * números inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const HISTORY_ONCE = 'WhatsApp only sends history when a device is linked.';
/** El texto largo que antes se repetía en cada fila (wa.historyLinked). */
const HISTORY_ROW = 'it brings the full history the WhatsApp server kept';

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = async (p: Page, name: string) => {
  const dir = process.env.LINES_SHOTS_DIR;
  if (dir) await p.screenshot({ path: `${dir}/${name}.png`, fullPage: false, animations: 'disabled' });
};

async function newLine(request: APIRequestContext, name: string) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name } });
  expect(created.ok(), await created.text()).toBe(true);
  return ((await created.json()) as { id: string }).id;
}

/** Una línea conectada con dos chats nuevos. */
async function lineWithChats(request: APIRequestContext, name: string) {
  const id = await newLine(request, name);
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  for (const p of [phone(), phone()]) {
    const res = await request.post(new URL(webhookUrl).pathname, {
      data: { events: [{ type: 'message', chatId: `${p}@c.us`, isGroup: false, fromMe: false, senderPhone: p, senderName: 'Contacto Demo', providerMessageId: `e2e-nt-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
    });
    expect(res.ok(), await res.text()).toBe(true);
  }
  return id;
}

/** Diez líneas con la misma marca (para que la tabla scrollee y para buscarlas), una conectada con chats. */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const ids: string[] = [];
  ids.push(await lineWithChats(request, `Tabla ${tag} Alfa`));
  for (const n of ['Bravo', 'Charlie', 'Delta', 'Eco', 'Foxtrot', 'Golf', 'Hotel', 'India']) ids.push(await newLine(request, `Tabla ${tag} ${n}`));
  // Un nombre muy largo: termina en "…" sin partir la fila.
  ids.push(await newLine(request, `Tabla ${tag} Juliet con un nombre larguísimo que no entra en la columna de la tabla de números`));
  return { tag, ids, connected: ids[0], long: ids[ids.length - 1] };
}

async function cleanup(request: APIRequestContext, ids: string[]) {
  for (const id of ids) await request.delete(`/api/groups/numbers/${id}`).catch(() => undefined);
}

const lineOf = (p: Page, id: string) => p.locator(`tbody[data-number-id="${id}"]`);
const rowOf = (p: Page, id: string) => lineOf(p, id).locator('tr.gr-number-row');

/** Espera a que la página hidrate: el buscador filtra (si no, el texto queda escrito sin efecto). */
async function search(p: Page, text: string, expected: Locator) {
  const box = p.getByTestId('numbers-search');
  await expect(async () => {
    await box.fill('');
    await box.fill(text);
    await expect(expected).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

test('Números: cabecera fija, filas de una línea, el historial una sola vez y el aviso como ícono', async ({ page, request }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const w = await seed(request);
  try {
    // Una línea por QR (Evolution) con el archivado roto: el historial y el aviso, sin párrafos en la fila.
    await sql("UPDATE groups_numbers SET provider = 'evolution', archive_sync_error = 'e2e' WHERE id = ?", [w.ids[1]]);
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    await search(page, w.tag, rowOf(page, w.connected));

    const table = page.getByTestId('numbers-table');
    await expect(table.getByRole('columnheader')).toHaveCount(7);
    // La línea conectada: estado con punto y texto (sin placa), último mensaje de hoy y sus dos chats abiertos.
    const line = lineOf(page, w.connected);
    await expect(line.getByTestId('line-status')).toContainText('Connected');
    await expect(line.getByTestId('line-status').locator('.badge')).toHaveCount(0);
    const last = line.getByTestId('line-last-message').locator('time');
    const at = await last.getAttribute('datetime');
    expect(Math.abs(Date.now() - new Date(at!).getTime())).toBeLessThan(10 * 60_000);
    await expect(line.getByTestId('line-open-chats')).toHaveText('2');

    // El historial: una vez debajo de la tabla, nunca en las filas cerradas.
    await expect(page.getByText(HISTORY_ONCE)).toHaveCount(1);
    await expect(page.getByTestId('line-history-note')).toHaveCount(0);
    await expect(page.getByText(HISTORY_ROW)).toHaveCount(0);
    // El aviso del archivado es un ícono con el texto en su nombre; el párrafo va en el detalle.
    const broken = lineOf(page, w.ids[1]);
    await expect(broken.getByTestId('line-warning')).toBeVisible();
    await expect(broken.getByTestId('line-warning')).toHaveAccessibleName(/archiving is not syncing/);
    await expect(page.getByTestId('line-archive-broken')).toHaveCount(0);

    // Filas de una línea: todas de la misma altura chica, también la del nombre largo (termina en "…").
    for (const id of w.ids) expect((await rowOf(page, id).boundingBox())!.height, id).toBeLessThanOrEqual(44);
    const longName = lineOf(page, w.long).locator('.gr-number-name-text');
    expect(await longName.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

    // Cabecera fija: la tabla scrollea en su caja y la cabecera queda arriba.
    const wrap = page.getByTestId('numbers-table-wrap');
    expect(await wrap.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    const headTop = async () => (await table.locator('thead th').first().boundingBox())!.y;
    const wrapTop = (await wrap.boundingBox())!.y;
    // Diez filas en una caja de ~400 px: lo que sobra es poco, se va hasta el fondo.
    await wrap.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect.poll(() => wrap.evaluate((el) => el.scrollTop)).toBeGreaterThan(20);
    expect(Math.abs((await headTop()) - wrapTop)).toBeLessThanOrEqual(2);
    await wrap.evaluate((el) => el.scrollTo({ top: 0 }));

    // El detalle de la línea de QR trae el historial de su conexión y el aviso completo.
    await openLine(broken);
    await expect(broken.getByTestId('line-history-note')).toContainText(HISTORY_ROW);
    await expect(broken.getByTestId('line-archive-broken')).toBeVisible();
    await shot(page, 'numbers-1280-open');
    expect(errors).toEqual([]);
  } finally {
    await cleanup(request, w.ids);
  }
});

test('Números: buscar, ordenar y el detalle con teclado y clic', async ({ page, request }) => {
  test.setTimeout(180_000);
  const w = await seed(request);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    await search(page, w.tag, rowOf(page, w.connected));
    const names = () => page.locator(`tbody.gr-number`).getByTestId('line-name').allInnerTexts();

    // Buscar por nombre deja solo esas; sin coincidencias lo dice; Esc limpia.
    await search(page, `${w.tag} delta`, rowOf(page, w.ids[3]));
    await expect(page.locator('tbody.gr-number')).toHaveCount(1);
    const box = page.getByTestId('numbers-search');
    await box.fill('zzzz-ninguna');
    await expect(page.getByTestId('numbers-no-match')).toBeVisible();
    await box.press('Escape');
    await expect(box).toHaveValue('');
    // De nuevo todas las de la prueba.
    await box.fill(`${w.tag}`);
    await expect(page.locator('tbody.gr-number')).toHaveCount(10);

    // Ordenar por nombre: A-Z y Z-A con aria-sort.
    const sortName = page.getByTestId('numbers-sort-name');
    await sortName.click();
    await expect(page.locator('th.gr-numbers-col-name')).toHaveAttribute('aria-sort', 'ascending');
    const asc = await names();
    expect(asc).toEqual([...asc].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })));
    await sortName.click();
    await expect(page.locator('th.gr-numbers-col-name')).toHaveAttribute('aria-sort', 'descending');
    expect(await names()).toEqual([...asc].reverse());
    // Por chats abiertos: la conectada (2) primero.
    await page.getByTestId('numbers-sort-chats').click();
    await expect(page.locator('tbody.gr-number').first()).toHaveAttribute('data-number-id', w.connected);

    // Clic en la fila abre el detalle; Esc lo cierra y vuelve a la fila.
    const row = rowOf(page, w.connected);
    await row.locator('.gr-number-last').click();
    await expect(row).toHaveAttribute('aria-expanded', 'true');
    const detail = lineOf(page, w.connected).getByTestId('line-detail');
    await expect(detail.getByTestId('line-status-since')).not.toBeEmpty();
    await expect(detail.getByTestId('line-connect-btn')).toBeVisible();
    await expect(detail.getByTestId('line-delete-btn')).toBeVisible();
    await detail.getByTestId('line-connect-btn').focus();
    await page.keyboard.press('Escape');
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(row).toBeFocused();

    // Flechas: pasan a la fila de abajo y de arriba; Enter abre y cierra.
    await page.keyboard.press('ArrowDown');
    const second = page.locator('tr.gr-number-row').nth(1);
    await expect(second).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(second).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Enter');
    await expect(second).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowUp');
    await expect(row).toBeFocused();

    // El menú de color del detalle cierra con Esc (sin cerrar el detalle) y con un clic afuera.
    await openLine(lineOf(page, w.connected));
    await detail.getByTestId('line-color-select').click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(row).toHaveAttribute('aria-expanded', 'true');
    await detail.getByTestId('line-color-select').click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(page.getByRole('listbox')).toHaveCount(0);
  } finally {
    await cleanup(request, w.ids);
  }
});

test('Números: cambiar el nombre en la fila (Enter guarda, Esc cancela, salir guarda)', async ({ page, request }) => {
  test.setTimeout(120_000);
  const tag = uid();
  const id = await newLine(request, `Renombrar ${tag}`);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    const line = lineOf(page, id);
    await search(page, tag, line.locator('tr.gr-number-row'));
    const input = page.getByTestId('line-name-input');
    const start = async () => {
      await expect(async () => {
        if (!(await input.isVisible())) {
          await line.locator('tr.gr-number-row').hover();
          await line.getByTestId('line-rename-btn').click();
        }
        await expect(input).toBeFocused({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
    };
    let patches = 0;
    page.on('request', (r) => {
      if (r.method() === 'PATCH' && r.url().includes(`/api/groups/numbers/${id}`)) patches++;
    });

    // Esc cancela: el nombre no cambia y no hay pedido.
    await start();
    await input.fill(`Otro ${tag}`);
    await input.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(line.getByTestId('line-name')).toHaveText(`Renombrar ${tag}`);
    expect(patches).toBe(0);
    // Esc en el campo no abre ni cierra el detalle.
    await expect(line.locator('tr.gr-number-row')).toHaveAttribute('aria-expanded', 'false');

    // Enter guarda solo el nombre.
    await start();
    await input.fill(`Ventas ${tag}`);
    const saved = page.waitForResponse((r) => r.url().includes(`/api/groups/numbers/${id}`) && r.request().method() === 'PATCH');
    await input.press('Enter');
    const res = await saved;
    expect(res.status()).toBe(200);
    expect(JSON.parse(res.request().postData() ?? '{}')).toEqual({ name: `Ventas ${tag}` });
    await expect(line.getByTestId('line-name')).toHaveText(`Ventas ${tag}`);
    await expect(line.locator('tr.gr-number-row')).toBeFocused();

    // F2 en la fila también lo abre; salir del campo guarda.
    await page.keyboard.press('F2');
    await expect(input).toBeFocused();
    await input.fill(`Soporte ${tag}`);
    const blurSaved = page.waitForResponse((r) => r.url().includes(`/api/groups/numbers/${id}`) && r.request().method() === 'PATCH');
    await page.getByTestId('lines-owner-help').click();
    expect((await blurSaved).status()).toBe(200);
    await expect(line.getByTestId('line-name')).toHaveText(`Soporte ${tag}`);
    // Sin cambios no se escribe nada.
    const before = patches;
    await start();
    await input.press('Enter');
    await expect(input).toHaveCount(0);
    expect(patches).toBe(before);
    expect(((await (await request.get(`/api/groups/numbers/${id}`)).json()) as { name: string }).name).toBe(`Soporte ${tag}`);
  } finally {
    await cleanup(request, [id]);
  }
});

async function as(browser: Browser, email: string, opts: { width?: number; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const mobile = (opts.width ?? 1280) < 600;
  const ctx = await browser.newContext({ baseURL, viewport: { width: opts.width ?? 1280, height: 900 }, ...(mobile ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

test('Números: el dueño lo cambia un admin en la fila; un member lo ve escrito y no lo cambia', async ({ browser, page, request }) => {
  test.setTimeout(180_000);
  const tag = uid();
  const id = await newLine(request, `Dueño ${tag}`);
  const email = `numbers-member-${tag}@lines-e2e.io`;
  const demo = await as(browser, 'session-demo');
  await demo.request.get('/api/teams/members');
  await demo.close();
  const ctx = await as(browser, email);
  try {
    expect((await ctx.request.get('/api/teams/members')).status()).toBeLessThan(500);
    const memberId = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
    const team = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
    await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [`Persona ${tag}`, team, memberId]);
    await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, memberId]);

    // El admin: un selector en la fila, que guarda en el acto.
    await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    const line = lineOf(page, id);
    await search(page, tag, line.locator('tr.gr-number-row'));
    const picker = line.getByTestId('line-owner');
    await expect(picker).toBeVisible();
    const panel = page.getByTestId('line-owner-panel');
    await expect(async () => {
      if (!(await panel.isVisible())) await picker.click();
      await expect(panel).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    // Abrir el selector no abre el detalle de la fila.
    await expect(line.locator('tr.gr-number-row')).toHaveAttribute('aria-expanded', 'false');
    await panel.getByRole('combobox').fill(`Persona ${tag}`);
    const saved = page.waitForResponse((r) => r.url().includes(`/api/groups/numbers/${id}`) && r.request().method() === 'PATCH');
    await page.keyboard.press('Enter');
    expect((await saved).status()).toBe(200);
    await expect(picker).toContainText(`Persona ${tag}`);

    // El member (dueño ahora): lo ve escrito ("You"), sin selector, y la API le dice que no.
    const mp = await ctx.newPage();
    await mp.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    const mine = lineOf(mp, id);
    await expect(mine.getByTestId('line-owner-name')).toHaveText('You');
    await expect(mine.getByTestId('line-owner')).toHaveCount(0);
    await expect(mp.getByTestId('line-owner')).toHaveCount(0);
    expect((await ctx.request.patch(`/api/groups/numbers/${id}`, { data: { ownerId: null } })).status()).toBe(403);
  } finally {
    await ctx.close();
    await cleanup(request, [id]);
  }
});

test('Números en los cinco aspectos, claro y oscuro, a 1280 y 390: sin scroll lateral, una fila por número', async ({ browser, request }) => {
  test.setTimeout(420_000);
  const w = await seed(request);
  await sql("UPDATE groups_numbers SET archive_sync_error = 'e2e' WHERE id = ?", [w.ids[2]]);
  try {
    for (const look of LOOKS) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const label = `${look} ${theme} ${width}`;
          const ctx = await as(browser, 'session-demo', { width, theme });
          const p = await ctx.newPage();
          await p.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
          await expect(p.locator('html')).toHaveAttribute('data-look', look);
          await search(p, w.tag, rowOf(p, w.connected));
          expect(await overflow(p), label).toBeLessThanOrEqual(0);
          // Una fila por número: el nombre y el estado en el mismo renglón; nada se sale de la pantalla.
          for (const id of [w.connected, w.long]) {
            const row = rowOf(p, id);
            const name = (await row.getByTestId('line-name').boundingBox())!;
            const status = (await row.getByTestId('line-status').boundingBox())!;
            expect(Math.abs(name.y + name.height / 2 - (status.y + status.height / 2)), label).toBeLessThanOrEqual(8);
            const box = (await row.boundingBox())!;
            expect(box.height, label).toBeLessThanOrEqual(width < 600 ? 104 : 44);
            expect(box.x + box.width, label).toBeLessThanOrEqual(width);
          }
          if (width < 600) {
            // Lo que se toca mide 40 px o más.
            for (const t of [rowOf(p, w.connected).getByTestId('line-open'), rowOf(p, w.connected).getByTestId('line-owner'), p.getByTestId('numbers-search')]) {
              expect((await t.boundingBox())!.height, label).toBeGreaterThanOrEqual(40);
            }
          } else {
            await expect(p.locator('thead th').first()).toHaveCSS('position', 'sticky');
          }
          await shot(p, `numbers-${look}-${theme}-${width}`);
          await openLine(lineOf(p, w.ids[2]));
          await expect(lineOf(p, w.ids[2]).getByTestId('line-archive-broken')).toBeVisible();
          expect(await overflow(p), `${label} open`).toBeLessThanOrEqual(0);
          for (const b of await lineOf(p, w.ids[2]).locator('.gr-number-actions .btn').all()) {
            expect((await b.boundingBox())!.height, label).toBeGreaterThanOrEqual(width < 600 ? 40 : 28);
          }
          await shot(p, `numbers-${look}-${theme}-${width}-open`);
          await ctx.close();
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
    await cleanup(request, w.ids);
  }
});
