import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Copiar foto" en el menú de un mensaje con foto, en Lines y en Inbox (WhatsApp falso), como la app de escritorio de
 * WhatsApp: la foto va al portapapeles como PNG (components/groups/wa/copy-image.ts) y avisa con un toast. Un mensaje de
 * texto no tiene la opción. El portapapeles se observa con un doble de navigator.clipboard.write (el de Chromium sin
 * pantalla no deja leer imágenes de forma estable). A 1280 claro y 390 oscuro; el menú cierra con Esc.
 * Cuenta propia; nombres, números y textos inventados. E2E_SHOTS_DIR=<carpeta> guarda capturas.
 */

test.describe.configure({ timeout: 240_000 });

const email = ownWorkspace('wa-copy-photo');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
type App = 'lines' | 'inbox';
type Copied = { types: string[]; type: string; size: number };

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un chat con una foto (con epígrafe) y un texto. Lines guarda la foto como "evo:<id>" y la baja; Inbox con fetchRef. */
function events(app: App, tag: string) {
  const p = phone();
  const chatId = `${p}@s.whatsapp.net`;
  const pid = `img-cp-${tag}`;
  const t0 = Date.now() - 3_600_000;
  const base = { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: p, senderName: `Dora ${tag}` };
  return {
    chatId,
    pid,
    events: [
      {
        ...base,
        providerMessageId: pid,
        body: `Foto ${tag}`,
        media: { url: app === 'lines' ? `evo:${pid}` : '', type: 'image/png', name: '', fetchRef: { providerMessageId: pid, chatId, fromMe: false }, info: { kind: 'image', width: 480, height: 320 } },
        timestamp: new Date(t0).toISOString(),
      },
      { ...base, providerMessageId: `txt-cp-${tag}`, body: `Texto ${tag}`, timestamp: new Date(t0 + 30_000).toISOString() },
    ],
  };
}

async function seed(app: App, request: APIRequestContext, tag: string): Promise<string> {
  const e = events(app, tag);
  if (app === 'lines') {
    const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Copiar ${tag}` } });
    expect(created.ok(), await created.text()).toBe(true);
    const { id: numberId } = (await created.json()) as { id: string };
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: e.events } });
    expect(res.ok(), await res.text()).toBe(true);
    // La foto queda bajada (ya no "evo:"), como la ve la persona.
    await expect
      .poll(async () => String((await sql('SELECT media_url FROM groups_messages WHERE provider_message_id = ?', [e.pid]))[0]?.media_url ?? 'x'), { timeout: 20_000 })
      .not.toMatch(/^(evo:.*|x)?$/);
    return String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, e.chatId]))[0].id);
  }
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: e.events } });
  expect(res.ok(), await res.text()).toBe(true);
  return String((await sql('SELECT thread_id FROM inbox_messages WHERE external_id = ?', [e.pid]))[0].thread_id);
}

/** Doble del portapapeles: guarda lo que se escribió (tipos, tipo y tamaño del blob). */
async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: Copied[] };
    w.__copied = [];
    Object.defineProperty(navigator.clipboard, 'write', {
      configurable: true,
      value: async (items: ClipboardItem[]) => {
        for (const it of items) {
          const blob = await it.getType('image/png');
          w.__copied.push({ types: [...it.types], type: blob.type, size: blob.size });
        }
      },
    });
  });
}

const copied = (page: Page) => page.evaluate(() => (window as unknown as { __copied: Copied[] }).__copied);

async function openMenu(page: Page, msg: Locator) {
  await msg.locator('.gr-bubble').first().click({ button: 'right' });
  const menu = page.locator('.gr-menu-list.is-portal[role="menu"]');
  await expect(menu).toBeVisible();
  return menu;
}

for (const app of ['lines', 'inbox'] as const) {
  test(`${app}: Copy photo puts the photo on the clipboard as PNG`, async ({ page, request, baseURL }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.route('**/_next/webpack-hmr', (r) => r.abort());
    await stubClipboard(page);
    const tag = uid();
    const id = await seed(app, request, tag);
    for (const [width, theme] of [
      [1280, 'light'],
      [390, 'dark'],
    ] as const) {
      await test.step(`${width}/${theme}`, async () => {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
        await page.goto(app === 'lines' ? `/en/app/lines/inbox/${id}` : `/en/app/inbox?t=${id}`, { waitUntil: 'domcontentloaded' });
        const photo = page.getByTestId('wa-message').filter({ has: page.locator('img') }).filter({ hasText: `Foto ${tag}` });
        await expect(photo).toBeVisible({ timeout: 60_000 });

        // Un texto no tiene "Copiar foto".
        const text = page.getByTestId('wa-message').filter({ hasText: `Texto ${tag}` });
        let menu = await openMenu(page, text);
        await expect(menu.locator('[data-key="copy"]')).toBeVisible();
        await expect(menu.locator('[data-key="copyImage"]')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);

        // La foto: "Copiar foto" justo después de "Copiar" (el epígrafe), y deja un PNG en el portapapeles.
        const before = (await copied(page)).length;
        menu = await openMenu(page, photo);
        const keys = await menu.getByRole('menuitem').evaluateAll((els) => els.map((el) => el.getAttribute('data-key')));
        expect(keys.indexOf('copyImage'), keys.join(',')).toBe(keys.indexOf('copy') + 1);
        const box = (await menu.boundingBox())!;
        expect(box.x >= 0 && box.x + box.width <= width, `${box.x} ${box.width}`).toBe(true);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-copy-photo-${app}-${width}-${theme}.png` });
        await menu.locator('[data-key="copyImage"]').click();
        await expect(menu).toHaveCount(0);
        await expect.poll(async () => (await copied(page)).length, { timeout: 15_000 }).toBe(before + 1);
        const last = (await copied(page)).at(-1)!;
        expect(last.types).toEqual(['image/png']);
        expect(last.type).toBe('image/png');
        expect(last.size).toBeGreaterThan(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  });
}
