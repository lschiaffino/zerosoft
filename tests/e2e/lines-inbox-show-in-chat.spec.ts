import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { detailsTab } from './helpers/details-tab';
import { switchLook } from './helpers/look';

/**
 * "Mostrar en el chat" en la pestaña Archivos (components/groups/wa/SharedMedia.tsx), en Lines y en Inbox: cada
 * documento y cada link tiene un botón que lleva al mensaje donde llegó y lo marca, como "Show in conversation" de
 * Missive. A 390 el panel tapa el chat y se cierra para ver el mensaje. El botón mide 40px o más en los cinco
 * aspectos y la hoja no se desplaza de costado.
 * Cuenta propia: el chat sembrado no se mezcla con la cuenta demo.
 *
 * Nombres, números y textos inventados. SIC_SHOTS=<carpeta> guarda capturas.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('lines-inbox-show-in-chat');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'];
type Ev = Record<string, unknown>;

/** Un grupo con el link primero y 40 mensajes después: el link queda fuera de la vista al abrir. */
function groupEvents(tag: string): { gid: string; events: Ev[] } {
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const t0 = Date.now() - 3_600_000;
  const base = (i: number, o: Ev): Ev => ({ type: 'message', chatId: gid, isGroup: true, fromMe: false, senderPhone: phone(), senderName: `Beto ${tag}`, providerMessageId: `sic-${tag}-${i}`, timestamp: new Date(t0 + i * 30_000).toISOString(), ...o });
  return {
    gid,
    events: [
      base(0, { chatName: `Grupo ${tag}`, body: `La receta ${tag}: https://example.test/receta-${tag}` }),
      ...Array.from({ length: 40 }, (_, i) => base(i + 1, { body: `Mensaje ${i + 1} del grupo` })),
    ],
  };
}

async function seedLines(request: APIRequestContext, tag: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Mostrar ${tag}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const g = groupEvents(tag);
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
    const g = groupEvents(tag);
    const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: g.events } });
    expect(res.ok(), await res.text()).toBe(true);
    return String((await db.execute({ sql: 'SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', args: [String(acc.id), g.gid] })).rows[0].id);
  } finally {
    db.close();
  }
}

type App = 'lines' | 'inbox';
const url = (app: App, id: string) => (app === 'lines' ? `/en/app/lines/inbox/${id}` : `/en/app/inbox?t=${id}`);
const panelSel = (app: App) => (app === 'lines' ? '.gr-details' : '.ib-wa-details');
const openDetails = (page: Page, app: App) => (app === 'lines' ? page.locator('.gr-thread-head .wa-head-avatar').first().click() : page.locator('.ib-wa-thread .wa-head-who').first().click());

async function openLinks(page: Page, app: App, id: string, tag: string) {
  await page.goto(url(app, id), { waitUntil: 'networkidle' });
  await expect(page.locator('.gr-msg').filter({ hasText: 'Mensaje 40 del grupo' })).toBeVisible({ timeout: 60_000 });
  // El botón abre y cierra el panel: se vuelve a tocar solo si un rato después todavía no hay pestañas (antes de
  // hidratar no hace nada; con `next dev` el panel tarda en llegar y un segundo toque lo cerraría).
  const tab = page.locator('[role="tab"][data-details-tab="media"]:visible').first();
  for (let i = 0; i < 3 && !(await tab.isVisible()); i++) {
    await openDetails(page, app);
    await tab.waitFor({ state: 'visible', timeout: 45_000 }).catch(() => undefined);
  }
  await detailsTab(page, 'media');
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const shared = page.locator(panelSel(app)).getByTestId('details-shared');
  await shared.getByRole('button', { name: 'Links', exact: true }).click();
  await expect(shared.getByRole('link', { name: new RegExp(`example\\.test/receta-${tag}`) })).toBeVisible();
  return shared;
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string) {
  const dir = process.env.SIC_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

for (const app of ['lines', 'inbox'] as const) {
  for (const [width, scheme] of [
    [1280, 'light'],
    [390, 'dark'],
  ] as const) {
    test(`${app}: Files › Links › Show in chat goes to the message (${width}px, ${scheme})`, async ({ page, request }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: scheme });
      const tag = uid();
      const id = app === 'lines' ? await seedLines(request, tag) : await seedInbox(request, tag);

      const shared = await openLinks(page, app, id, tag);
      const target = page.locator('.gr-msg').filter({ hasText: `La receta ${tag}` });
      // El chat sembrado está sin leer y abre en el separador de no leídos (arriba de todo): se baja al último mensaje
      // para que el del link quede fuera de la vista.
      await page.locator('.gr-msg').filter({ hasText: 'Mensaje 40 del grupo' }).scrollIntoViewIfNeeded();
      await expect(target).not.toBeInViewport();
      const go = shared.getByRole('button', { name: new RegExp(`Show example\\.test/receta-${tag} in the chat`) });
      await expect(go).toHaveAttribute('title', 'Show in chat');
      const box = await go.boundingBox();
      expect(box && box.width >= 40 && box.height >= 40).toBe(true);
      await shot(page, `${app}-${width}-${scheme}-links`);
      await noSideScroll(page);

      await go.click();
      await expect(target).toHaveClass(/is-target/, { timeout: 30_000 });
      await expect(target).toBeInViewport();
      // A 390 el panel tapaba el chat: se cierra para ver el mensaje.
      if (width === 390) await expect(page.locator(panelSel(app)).getByTestId('details-shared')).toBeHidden();
      await shot(page, `${app}-${width}-${scheme}-after`);
      expect(errors).toEqual([]);
    });
  }

  test(`${app}: Show in chat in the five looks at 390`, async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const tag = uid();
    const id = app === 'lines' ? await seedLines(request, tag) : await seedInbox(request, tag);
    try {
      for (const look of LOOKS) {
        await switchLook(page, look);
        const shared = await openLinks(page, app, id, tag);
        const go = shared.getByTestId('shared-show-in-chat').first();
        const box = await go.boundingBox();
        expect(box && box.width >= 40 && box.height >= 40, look).toBe(true);
        // La fila del link y el botón entran en el ancho, sin cortarse.
        const row = await shared.getByRole('link', { name: new RegExp(`example\\.test/receta-${tag}`) }).boundingBox();
        expect(row && box && row.x + row.width <= box.x + 1 && box.x + box.width <= 390, look).toBe(true);
        await noSideScroll(page);
        await shot(page, `${app}-390-${look}`);
      }
    } finally {
      await switchLook(page, 'current');
    }
  });
}
