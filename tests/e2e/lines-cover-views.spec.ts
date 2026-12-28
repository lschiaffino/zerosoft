import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Cubrir una línea (lib/groups-cover.ts): quien tiene acceso a la línea de otra persona la ve como ella la organiza
 * (sus listas privadas y sus carpetas, solo para leer), o hace su copia para cambiarla sin tocar lo de ella. Quien
 * no tiene acceso a la línea no recibe nada. En Inbox, lo mismo en Compartidos conmigo: lo fijado por la dueña va
 * primero, con su carpeta. Los cinco aspectos en claro y oscuro, 1280 y 390 (con dedo: objetivos de 40px), sin
 * scroll lateral. Proveedor falso; nombres y números inventados. Con COVER_SHOTS=<carpeta> guarda capturas.
 */

test.describe.configure({ timeout: 600_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const THEMES = ['light', 'dark'] as const;
const INBOX = '/en/app/lines/inbox';
// En el teléfono, en castellano: los textos más largos son los que más se parten en 390.
const INBOX_ES = '/es/app/lines/inbox';
// Con next dev la primera carga compila cada ruta de la bandeja: más tiempo (CI usa el build).
const FIRST = process.env.E2E_DEV === '1' ? 300_000 : 30_000;

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function as(browser: Browser, email: string, phone = false): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

/** Crea la cuenta (el primer pedido la da de alta) y devuelve su id. */
async function account(browser: Browser, email: string, name: string) {
  const ctx = await as(browser, email);
  const first = await ctx.request.get('/api/teams/members');
  expect(first.status(), await first.text()).toBeLessThan(500);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ctx.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now') WHERE id = ?", [name, id]);
  return id;
}

/** Un workspace de equipo propio: su dueña (admin) y tres members. */
async function workspace(browser: Browser, tag: string) {
  const bossEmail = `cover-boss-${tag}@lines-e2e.io`;
  const boss = await account(browser, bossEmail, `Bruna Jefa ${tag}`);
  let team = (await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [boss]))[0]?.id as string | undefined;
  if (!team) {
    team = `cover-team-${tag}`;
    await sql("INSERT INTO teams (id, name, owner_id, use_mode) VALUES (?, ?, ?, 'team')", [team, `Equipo ${tag}`, boss]);
    await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'owner', '*')", [team, boss]);
  }
  await sql("UPDATE teams SET name = ?, use_mode = 'team' WHERE owner_id = ?", [`Equipo ${tag}`, boss]);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [team, boss]);
  const member = async (key: string, name: string) => {
    const email = `cover-${key}-${tag}@lines-e2e.io`;
    const id = await account(browser, email, `${name} ${tag}`);
    await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team as string, id]);
    await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [team as string, id]);
    return { id, email, name: `${name} ${tag}` };
  };
  return { boss, bossEmail, team: String(team), ana: await member('ana', 'Ana Dueña'), beto: await member('beto', 'Beto Cubre'), dora: await member('dora', 'Dora Afuera') };
}

const sideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function shot(page: Page, name: string) {
  const body = await page.screenshot({ animations: 'disabled' });
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.COVER_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.png`), body);
}

test('Lines: quien cubre ve la línea como la organiza su dueña, solo para leer; sin acceso no se recibe nada', async ({ browser }) => {
  const tag = uid();
  const ws = await workspace(browser, tag);
  const boss = await as(browser, ws.bossEmail);
  const ana = await as(browser, ws.ana.email);
  const beto = await as(browser, ws.beto.email);
  const dora = await as(browser, ws.dora.email);
  const phone = await as(browser, ws.beto.email, true);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    // La línea de Ana, con dos chats; Beto la cubre (acceso por persona) y Dora no.
    const created = await boss.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Ventas ${tag}` } });
    expect(created.status(), await created.text()).toBe(201);
    const line = ((await created.json()) as { id: string }).id;
    await boss.request.post(`/api/groups/numbers/${line}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await boss.request.get(`/api/groups/numbers/${line}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await boss.request.get(`/api/groups/numbers/${line}`)).json()) as { webhookUrl: string };
    for (const name of [`Alfa ${tag}`, `Beta ${tag}`]) {
      const p = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
      const res = await boss.request.post(new URL(webhookUrl).pathname, {
        data: { events: [{ type: 'message', chatId: `${p}@c.us`, isGroup: false, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `cv-${uid()}`, body: 'hola' }] },
      });
      expect(res.ok(), await res.text()).toBe(true);
    }
    const patched = await boss.request.patch(`/api/groups/numbers/${line}`, { data: { ownerId: ws.ana.id, visibility: 'restricted', personIds: [ws.beto.id], teamIds: [] } });
    expect(patched.ok(), await patched.text()).toBe(true);

    // Ana organiza su línea: una lista privada (los fijados), fija a Alfa y lo guarda en una carpeta suya.
    const chats = ((await (await ana.request.get(`/api/groups/chats?number=${line}`)).json()) as { rows: Array<{ id: string; name: string }> }).rows;
    const alfa = chats.find((c) => c.name === `Alfa ${tag}`)!.id;
    expect((await ana.request.post('/api/groups/chats/bulk', { data: { ids: [alfa], action: 'pin' } })).ok()).toBe(true);
    const list = await ana.request.post('/api/groups/lists', { data: { name: `Activos ${tag}`, shared: false, filters: { pinned: 'yes' } } });
    expect(list.status(), await list.text()).toBe(201);
    const folder = (await (await ana.request.post('/api/groups/folders', { data: { name: `Al día ${tag}` } })).json()) as { id: string };
    expect(((await (await ana.request.post('/api/groups/chats/bulk', { data: { ids: [alfa], action: 'folder', folderId: folder.id } })).json()) as { updated: number }).updated).toBe(1);

    // Sin acceso a la línea: nada, por ninguna de las dos rutas. Ana tampoco se "cubre" a sí misma.
    expect(((await (await dora.request.get('/api/groups/cover')).json()) as { lines: unknown[] }).lines).toEqual([]);
    expect(((await (await dora.request.get(`/api/groups/cover?number=${line}`)).json()) as { lines: unknown[] }).lines).toEqual([]);
    expect((await dora.request.get(`/api/groups/chats?number=${line}&ofolder=${folder.id}`)).status()).toBe(404);
    expect(((await (await ana.request.get('/api/groups/cover')).json()) as { lines: unknown[] }).lines).toEqual([]);
    // La lista privada de Ana sigue sin estar entre las listas de Beto, y su carpeta no se abre con ?folder=.
    expect(((await (await beto.request.get('/api/groups/lists')).json()) as { lists: unknown[] }).lists).toEqual([]);
    expect(((await (await beto.request.get(`/api/groups/chats?folder=${folder.id}`)).json()) as { rows: unknown[] }).rows).toEqual([]);

    // Beto abre la bandeja: ve la línea como siempre, sin botones de más; la opción de verla como la organiza Ana está en Filtros.
    const page = await beto.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(INBOX, { waitUntil: 'networkidle' });
    // La lista de chats (el panel de la derecha muestra "Lo primero" con los mismos chats: no cuenta).
    const chatList = page.getByRole('region', { name: 'Chats and groups', exact: true });
    await expect(chatList.getByText(`Beta ${tag}`).first()).toBeVisible({ timeout: FIRST });
    const filtersBtn = page.getByTestId('lines-filter-button');
    const panel = page.getByTestId('filter-panel');
    const enter = page.getByTestId('lines-cover-enter');
    await expect(enter).toHaveCount(0);
    await expect(page.getByTestId('lines-cover')).toHaveCount(0);
    await expect(async () => {
      await filtersBtn.click();
      await expect(panel).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: FIRST });
    await expect(enter).toBeVisible();
    await expect(enter).toContainText(ws.ana.name);
    await expect(page.getByTestId('filter-panel-lead')).toContainText(ws.ana.name);
    await expect(panel.locator('.ui-filter-foot').getByRole('button', { name: 'Save as list', exact: true })).toBeVisible();
    await shot(page, 'lines-offer-1280');
    // Esc y un clic afuera cierran el panel sin entrar.
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await filtersBtn.click();
    await expect(enter).toBeVisible();
    await page.mouse.click(1270, 890);
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('lines-cover')).toHaveCount(0);
    await filtersBtn.click();
    await enter.click();
    await expect(panel).toHaveCount(0);

    const cover = page.getByTestId('lines-cover');
    await expect(cover).toBeVisible();
    await expect(page.getByTestId('lines-cover-note')).toContainText(ws.ana.name);
    // El aviso es un renglón con "Volver"; guardar y volver a lo propio están en Filtros.
    await expect(cover.getByTestId('lines-cover-copy-all')).toHaveCount(0);
    await expect(enter).toHaveCount(0);
    await expect(page.getByTestId('lines-cover-all')).toHaveAttribute('aria-pressed', 'true');
    // La lista de Ana: solo el chat que ella tiene fijado.
    const anaList = cover.getByTestId('lines-cover-list');
    await expect(anaList).toHaveCount(1);
    await expect(anaList).toHaveText(`Activos ${tag}`);
    await anaList.click();
    await expect(anaList).toHaveAttribute('aria-pressed', 'true');
    await expect(chatList.getByText(`Beta ${tag}`)).toHaveCount(0);
    await expect(chatList.getByText(`Alfa ${tag}`).first()).toBeVisible();
    await shot(page, 'lines-cover-list-1280');

    // Filtros, mirando lo de Ana: arriba "Volver a mi organización" y, donde va "Guardar como lista", "Guardar en mis listas".
    await filtersBtn.click();
    const lead = page.getByTestId('filter-panel-lead');
    await expect(lead.getByTestId('lines-cover-leave')).toBeVisible();
    await expect(lead.getByTestId('lines-cover-copy-all')).toBeVisible();
    await expect(panel.locator('.ui-filter-foot').getByTestId('lines-cover-copy-all')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Save as list', exact: true })).toHaveCount(0);
    await shot(page, 'lines-cover-filters-1280');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(cover).toBeVisible();

    // La carpeta de Ana: el chat que ella guardó ahí.
    await page.getByTestId('lines-cover-all').click();
    await expect(chatList.getByText(`Beta ${tag}`).first()).toBeVisible();
    const anaFolder = cover.getByTestId('lines-cover-folder');
    await expect(anaFolder).toHaveCount(1);
    await expect(anaFolder).toContainText(`Al día ${tag}`);
    await anaFolder.click();
    await expect(anaFolder).toHaveAttribute('aria-pressed', 'true');
    await expect(chatList.getByText(`Beta ${tag}`)).toHaveCount(0);
    await expect(chatList.getByText(`Alfa ${tag}`).first()).toBeVisible();
    // Para Beto el chat sigue sin carpeta: lo de Ana no pasó a ser suyo.
    expect((await sql('SELECT COUNT(*) AS c FROM groups_chat_folders WHERE person_id = ?', [ws.beto.id]))[0].c).toBe(0);

    // Se recuerda al recargar; con teclado se sale desde el "Volver" del aviso, y desde Filtros también.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(cover).toBeVisible({ timeout: 30_000 });
    const exit = page.getByTestId('lines-cover-exit');
    await exit.focus();
    await page.keyboard.press('Enter');
    await expect(cover).toHaveCount(0);
    await expect(chatList.getByText(`Beta ${tag}`).first()).toBeVisible();
    await filtersBtn.click();
    await enter.click();
    await expect(cover).toBeVisible();
    await filtersBtn.click();
    await page.getByTestId('lines-cover-leave').click();
    await expect(panel).toHaveCount(0);
    await expect(cover).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(chatList.getByText(`Beta ${tag}`).first()).toBeVisible({ timeout: 30_000 });
    await expect(cover).toHaveCount(0);
    expect(((await (await beto.request.get('/api/groups/lists')).json()) as { lists: unknown[] }).lists).toEqual([]);

    // "Guardar en mis listas": la organización de Ana pasa a ser listas y carpetas de Beto; la de Ana queda igual.
    await filtersBtn.click();
    await enter.click();
    await expect(cover).toBeVisible();
    await filtersBtn.click();
    await page.getByTestId('lines-cover-copy-all').click();
    await expect(cover).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Saved lists' }).getByRole('link', { name: `Activos ${tag}`, exact: true })).toHaveCount(1);
    await expect
      .poll(async () => ((await (await beto.request.get('/api/groups/lists')).json()) as { lists: Array<{ name: string; ownerId: string; shared: boolean; filters: { lines?: string[] } }> }).lists)
      .toEqual([expect.objectContaining({ name: `Activos ${tag}`, ownerId: ws.beto.id, shared: false, filters: expect.objectContaining({ pinned: 'yes', lines: [line] }) })]);
    const anaLists = ((await (await ana.request.get('/api/groups/lists')).json()) as { lists: Array<{ name: string; ownerId: string; filters: unknown }> }).lists;
    expect(anaLists).toEqual([expect.objectContaining({ name: `Activos ${tag}`, ownerId: ws.ana.id, filters: { pinned: 'yes' } })]);
    const betoFolders = async () => ((await (await beto.request.get('/api/groups/folders')).json()) as { folders: Array<{ id: string; name: string; chats: number }> }).folders;
    await expect.poll(async () => (await betoFolders()).map((f) => [f.name, f.chats])).toEqual([[`Al día ${tag}`, 1]]);
    // Beto cambia su copia a gusto: edita la lista, la borra, vacía y borra la carpeta. Lo de Ana queda igual.
    const anaBefore = JSON.stringify([
      await sql('SELECT * FROM groups_saved_lists WHERE owner_id = ? ORDER BY id', [ws.ana.id]),
      await sql('SELECT * FROM groups_folders WHERE owner_id = ? ORDER BY id', [ws.ana.id]),
      await sql('SELECT * FROM groups_chat_folders WHERE person_id = ? ORDER BY chat_id', [ws.ana.id]),
    ]);
    const [betoList] = ((await (await beto.request.get('/api/groups/lists')).json()) as { lists: Array<{ id: string }> }).lists;
    expect((await beto.request.patch(`/api/groups/lists/${betoList.id}`, { data: { name: `Míos ${tag}`, filters: { lines: [line], unread: 'yes' } } })).ok()).toBe(true);
    expect((await beto.request.delete(`/api/groups/lists/${betoList.id}`)).ok()).toBe(true);
    expect((await beto.request.post('/api/groups/chats/bulk', { data: { ids: [alfa], action: 'folder', folderId: null } })).ok()).toBe(true);
    expect((await beto.request.delete(`/api/groups/folders?id=${(await betoFolders())[0].id}`)).ok()).toBe(true);
    // Y con los ids de Ana no puede nada.
    const anaListId = String((await sql('SELECT id FROM groups_saved_lists WHERE owner_id = ?', [ws.ana.id]))[0].id);
    expect((await beto.request.patch(`/api/groups/lists/${anaListId}`, { data: { name: 'x' } })).status()).toBe(404);
    expect((await beto.request.delete(`/api/groups/lists/${anaListId}`)).status()).toBe(404);
    expect(
      JSON.stringify([
        await sql('SELECT * FROM groups_saved_lists WHERE owner_id = ? ORDER BY id', [ws.ana.id]),
        await sql('SELECT * FROM groups_folders WHERE owner_id = ? ORDER BY id', [ws.ana.id]),
        await sql('SELECT * FROM groups_chat_folders WHERE person_id = ? ORDER BY chat_id', [ws.ana.id]),
      ]),
    ).toBe(anaBefore);
    expect(errors).toEqual([]);

    // Los cinco aspectos, claro y oscuro, en el teléfono (con dedo): entra en 390 sin scroll lateral y cada control mide 40px o más.
    const mobile = await phone.newPage();
    const problems: string[] = [];
    for (const look of LOOKS) {
      expect((await phone.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of THEMES) {
        await phone.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        const at = `${look}/${theme}`;
        await mobile.goto(INBOX_ES, { waitUntil: 'networkidle' });
        await expect(mobile.locator('html')).toHaveAttribute('data-look', look);
        await expect(mobile.locator('html')).toHaveAttribute('data-theme', theme);
        const mCover = mobile.getByTestId('lines-cover');
        const mFilters = mobile.getByTestId('lines-filter-button');
        const mPanel = mobile.getByTestId('filter-panel');
        await expect(mFilters).toBeVisible({ timeout: 30_000 });
        if (await mCover.isVisible()) await mobile.getByTestId('lines-cover-exit').tap();
        await expect(mCover).toHaveCount(0);
        // Filtros: la hoja con "Ver como la organiza…" arriba.
        await mFilters.tap();
        const mEnter = mobile.getByTestId('lines-cover-enter');
        await expect(mEnter).toBeVisible();
        const tall = async (id: string, what: string) => {
          const box = await mobile.getByTestId(id).first().boundingBox();
          if (!box || box.height < 40) problems.push(`${at} ${what} mide ${box?.height ?? 0}px`);
        };
        await tall('lines-cover-enter', 'entrar');
        if ((await sideScroll(mobile)) > 0) problems.push(`${at} scroll lateral (filtros)`);
        await shot(mobile, `lines-offer-390-${look}-${theme}`);
        await mEnter.tap();
        await expect(mPanel).toHaveCount(0);
        await expect(mCover).toBeVisible();
        await mCover.getByTestId('lines-cover-list').tap();
        for (const id of ['lines-cover-exit', 'lines-cover-all', 'lines-cover-list', 'lines-cover-folder']) await tall(id, id);
        const fit = await mCover.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.right <= window.innerWidth + 1;
        });
        if (!fit) problems.push(`${at} el bloque se sale de la pantalla`);
        if ((await sideScroll(mobile)) > 0) problems.push(`${at} scroll lateral`);
        await shot(mobile, `lines-cover-390-${look}-${theme}`);
        // Filtros mirando lo de Ana: volver y guardar, de 40px o más, sin salirse de la hoja.
        await mFilters.tap();
        await expect(mobile.getByTestId('lines-cover-leave')).toBeVisible();
        await tall('lines-cover-leave', 'volver (filtros)');
        await tall('lines-cover-copy-all', 'guardar en mis listas');
        const footFits = await mPanel.evaluate((el) => [...el.querySelectorAll('button')].every((b) => b.offsetParent === null || b.getBoundingClientRect().right <= window.innerWidth + 1));
        if (!footFits) problems.push(`${at} un botón de la hoja se sale de la pantalla`);
        if ((await sideScroll(mobile)) > 0) problems.push(`${at} scroll lateral (filtros mirando)`);
        await shot(mobile, `lines-cover-filters-390-${look}-${theme}`);
        await mobile.getByTestId('lines-cover-leave').tap();
        await expect(mPanel).toHaveCount(0);
        await expect(mCover).toHaveCount(0);
      }
    }
    expect(problems).toEqual([]);

    // Sacarle el acceso lo corta: la opción desaparece y la carpeta de Ana ya no responde.
    expect((await boss.request.patch(`/api/groups/numbers/${line}`, { data: { personIds: [] } })).ok()).toBe(true);
    expect(((await (await beto.request.get('/api/groups/cover')).json()) as { lines: unknown[] }).lines).toEqual([]);
    expect((await beto.request.get(`/api/groups/chats?number=${line}&ofolder=${folder.id}`)).status()).toBe(404);
  } finally {
    await phone.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    for (const c of [boss, ana, beto, dora, phone]) await c.close();
  }
});

test('Inbox: Compartidos conmigo se puede ver como lo organiza quien compartió', async ({ browser }) => {
  const tag = uid();
  const ws = await workspace(browser, tag);
  const ana = await as(browser, ws.ana.email);
  const beto = await as(browser, ws.beto.email);
  const dora = await as(browser, ws.dora.email);
  const phone = await as(browser, ws.beto.email, true);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    // El WhatsApp de Ana en Inbox, con tres chats: dos compartidos con Beto y uno que no.
    expect((await ana.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
    await expect.poll(async () => ((await (await ana.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
    const [acc] = await sql("SELECT id, webhook_secret FROM inbox_accounts WHERE owner_id = ? AND kind = 'whatsapp'", [ws.ana.id]);
    const thread = async (name: string, minutesAgo: number) => {
      const p = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
      const res = await ana.request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, {
        data: { events: [{ type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `cvi-${uid()}`, body: 'hola', timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString() }] },
      });
      expect(res.ok(), await res.text()).toBe(true);
      return String((await sql('SELECT id FROM inbox_threads WHERE owner_id = ? AND title = ?', [ws.ana.id, name]))[0].id);
    };
    const viejo = await thread(`Viejo ${tag}`, 90);
    const nuevo = await thread(`Nuevo ${tag}`, 5);
    const privado = await thread(`Privado ${tag}`, 1);
    // Ana tiene fijado el más viejo y lo guarda en una carpeta; el privado, en otra.
    expect((await ana.request.post('/api/inbox/threads', { data: { ids: [viejo, privado], action: 'pin' } })).ok()).toBe(true);
    const mk = async (name: string) => {
      const res = await ana.request.post('/api/inbox/folders', { data: { name } });
      expect(res.status(), await res.text()).toBe(201);
      return ((await res.json()) as { folder: { id: string } }).folder.id;
    };
    const carpeta = await mk(`Clientes ${tag}`);
    const otra = await mk(`Mías ${tag}`);
    expect((await ana.request.post('/api/inbox/threads', { data: { ids: [viejo], action: 'addFolder', folderId: carpeta } })).ok()).toBe(true);
    expect((await ana.request.post('/api/inbox/threads', { data: { ids: [privado], action: 'addFolder', folderId: otra } })).ok()).toBe(true);
    for (const id of [viejo, nuevo]) {
      const res = await ana.request.post('/api/inbox/team', { data: { op: 'share', thread: id, userIds: [ws.beto.id] } });
      expect(res.ok(), await res.text()).toBe(true);
    }

    // Lo que le llega a cada persona: a Beto, solo lo de los dos hilos compartidos; a Dora, nada.
    const mine = ((await (await beto.request.get('/api/inbox/team')).json()) as { shared: Array<{ threadId: string; ownerPinned: boolean; ownerFolders: string[] }> }).shared;
    expect(mine.map((x) => [x.threadId, x.ownerPinned, x.ownerFolders])).toEqual([
      [nuevo, false, []],
      [viejo, true, [`Clientes ${tag}`]],
    ]);
    expect(JSON.stringify(mine)).not.toContain(`Mías ${tag}`);
    expect(((await (await dora.request.get('/api/inbox/team')).json()) as { shared: unknown[] }).shared).toEqual([]);

    const page = await beto.newPage();
    await page.goto('/en/app/inbox/shared', { waitUntil: 'networkidle' });
    const rows = page.getByTestId('inbox-shared-row');
    await expect(rows).toHaveCount(2, { timeout: FIRST });
    // Por actividad: el más nuevo arriba. Como lo tiene Ana: su fijado primero, con su carpeta.
    await expect(rows.first()).toHaveAttribute('data-thread', nuevo);
    // Un solo botón, "Order": abre un menú con las opciones (Esc y un clic afuera lo cierran).
    const toggle = page.getByTestId('inbox-shared-owner-order');
    const menu = page.getByTestId('context-menu');
    const item = (key: string) => menu.locator(`[data-key="${key}"]`);
    await expect(toggle).toHaveAttribute('data-on', '0');
    await expect(page.getByTestId('inbox-shared-owner-copy')).toHaveCount(0);
    // Con next dev el primer clic puede llegar antes de que la página hidrate: se reintenta hasta que abre.
    await expect(async () => {
      await toggle.click();
      await expect(item('on')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: FIRST });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await toggle.click();
    await expect(menu).toBeVisible();
    await page.mouse.click(1270, 890);
    await expect(menu).toHaveCount(0);
    await toggle.click();
    await item('on').click();
    await expect(toggle).toHaveAttribute('data-on', '1');
    await expect(rows.first()).toHaveAttribute('data-thread', viejo);
    await expect(rows.first()).toHaveAttribute('data-owner-pinned', '1');
    await expect(rows.first().getByTestId('inbox-shared-owner-folders')).toContainText(`Clientes ${tag}`);
    await expect(page.getByTestId('inbox-shared-owner-help')).toBeVisible();
    // Con el orden de Ana puesto, el botón lo dice; en el menú va primero volver (reversible) y después guardar.
    await expect(toggle).toContainText(':');
    await toggle.click();
    await expect(item('save')).toBeVisible();
    await expect(item('off')).toBeVisible();
    await expect(menu.locator('[data-key]').first()).toHaveAttribute('data-key', 'off');
    await shot(page, 'inbox-shared-1280');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    // Se recuerda al recargar y se apaga con el teclado.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(toggle).toHaveAttribute('data-on', '1', { timeout: 30_000 });
    await expect(rows.first()).toHaveAttribute('data-thread', viejo);
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(item('off')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('data-on', '0');
    await expect(rows.first()).toHaveAttribute('data-thread', nuevo);
    await expect(page.getByTestId('inbox-shared-owner-folders')).toHaveCount(0);

    // Mi orden: copiar el de Ana y cambiarlo. Los fijados de Ana no se tocan.
    await toggle.click();
    await item('on').click();
    await toggle.click();
    await item('save').click();
    await expect(toggle).toHaveAttribute('data-on', '0');
    await expect(rows.first()).toHaveAttribute('data-thread', viejo);
    await expect(rows.first()).toHaveAttribute('data-my-pinned', '1');
    const myPin = (id: string) => page.locator('.ib-shared-item', { has: page.locator(`[data-thread="${id}"]`) }).getByTestId('inbox-shared-mypin');
    await expect(myPin(viejo)).toHaveAttribute('aria-pressed', 'true');
    await myPin(viejo).click();
    await expect(rows.first()).toHaveAttribute('data-thread', nuevo);
    await myPin(nuevo).focus();
    await page.keyboard.press('Enter');
    await expect(myPin(nuevo)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await sql('SELECT thread_id FROM inbox_thread_shares WHERE user_id = ? AND pinned_at IS NOT NULL', [ws.beto.id])).map((r) => r.thread_id)).toEqual([nuevo]);
    const anaPins = (await sql('SELECT id FROM inbox_threads WHERE owner_id = ? AND pinned_at IS NOT NULL ORDER BY id', [ws.ana.id])).map((r) => String(r.id));
    expect(anaPins).toEqual([viejo, privado].sort());
    await page.reload({ waitUntil: 'networkidle' });
    await expect(rows.first()).toHaveAttribute('data-thread', nuevo, { timeout: 30_000 });
    await shot(page, 'inbox-shared-mine-1280');
    // Con un orden propio que cambiaría, guardar el de Ana pregunta antes; cancelar deja el propio como estaba.
    await toggle.click();
    await item('on').click();
    await toggle.click();
    await item('save').click();
    await expect(page.getByTestId('confirm-dialog-cancel')).toBeVisible();
    await page.getByTestId('confirm-dialog-cancel').click();
    await expect(page.getByTestId('confirm-dialog-cancel')).toBeHidden();
    expect((await sql('SELECT thread_id FROM inbox_thread_shares WHERE user_id = ? AND pinned_at IS NOT NULL', [ws.beto.id])).map((r) => r.thread_id)).toEqual([nuevo]);
    await toggle.click();
    await item('off').click();
    await expect(toggle).toHaveAttribute('data-on', '0');

    // Los cinco aspectos, claro y oscuro, en el teléfono.
    const mobile = await phone.newPage();
    const problems: string[] = [];
    for (const look of LOOKS) {
      expect((await phone.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of THEMES) {
        await phone.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        const at = `${look}/${theme}`;
        await mobile.goto('/en/app/inbox/shared', { waitUntil: 'networkidle' });
        await expect(mobile.locator('html')).toHaveAttribute('data-look', look);
        const mToggle = mobile.getByTestId('inbox-shared-owner-order');
        await expect(mToggle).toBeVisible({ timeout: 30_000 });
        const mMenu = mobile.getByTestId('context-menu');
        const mItem = (key: string) => mMenu.locator(`[data-key="${key}"]`);
        if ((await mToggle.getAttribute('data-on')) === '1') {
          await mToggle.tap();
          await mItem('off').tap();
        }
        await expect(mToggle).toHaveAttribute('data-on', '0');
        const pin = await mobile.getByTestId('inbox-shared-mypin').first().boundingBox();
        if (!pin || pin.height < 40 || pin.width < 40) problems.push(`${at} fijar mide ${pin?.width ?? 0}x${pin?.height ?? 0}px`);
        if ((await sideScroll(mobile)) > 0) problems.push(`${at} scroll lateral (mi orden)`);
        await shot(mobile, `inbox-shared-mine-390-${look}-${theme}`);
        await mToggle.tap();
        await mItem('on').tap();
        await expect(mToggle).toHaveAttribute('data-on', '1');
        await expect(mobile.getByTestId('inbox-shared-row').first()).toHaveAttribute('data-thread', viejo);
        const box = await mToggle.boundingBox();
        if (!box || box.height < 40) problems.push(`${at} botón mide ${box?.height ?? 0}px`);
        await mToggle.tap();
        for (const key of ['save', 'off']) {
          const b = await mItem(key).boundingBox();
          if (!b || b.height < 40) problems.push(`${at} menú ${key} mide ${b?.height ?? 0}px`);
          if (b && b.x + b.width > 391) problems.push(`${at} menú ${key} se sale de la pantalla`);
        }
        if ((await sideScroll(mobile)) > 0) problems.push(`${at} scroll lateral`);
        await shot(mobile, `inbox-shared-390-${look}-${theme}`);
        await mobile.keyboard.press('Escape');
        await expect(mMenu).toHaveCount(0);
      }
    }
    expect(problems).toEqual([]);

    // Dejar de compartir el fijado: ya no hay nada de Ana para mostrar y el botón se va.
    expect((await ana.request.post('/api/inbox/team', { data: { op: 'unshare', thread: viejo, userId: ws.beto.id } })).ok()).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(rows).toHaveCount(1, { timeout: 30_000 });
    await expect(toggle).toHaveCount(0);
  } finally {
    await phone.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    for (const c of [ana, beto, dora, phone]) await c.close();
  }
});
