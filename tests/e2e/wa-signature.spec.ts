import { expect, test, type APIRequestContext, type Locator, type Page, type Request } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Firmar los mensajes en Lines e Inbox (Ajustes › Visualización › Firmar mis mensajes): con la firma prendida, lo
 * que la persona manda por WhatsApp sale con su nombre en negrita en la primera línea ("*Ana:*"), así el cliente sabe
 * quién del equipo responde. Apagada (por defecto) sale igual que siempre. Deshacer envío devuelve el texto sin la
 * firma. Cuenta propia: el ajuste es de la persona. Contra el WhatsApp falso; nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

const email = ownWorkspace('wa-signature');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const SHOTS = process.env.E2E_SHOTS_DIR;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'];

const inbound = (from: string, tag: string) => [
  { type: 'message', chatId: `${from}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: from, senderName: `Paula ${tag}`, providerMessageId: `sig-${tag}`, body: 'Hola', timestamp: new Date().toISOString() },
];

async function seedLines(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Firma ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const from = phone();
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: inbound(from, uid()) } });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  try {
    const { rows } = await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [numberId, `${from}@s.whatsapp.net`] });
    return `/en/app/lines/inbox/${String(rows[0].id)}`;
  } finally {
    db.close();
  }
}

async function seedInbox(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const { rows } = await db.execute({
      sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?",
      args: [email],
    });
    const from = phone();
    const res = await request.post(`/api/inbox/webhook/${String(rows[0].id)}/${String(rows[0].webhook_secret)}`, { data: { events: inbound(from, uid()) } });
    expect(res.ok(), await res.text()).toBe(true);
    const { rows: t } = await db.execute({ sql: 'SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', args: [String(rows[0].id), `${from}@s.whatsapp.net`] });
    return `/en/app/inbox?t=${String(t[0].id)}`;
  } finally {
    db.close();
  }
}

/** Los POST de envío de la página, con su texto. */
function watchSends(page: Page, path: RegExp): string[] {
  const sends: string[] = [];
  page.on('request', (r: Request) => {
    if (r.method() !== 'POST' || !path.test(new URL(r.url()).pathname)) return;
    sends.push(String(((r.postDataJSON() ?? {}) as { body?: string }).body ?? ''));
  });
  return sends;
}

const bubble = (page: Page, text: string): Locator => page.getByTestId('wa-message').filter({ hasText: text });
const display = async (request: APIRequestContext) => ((await (await request.get('/api/chat-style')).json()) as { display: { signature: string; signatureName: string } }).display;
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const APPS = [
  { app: 'lines', seed: seedLines, field: (p: Page) => p.getByTestId('composer-input'), send: /^\/api\/groups\/chats\/[^/]+\/messages$/ },
  { app: 'inbox', seed: seedInbox, field: (p: Page) => p.getByRole('textbox', { name: 'Message' }), send: /^\/api\/inbox\/threads\/[^/]+\/messages$/ },
] as const;

test('the setting is off by default, turns on with the first name and the name can change', async ({ page, request }) => {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect(page.locator('[data-option="signature-off"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('signature-name')).toHaveCount(0);
  await expect(page.getByTestId('display-sample-signature')).toHaveCount(0);

  // Prendida: el servidor completa el nombre de la cuenta y la vista previa lo muestra arriba del mensaje.
  await page.locator('[data-option="signature-on"]').click();
  await expect(page.locator('[data-option="signature-on"]')).toHaveAttribute('aria-pressed', 'true');
  const name = page.getByTestId('signature-name');
  await expect(name).not.toHaveValue('');
  await expect.poll(async () => (await display(request)).signatureName).not.toBe('');
  await expect(page.getByTestId('display-sample-signature')).toBeVisible();

  // Otro nombre, con Enter: se guarda sin los signos de formato.
  await name.fill('*Sofía* T.');
  await name.press('Enter');
  await expect(name).toHaveValue('Sofía T.');
  await expect.poll(async () => (await display(request)).signatureName).toBe('Sofía T.');
  await expect(page.getByTestId('display-sample-signature')).toContainText('Sofía T.');

  // Esc vuelve a lo guardado sin guardar nada.
  await name.fill('Otro');
  await name.press('Escape');
  await expect(name).toHaveValue('Sofía T.');
  await expect.poll(async () => (await display(request)).signatureName).toBe('Sofía T.');

  // Vacío, al salir del campo, vuelve al primer nombre de la cuenta.
  await name.fill('');
  await name.blur();
  await expect(name).not.toHaveValue('');
  await expect.poll(async () => (await display(request)).signatureName).not.toBe('Sofía T.');

  // El mismo ajuste en Lines; a 390 sin scroll lateral.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/lines/settings?tab=appearance', { waitUntil: 'networkidle' });
  await expect(page.locator('[data-option="signature-on"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('signature-name')).toBeVisible();
  expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
  await page.locator('[data-option="signature-off"]').click();
  await expect(page.getByTestId('signature-name')).toHaveCount(0);
  await expect.poll(async () => (await display(request)).signature).toBe('off');
});

for (const a of APPS) {
  test(`${a.app}: a signed message goes out with the name on top, undo gives back the plain text`, async ({ page, request }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    expect((await request.put('/api/chat-style', { data: { display: { signature: 'on', signatureName: 'Sofía', undoSend: 'off' } } })).ok()).toBe(true);
    const url = await a.seed(request);
    const sends = watchSends(page, a.send);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url, { waitUntil: 'networkidle' });
    const field = a.field(page);
    await expect(field).toBeVisible({ timeout: 90_000 });

    // Firmado: sale "*Sofía:*" y el texto abajo; la burbuja muestra el nombre en negrita.
    const one = `Signed ${uid()}`;
    await field.fill(one);
    await field.press('Enter');
    await expect.poll(() => sends.filter((s) => s === `*Sofía:*\n${one}`).length).toBe(1);
    await expect(bubble(page, one).locator('strong, b').first()).toHaveText('Sofía:');
    expect(sends.some((s) => s === one)).toBe(false);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/signature-${a.app}-1280.png` });

    // Con deshacer envío: la burbuja ya va firmada; al deshacer, vuelve al campo el texto sin la firma.
    expect((await request.put('/api/chat-style', { data: { display: { undoSend: '30' } } })).ok()).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    const two = `Undo signed ${uid()}`;
    await a.field(page).fill(two);
    await a.field(page).press('Enter');
    await expect(page.getByTestId('undo-send-bar')).toBeVisible();
    await expect(bubble(page, two).locator('strong, b').first()).toHaveText('Sofía:');
    await page.getByTestId('undo-send').click();
    await expect(a.field(page)).toHaveValue(two);
    expect(sends.some((s) => s.includes(two))).toBe(false);

    // Apagada: sale el texto solo.
    expect((await request.put('/api/chat-style', { data: { display: { signature: 'off', undoSend: 'off' } } })).ok()).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    const three = `Plain ${uid()}`;
    await a.field(page).fill(three);
    await a.field(page).press('Enter');
    await expect.poll(() => sends.filter((s) => s === three).length).toBe(1);
    expect(errors).toEqual([]);
  });
}

/** Pasada visual (solo con E2E_SHOTS_DIR): el ajuste y un mensaje firmado en los cinco aspectos, claro y oscuro, a 1280 y 390. */
test('the setting and a signed bubble in every look, light and dark, at 1280 and 390', async ({ page, request }) => {
  test.skip(!SHOTS, 'visual pass only');
  test.setTimeout(600_000);
  expect((await request.put('/api/chat-style', { data: { display: { signature: 'on', signatureName: 'Bartolomé Fernández-Etcheverry', undoSend: 'off' } } })).ok()).toBe(true);
  const shoot = async (name: string, focus?: () => Promise<void>) => {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark']) {
        await page.evaluate(([l, th]) => {
          document.documentElement.setAttribute('data-look', l);
          document.documentElement.setAttribute('data-theme', th);
        }, [look, theme]);
        if (focus) await focus();
        expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: `${SHOTS}/${name}-${look}-${theme}.png` });
      }
    }
  };
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
    for (const path of ['/en/app/inbox/settings#chat-display', '/en/app/lines/settings?tab=appearance#chat-display']) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await page.getByTestId('signature-name').scrollIntoViewIfNeeded();
      await shoot(`settings-${path.includes('lines') ? 'lines' : 'inbox'}-${width}`, () => page.getByTestId('signature-name').hover());
    }
  }
  for (const a of APPS) {
    const url = await a.seed(request);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width > 600 ? 800 : 844 });
      await page.goto(url, { waitUntil: 'networkidle' });
      const field = a.field(page);
      await expect(field).toBeVisible({ timeout: 90_000 });
      const text = `Visual check ${uid()}`;
      await field.fill(text);
      await field.press('Enter');
      await expect(bubble(page, text)).toBeVisible();
      await shoot(`bubble-${a.app}-${width}`);
    }
  }
  expect((await request.put('/api/chat-style', { data: { display: { signature: 'off' } } })).ok()).toBe(true);
});
