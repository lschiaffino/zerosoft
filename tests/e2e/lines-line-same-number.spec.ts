import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Lines: el mismo número en dos líneas del MISMO workspace (lib/groups-line-twins.ts, mergeLineInto), con el
 * WhatsApp falso.
 *
 * La línea de antes se cayó y alguien escaneó el QR en una línea nueva en vez de "Reconectar": quedan la de antes
 * (caída, con los chats viejos) y la nueva (conectada, con los de hoy). Las dos se unen en vez de borrar una:
 *
 * - desde la bandeja, el aviso de la línea caída dice que el número está conectado en la otra y ofrece unirlas;
 * - desde Ajustes, la línea nueva recién vinculada dice que el número ya tenía la línea de antes y ofrece unirlas.
 *
 * En los dos casos queda la de antes (con su nombre), conectada, con los chats de las dos. A 390 px el aviso no
 * hace scroll de costado. `fake_phone` le da a cada línea falsa su propio teléfono. Datos inventados.
 */

test.describe.configure({ mode: 'serial', timeout: 240_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const tag = uid();
const OWNER = `owner-${tag}@same-number-e2e.test`;
const port = Number(process.env.E2E_PORT) || 3210;
const baseURL = `http://localhost:${port}`;
const cookieFor = (email: string) => ({ name: 'zs_e2e_as', value: email, domain: 'localhost', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' as const });
let seq = 0;
const phone = () => `5491166${String(Date.now()).slice(-4)}${String(++seq).padStart(2, '0')}`;

test.use({ storageState: { cookies: [cookieFor(OWNER)], origins: [] } });

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(600_000);
  // Con `next dev` cada ruta se compila la primera vez que se pide: se piden una vez antes, con margen.
  const warm = await playwright.request.newContext({ baseURL });
  try {
    for (const url of ['/api/groups/numbers', '/api/groups/numbers/warm', '/api/groups/numbers/warm/connect', '/api/groups/chats', '/api/groups/webhook/warm', '/en/app/lines/inbox', '/en/app/lines/settings']) {
      await warm.get(url, { timeout: 280_000 }).catch(() => null);
    }
  } finally {
    await warm.dispose();
  }
  const ctx = await playwright.request.newContext({ baseURL, storageState: { cookies: [cookieFor(OWNER)], origins: [] } });
  try {
    const res = await ctx.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'owner', locale: 'en' } });
    const text = await res.text();
    expect(res.ok() || (res.status() === 409 && text.includes('already_onboarded')), text).toBe(true);
    expect((await ctx.post('/api/tours', { data: { kind: 'off', off: true } })).ok()).toBe(true);
  } finally {
    await ctx.dispose();
  }
});

interface Line {
  id: string;
  webhookUrl: string;
}

async function events(request: APIRequestContext, n: Line, list: unknown[]) {
  const res = await request.post(new URL(n.webhookUrl).pathname, { data: { events: list } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Una línea falsa con su nombre y su propio teléfono; `connect` la deja conectada con ese teléfono guardado. */
async function fakeLine(request: APIRequestContext, name: string, number: string, opts: { connect: boolean }): Promise<Line> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const n = { id, webhookUrl: info.webhookUrl };
  await events(request, n, [{ type: 'fake_phone', phone: number }]);
  if (opts.connect) {
    await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect', force: true } });
    await expect
      .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string; phone?: string }).phone ?? '', { timeout: 15_000 })
      .toBe(number);
  }
  return n;
}

/** Un mensaje recibido en el chat `chatId` de la línea. */
async function inbound(request: APIRequestContext, n: Line, chatId: string, name: string, body: string) {
  await events(request, n, [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `sn-${uid()}`, body }]);
}

const chatJid = () => `549${Date.now().toString().slice(-7)}${String(++seq).padStart(3, '0')}@c.us`;
const lines = async (request: APIRequestContext) =>
  ((await (await request.get('/api/groups/numbers')).json()) as { numbers: Array<{ id: string; name: string; status: string }> }).numbers;
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** La de antes (con un chat viejo y uno en común) se cae; la nueva queda conectada con el mismo número. */
async function twoLines(request: APIRequestContext, opts: { connectFresh: boolean }) {
  const number = phone();
  const shared = chatJid();
  const old = await fakeLine(request, `Ops ${tag} ${seq}`, number, { connect: true });
  await inbound(request, old, chatJid(), `Viejo ${tag}`, 'mensaje de noviembre');
  await inbound(request, old, shared, `Común ${tag}`, 'antes de caerse');
  await events(request, old, [{ type: 'session', status: 'disconnected' }]);
  const fresh = await fakeLine(request, `Nueva ${tag} ${seq}`, number, { connect: opts.connectFresh });
  if (opts.connectFresh) await inbound(request, fresh, shared, `Común ${tag}`, 'de hoy');
  const names = await lines(request);
  return { number, shared, old, fresh, oldName: names.find((l) => l.id === old.id)!.name, freshName: names.find((l) => l.id === fresh.id)!.name };
}

test('bandeja: el aviso de la línea de antes ofrece unirla con la nueva, y quedan los chats de las dos', async ({ page }) => {
  const req = page.request;
  const { number, old, fresh, oldName, freshName } = await twoLines(req, { connectFresh: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  const banner = page.getByTestId('line-dropped').filter({ hasText: number.slice(-4) });
  await expect(banner).toHaveAttribute('data-elsewhere', 'move');
  // Dice en qué línea está conectado el número (no "otro workspace").
  await expect(banner).toContainText(`its number is connected on ${freshName}`);
  await expect(banner).not.toContainText('workspace');
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(banner).toBeVisible();
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
  await page.emulateMedia({ colorScheme: 'light' });

  await page.setViewportSize({ width: 1280, height: 900 });
  await banner.getByRole('button', { name: 'Merge the lines' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(`The chats of ${freshName} move to`);
  await dialog.getByRole('button', { name: 'Merge the lines' }).click();
  await expect(banner).toHaveCount(0, { timeout: 15_000 });

  // Queda la de antes, con su nombre, conectada; la nueva ya no existe.
  const after = await lines(req);
  expect(after.map((l) => l.id)).not.toContain(fresh.id);
  expect(after.find((l) => l.id === old.id)).toMatchObject({ name: oldName, status: 'connected' });
  // Los chats de las dos están en la bandeja, el común una vez con lo de hoy.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText(`Viejo ${tag}`).first()).toBeVisible();
  const common = page.locator('[data-tour="lines-chat-list"]').getByText(`Común ${tag}`);
  await expect(common).toHaveCount(1);
});

test('Ajustes: al vincular la línea nueva, el diálogo ofrece unirla con la de antes', async ({ page }) => {
  const req = page.request;
  const { old, fresh, oldName } = await twoLines(req, { connectFresh: false });

  await page.setViewportSize({ width: 390, height: 844 });
  // Vincular la nueva (el QR del falso queda escaneado solo a los 1,5 s).
  await page.goto(`/en/app/lines/settings?tab=numbers&reconnect=${fresh.id}`, { waitUntil: 'networkidle' });
  const offer = page.getByTestId('line-older');
  await expect(offer).toBeVisible({ timeout: 20_000 });
  await expect(offer).toContainText(`already had the line ${oldName}`);
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
  await offer.getByTestId('line-older-merge').click();
  // Unirlas borra esta línea: lo confirma en el mismo diálogo, y Cancelar no hace nada.
  await expect(offer).toContainText('this line is deleted');
  await offer.getByRole('button', { name: 'Cancel' }).click();
  await expect(offer.getByTestId('line-older-confirm')).toHaveCount(0);
  await offer.getByTestId('line-older-merge').click();
  await offer.getByTestId('line-older-confirm').click();
  await expect(offer).toBeHidden({ timeout: 15_000 });

  await expect.poll(async () => (await lines(req)).map((l) => l.id)).not.toContain(fresh.id);
  expect((await lines(req)).find((l) => l.id === old.id)).toMatchObject({ name: oldName, status: 'connected' });
});
