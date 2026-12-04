import { expect, test, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';
import { setTheme } from './responsive-audit';

/**
 * Cambiar el nombre de un grupo de WhatsApp ahí mismo, en Lines y en Inbox (WhatsApp falso): en la info del grupo,
 * un clic en el nombre (o el lápiz de 40 px) abre el campo; Esc lo deja como estaba sin cerrar el panel; Enter guarda
 * y el nombre nuevo se ve enseguida en el panel, el encabezado y la lista, con el aviso en el chat. En los cinco
 * aspectos (claro a 1280, oscuro a 390): botones de 40 px y sin scroll de costado. Nombres inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

async function tall(l: Locator, min = 40) {
  const b = (await l.boundingBox())!;
  expect(b.height).toBeGreaterThanOrEqual(min - 0.5);
  expect(b.width).toBeGreaterThanOrEqual(min - 0.5);
}

const groupMessage = (gid: string, title: string) => ({
  type: 'message',
  chatId: gid,
  isGroup: true,
  chatName: title,
  fromMe: false,
  senderPhone: '15550001977',
  senderName: 'Beto Prueba',
  providerMessageId: `grn-${uid()}`,
  body: '¿Quién viene el sábado?',
  timestamp: new Date(Date.now() - 60_000).toISOString(),
});

/** Un número falso de Lines conectado con un grupo. */
async function linesGroup(request: APIRequestContext, title: string) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Línea ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [groupMessage(gid, title)] } });
  expect(res.ok()).toBe(true);
}

/** El WhatsApp falso de Inbox conectado con un grupo. */
async function inboxGroup(request: APIRequestContext, title: string) {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [acc] = (await db.execute({ sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'", args: [] })).rows;
    const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [groupMessage(gid, title)] } });
    expect(res.ok()).toBe(true);
  } finally {
    db.close();
  }
}

interface App {
  /** Abre el chat y su info; devuelve el lugar del nombre en el panel. */
  open: () => Promise<Locator>;
  /** El pedido que guarda el nombre (para simular que WhatsApp no lo acepta). */
  save: (url: URL, method: string) => boolean;
  header: () => Locator;
  row: (name: string) => Locator;
  thread: () => Locator;
}

function linesApp(page: Page, title: string): App {
  let url = '';
  return {
    open: async () => {
      if (!url) {
        await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
        const link = page.getByRole('link', { name: new RegExp(title) }).first();
        await expect(link).toBeVisible({ timeout: 90_000 });
        url = (await link.getAttribute('href'))!;
      }
      await page.goto(url, { waitUntil: 'networkidle' });
      const head = page.locator('.gr-details.is-open .wa-details-head');
      const avatar = page.locator('.wa-head-avatar');
      // Solo se toca si el panel está cerrado (un segundo clic lo cerraría); antes de hidratar el clic no hace nada.
      await expect(async () => {
        if ((await avatar.getAttribute('aria-expanded')) !== 'true') await avatar.click();
        await expect(head).toBeVisible({ timeout: 5_000 });
      }).toPass({ timeout: 30_000 });
      return head;
    },
    save: (url, method) => method === 'PATCH' && /^\/api\/groups\/chats\/[^/]+$/.test(url.pathname),
    header: () => page.locator('.gr-thread-head .gr-thread-title h2'),
    row: (name) => page.getByRole('link', { name: new RegExp(name) }),
    thread: () => page.locator('.wa-messages'),
  };
}

function inboxApp(page: Page, title: string): App {
  return {
    open: async () => {
      await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
      const panel = page.locator('.ib-wa-details');
      await expect(async () => {
        if (!(await page.locator('.ib-wa-thread').isVisible())) await page.locator('.ib-item', { hasText: title }).first().locator('.ib-row-btn').click();
        if (!(await panel.isVisible())) await page.locator('.ib-wa-thread .wa-head-who').click();
        await expect(panel).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
      return panel.locator('.ib-wa-hero');
    },
    save: (url, method) => method === 'POST' && /^\/api\/inbox\/threads\/[^/]+\/wa$/.test(url.pathname),
    header: () => page.locator('.ib-wa-thread .wa-head-who h2'),
    row: (name) => page.locator('.ib-item', { hasText: name }),
    thread: () => page.locator('.ib-wa-thread'),
  };
}

/** Clic en el nombre, Esc, y después el lápiz y Enter: el nombre nuevo enseguida en todos lados. */
async function renameFlow(page: Page, app: App, title: string) {
  const hero = await app.open();
  const name = hero.getByTestId('group-name');
  await expect(name).toHaveText(title);
  await tall(name.getByTestId('group-name-edit'));

  // Un clic en el nombre abre el campo; Esc lo deja como estaba y el panel sigue abierto.
  await name.getByTestId('group-name-text').click();
  const field = hero.getByTestId('group-name-form').locator('input');
  await expect(field).toBeFocused();
  await field.fill('No va');
  await field.press('Escape');
  await expect(hero.getByTestId('group-name-form')).toHaveCount(0);
  await expect(hero.getByTestId('group-name')).toHaveText(title);
  await expect(hero).toBeVisible();

  // El lápiz, y Enter guarda: el panel, el encabezado y la lista con el nombre nuevo, y el aviso en el chat.
  const renamed = `${title} 2027`;
  await hero.getByTestId('group-name-edit').click();
  await expect(field).toBeFocused();
  for (const b of await hero.getByTestId('group-name-form').locator('button').all()) await tall(b);
  await field.fill(renamed);
  await field.press('Enter');
  await expect(hero.getByTestId('group-name')).toHaveText(renamed);
  await expect(app.header()).toHaveText(renamed);
  await expect(app.thread().getByTestId('wa-group-event').filter({ hasText: `You changed the group name to “${renamed}”` })).toHaveCount(1, { timeout: 20_000 });
  await expect(app.row(renamed).first()).toBeVisible({ timeout: 20_000 });
  await noSideScroll(page);

  // WhatsApp no lo acepta (la línea no es admin): el nombre nuevo se ve mientras tanto y vuelve el de antes, con el motivo.
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route((u) => app.save(u, 'PATCH') || app.save(u, 'POST'), async (route) => {
    if (!app.save(new URL(route.request().url()), route.request().method())) return route.fallback();
    await held;
    await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'not_group_admin' }) });
  });
  await hero.getByTestId('group-name-edit').click();
  await field.fill(`${title} sin permiso`);
  await field.press('Enter');
  await expect(app.header()).toHaveText(`${title} sin permiso`);
  await expect(hero.getByTestId('group-name-edit')).toBeDisabled();
  release();
  await expect(hero.getByTestId('group-name')).toHaveText(renamed);
  await expect(app.header()).toHaveText(renamed);
  await expect(page.getByText(/Only group admins can/).first()).toBeVisible();
  // El foco vuelve al lápiz (un segundo Esc no cierra el panel sin querer).
  await expect(hero.getByTestId('group-name-edit')).toBeFocused();
  await page.unrouteAll({ behavior: 'wait' });
  return renamed;
}

/** En cada aspecto: el nombre y su lápiz de 40 px, el campo dentro de la pantalla, sin scroll de costado; Esc lo cierra. */
async function everyLook(page: Page, context: BrowserContext, baseURL: string, request: APIRequestContext, app: App, name: string) {
  try {
    for (const look of LOOKS) {
      for (const [theme, width] of [['light', 1280], ['dark', 390]] as const) {
        expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await setTheme(context, baseURL, theme);
        await page.setViewportSize({ width, height: width > 500 ? 860 : 844 });
        const hero = await app.open();
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(hero.getByTestId('group-name')).toHaveText(name);
        await tall(hero.getByTestId('group-name-edit'));
        await tall(hero.getByTestId('group-name-text'), 40);
        await hero.getByTestId('group-name-edit').click();
        const field = hero.getByTestId('group-name-form').locator('input');
        await expect(field).toBeFocused();
        const box = (await field.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        await noSideScroll(page);
        await field.press('Escape');
        await expect(hero.getByTestId('group-name')).toHaveText(name);
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
    await setTheme(context, baseURL, 'light');
  }
}

test('Lines: el nombre del grupo se cambia ahí mismo, con Esc y Enter, en los cinco aspectos', async ({ page, context, baseURL, request }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  const title = `Club ${uid()}`;
  await linesGroup(request, title);
  await page.setViewportSize({ width: 1280, height: 860 });
  const app = linesApp(page, title);
  const renamed = await renameFlow(page, app, title);
  await everyLook(page, context, baseURL!, request, app, renamed);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox: el nombre del grupo se cambia ahí mismo, con Esc y Enter, en los cinco aspectos', async ({ page, context, baseURL, request }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  const title = `Peña ${uid()}`;
  await inboxGroup(request, title);
  await page.setViewportSize({ width: 1280, height: 860 });
  const app = inboxApp(page, title);
  const renamed = await renameFlow(page, app, title);
  await everyLook(page, context, baseURL!, request, app, renamed);
  expect(errors, errors.join('\n')).toEqual([]);
});
