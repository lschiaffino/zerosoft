import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { detailsTab } from './helpers/details-tab';
import { switchLook } from './helpers/look';

/**
 * "Mostrar en el chat" en el visor de fotos y videos (components/groups/wa/MediaViewer.tsx), en Lines y en Inbox, como
 * el de WhatsApp Web: desde la foto que se está viendo (también después de recorrer el visor con las flechas) cierra el
 * visor y va al mensaje, marcado. Se abre desde el chat y desde la pestaña Archivos de la info; a 390 la info tapa el
 * chat y se cierra. El botón mide 40px o más en los cinco aspectos y la hoja no se desplaza de costado.
 * Cuenta propia: el chat sembrado no se mezcla con la cuenta demo.
 *
 * Nombres, números y textos inventados. VSC_SHOTS=<carpeta> guarda capturas.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('lines-inbox-viewer-show-in-chat');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'];
type Ev = Record<string, unknown>;
type App = 'lines' | 'inbox';

/** Un grupo con una foto, 40 mensajes y otra foto al final: la primera queda fuera de la vista al abrir. */
function groupEvents(app: App, tag: string): { gid: string; events: Ev[] } {
  const gid = `1203631${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const t0 = Date.now() - 3_600_000;
  const base = (i: number, o: Ev): Ev => ({ type: 'message', chatId: gid, chatName: `Grupo ${tag}`, isGroup: true, fromMe: false, senderPhone: phone(), senderName: `Beto ${tag}`, providerMessageId: `vsc-${tag}-${i}`, timestamp: new Date(t0 + i * 30_000).toISOString(), ...o });
  // Lines guarda el archivo como "evo:<id>" y lo baja del proveedor al abrirlo; Inbox lo baja con fetchRef.
  const photo = (i: number, body: string): Ev => {
    const pid = `img-vsc-${tag}-${i}`;
    return base(i, { providerMessageId: pid, body, media: { url: app === 'lines' ? `evo:${pid}` : '', type: 'image/png', name: '', fetchRef: { providerMessageId: pid, chatId: gid, fromMe: false }, info: { kind: 'image', width: 480, height: 320 } } });
  };
  return {
    gid,
    events: [
      photo(0, `Foto uno ${tag}`),
      ...Array.from({ length: 40 }, (_, i) => base(i + 1, { body: `Mensaje ${i + 1} del grupo` })),
      photo(41, `Foto dos ${tag}`),
    ],
  };
}

async function seedLines(request: APIRequestContext, tag: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Visor ${tag}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const g = groupEvents('lines', tag);
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: g.events } });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  try {
    return String((await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [numberId, g.gid] })).rows[0].id);
  } finally {
    db.close();
  }
}

async function seedInbox(request: APIRequestContext, tag: string): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [acc] = (await db.execute({ sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", args: [email] })).rows;
    const g = groupEvents('inbox', tag);
    const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: g.events } });
    expect(res.ok(), await res.text()).toBe(true);
    return String((await db.execute({ sql: 'SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', args: [String(acc.id), g.gid] })).rows[0].id);
  } finally {
    db.close();
  }
}

const url = (app: App, id: string) => (app === 'lines' ? `/en/app/lines/inbox/${id}` : `/en/app/inbox?t=${id}`);
const panelSel = (app: App) => (app === 'lines' ? '.gr-details' : '.ib-wa-details');
const openDetails = (page: Page, app: App) => (app === 'lines' ? page.locator('.gr-thread-head .wa-head-avatar').first().click() : page.locator('.ib-wa-thread .wa-head-who').first().click());

/** Abre el chat abajo de todo: sembrado sin leer, abre en el separador de no leídos y se baja al último mensaje. */
async function openChat(page: Page, app: App, id: string, tag: string) {
  await page.goto(url(app, id), { waitUntil: 'networkidle' });
  const last = page.locator('.gr-msg').filter({ hasText: `Foto dos ${tag}` });
  await expect(last).toBeVisible({ timeout: 60_000 });
  await last.scrollIntoViewIfNeeded();
  const first = page.locator('.gr-msg').filter({ hasText: `Foto uno ${tag}` });
  await expect(first).not.toBeInViewport();
  return { first, last };
}

async function openFiles(page: Page, app: App) {
  // El botón abre y cierra el panel: se vuelve a tocar solo si un rato después todavía no hay pestañas.
  const tab = page.locator('[role="tab"][data-details-tab="media"]:visible').first();
  for (let i = 0; i < 3 && !(await tab.isVisible()); i++) {
    await openDetails(page, app);
    await tab.waitFor({ state: 'visible', timeout: 45_000 }).catch(() => undefined);
  }
  await detailsTab(page, 'media');
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  return page.locator(panelSel(app)).getByTestId('details-shared');
}

/** Toca la foto hasta que abre el visor (antes de hidratar, o mientras llega el visor diferido, el toque no hace nada). */
async function openViewer(page: Page, photo: Locator) {
  const viewer = page.getByRole('dialog', { name: 'Media viewer' });
  await expect(async () => {
    if (!(await viewer.isVisible())) await photo.click();
    await expect(viewer).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 120_000 });
  return viewer;
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string) {
  const dir = process.env.VSC_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

for (const app of ['lines', 'inbox'] as const) {
  for (const [width, scheme] of [
    [1280, 'light'],
    [390, 'dark'],
  ] as const) {
    test(`${app}: the viewer's Show in chat goes to the photo's message (${width}px, ${scheme})`, async ({ page, request }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: scheme });
      const tag = uid();
      const id = app === 'lines' ? await seedLines(request, tag) : await seedInbox(request, tag);

      // Desde el chat: se abre la última foto, se vuelve a la primera con ← y de ahí al chat.
      const { first, last } = await openChat(page, app, id, tag);
      const viewer = await openViewer(page, last.locator('button.wa-image'));
      await page.keyboard.press('ArrowLeft');
      await expect(viewer.locator('.wa-viewer-count')).toHaveText('1 / 2');
      const go = viewer.getByTestId('viewer-show-in-chat');
      await expect(go).toHaveAccessibleName('Show in chat');
      const box = await go.boundingBox();
      expect(box && box.width >= 40 && box.height >= 40).toBe(true);
      await noSideScroll(page);
      await shot(page, `${app}-${width}-${scheme}-viewer`);
      await go.click();
      await expect(viewer).toBeHidden();
      await expect(first).toHaveClass(/is-target/, { timeout: 30_000 });
      await expect(first).toBeInViewport();
      await shot(page, `${app}-${width}-${scheme}-after-chat`);

      // Desde Archivos: la foto de la grilla abre el visor y "Mostrar en el chat" lleva al mensaje.
      await last.scrollIntoViewIfNeeded();
      await expect(first).not.toBeInViewport();
      const shared = await openFiles(page, app);
      await openViewer(page, shared.getByRole('button', { name: `Foto uno ${tag}` }));
      await expect(viewer.locator('.wa-viewer-caption')).toHaveText(`Foto uno ${tag}`);
      await viewer.getByTestId('viewer-show-in-chat').click();
      await expect(viewer).toBeHidden();
      await expect(first).toBeInViewport({ timeout: 30_000 });
      // A 390 la info tapaba el chat: se cierra para ver el mensaje.
      if (width === 390) await expect(page.locator(panelSel(app)).getByTestId('details-shared')).toBeHidden();
      await noSideScroll(page);
      await shot(page, `${app}-${width}-${scheme}-after-files`);
      expect(errors).toEqual([]);
    });
  }

  test(`${app}: the viewer's Show in chat in the five looks at 390`, async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const tag = uid();
    const id = app === 'lines' ? await seedLines(request, tag) : await seedInbox(request, tag);
    try {
      for (const look of LOOKS) {
        await switchLook(page, look);
        const { last } = await openChat(page, app, id, tag);
        const viewer = await openViewer(page, last.locator('button.wa-image'));
        const go = viewer.getByTestId('viewer-show-in-chat');
        await expect(go).toBeVisible();
        const box = await go.boundingBox();
        expect(box && box.width >= 40 && box.height >= 40 && box.x + box.width <= 390, look).toBe(true);
        // La cabecera entra en el ancho: cerrar sigue a la vista, a la derecha.
        const close = await viewer.getByRole('button', { name: 'Close', exact: true }).boundingBox();
        expect(close && close.x + close.width <= 390, look).toBe(true);
        await noSideScroll(page);
        await shot(page, `${app}-390-${look}`);
        await page.keyboard.press('Escape');
        await expect(viewer).toBeHidden();
      }
    } finally {
      await switchLook(page, 'current');
    }
  });
}
