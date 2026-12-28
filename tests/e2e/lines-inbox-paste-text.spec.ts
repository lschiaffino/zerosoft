import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Pegar en el campo del chat lo copiado de Excel, Word o Google Docs pega el texto, en Lines y en Inbox: esas apps
 * ponen en el portapapeles el texto y una imagen de lo copiado, y antes se adjuntaba la imagen (la tabla salía como
 * foto). Una captura de pantalla (solo la imagen) se sigue adjuntando. WhatsApp falso; nombres inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('paste-text');
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const CELLS = 'Producto\tPrecio\nAlfajor\t1200';

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `pt-${uid()}`,
  body: 'Me pasás los precios?',
  timestamp: new Date(Date.now() - 5_000).toISOString(),
});

/**
 * Pega en el campo un portapapeles con la imagen y, si viene, el texto (como Excel). Si la app no frena el pegado,
 * hace lo que haría el navegador: escribe el texto. Devuelve si la app lo frenó.
 */
async function paste(page: Page, text: string | null): Promise<boolean> {
  return page.getByTestId('composer-input').evaluate(async (el, text) => {
    const area = el as HTMLTextAreaElement;
    // Una imagen de verdad (como la que pone Excel o una captura).
    const file = await new Promise<File>((resolve) => {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 24;
      const g = c.getContext('2d')!;
      g.fillStyle = '#2a7';
      g.fillRect(0, 0, 32, 24);
      c.toBlob((b) => resolve(new File([b!], 'image.png', { type: 'image/png' })), 'image/png');
    });
    area.focus();
    const dt = new DataTransfer();
    if (text !== null) {
      dt.setData('text/plain', text);
      dt.setData('text/html', `<table><tr><td>${text}</td></tr></table>`);
    }
    dt.items.add(file);
    const done = area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    if (done && text !== null) document.execCommand('insertText', false, text);
    return !done;
  }, text);
}

async function check(page: Page, baseURL: string, url: string, tag: string) {
  for (const [width, theme] of [[1280, 'light'], [390, 'dark']] as const) {
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const input = page.getByTestId('composer-input');
    await expect(input).toBeVisible({ timeout: 120_000 });
    await expect(input).toBeEditable();

    // Celdas de Excel: texto + imagen → entra el texto, no se abre la vista previa de adjuntos.
    expect(await paste(page, CELLS), `${tag} ${width}: frenó el pegado del texto`).toBe(false);
    await expect(input).toHaveValue(CELLS);
    await expect(page.getByTestId('attach-preview')).toHaveCount(0);
    const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(side, `${tag} ${width}: scroll de costado`).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/paste-text-${tag}-${theme}-${width}.png`, animations: 'disabled' });

    // Una captura (solo la imagen) se sigue adjuntando.
    await input.press('ControlOrMeta+a');
    await input.press('Backspace');
    await expect(input).toHaveValue('');
    expect(await paste(page, null), `${tag} ${width}: la captura no se adjuntó`).toBe(true);
    // La vista previa es un panel que se carga aparte (lazy-panels): en `next dev` la primera vez tarda.
    await expect(page.getByTestId('attach-preview')).toBeVisible({ timeout: 120_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/paste-image-${tag}-${theme}-${width}.png`, animations: 'disabled' });
  }
}

test('Lines: pegar celdas de Excel pega el texto, una captura se adjunta', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Paste ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Paste Lines ${uid()}`)] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);
    await check(page, baseURL!, `/en/app/lines/inbox/${chatId}`, 'lines');
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: pegar celdas de Excel pega el texto, una captura se adjunta', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Paste Inbox ${uid()}`)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);
  await check(page, baseURL!, `/en/app/inbox?t=${threadId}`, 'inbox');
});
