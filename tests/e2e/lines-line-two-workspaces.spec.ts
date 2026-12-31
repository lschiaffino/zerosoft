import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Lines: el mismo número de WhatsApp en dos workspaces (lib/groups-line-twins.ts), con el WhatsApp falso.
 *
 * Una persona (Manu) tiene su línea conectada en su workspace personal y es admin del workspace del equipo,
 * donde quedó una copia caída del mismo número con chats viejos. En la bandeja del equipo el aviso dice que
 * el número está conectado en "Personal" y ofrece traerlo (no escanear el QR, que dejaría dos conexiones);
 * al traerlo, la línea del equipo queda conectada y la personal desaparece. Al vincular en el equipo un número
 * que ya está vivo en el personal, el diálogo del QR ofrece quedarse con una; "Dejarla en Personal" borra la
 * de acá. El aviso entra en dos renglones a 390 px, sin scroll de costado, en claro y oscuro.
 *
 * `fake_phone` le da a cada línea falsa su propio teléfono (todas las demás comparten uno y no cuentan como el
 * mismo número). Personas, números y nombres inventados. Con TWIN_SHOTS=<carpeta> guarda capturas.
 */

test.describe.configure({ mode: 'serial', timeout: 240_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const tag = uid();
const MANU = `manu-${tag}@twins-e2e.test`;
const BOSS = `boss-${tag}@twins-e2e.test`;
const TEAM = `Darwin ${tag}`;
const port = Number(process.env.E2E_PORT) || 3210;
const baseURL = `http://localhost:${port}`;
const cookieFor = (email: string) => ({ name: 'zs_e2e_as', value: email, domain: 'localhost', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' as const });
let seq = 0;
const phone = () => `5491155${String(Date.now()).slice(-4)}${String(++seq).padStart(2, '0')}`;

test.use({ storageState: { cookies: [cookieFor(MANU)], origins: [] } });

async function sql(statement: string, args: Array<string | number> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function shot(page: Page, name: string) {
  const dir = process.env.TWIN_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(600_000);
  // Con `next dev` cada ruta se compila la primera vez que se pide: se piden una vez antes, con margen.
  const warm = await playwright.request.newContext({ baseURL });
  try {
    for (const url of ['/api/groups/numbers', '/api/groups/numbers/warm', '/api/groups/numbers/warm/connect', '/api/groups/chats', '/api/groups/webhook/warm', '/api/teams/switch?id=warm', '/en/app/lines/inbox', '/en/app/lines/settings']) {
      await warm.get(url, { timeout: 280_000 }).catch(() => null);
    }
  } finally {
    await warm.dispose();
  }
  for (const [email, mode] of [
    [MANU, 'personal'],
    [BOSS, 'team'],
  ] as const) {
    const ctx = await playwright.request.newContext({ baseURL, storageState: { cookies: [cookieFor(email)], origins: [] } });
    try {
      const res = await ctx.post('/api/onboarding', { data: { kind: 'full', mode, name: email.split('@')[0], locale: 'en' } });
      const text = await res.text();
      expect(res.ok() || (res.status() === 409 && text.includes('already_onboarded')), text).toBe(true);
      expect((await ctx.post('/api/tours', { data: { kind: 'off', off: true } })).ok()).toBe(true);
    } finally {
      await ctx.dispose();
    }
  }
  // Manu es admin del workspace del equipo (como si hubiera aceptado la invitación) y su propio workspace es personal.
  const boss = (await sql('SELECT id FROM users WHERE email = ?', [BOSS]))[0].id as string;
  const manu = (await sql('SELECT id FROM users WHERE email = ?', [MANU]))[0].id as string;
  const team = (await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [boss]))[0].id as string;
  await sql('UPDATE teams SET name = ? WHERE id = ?', [TEAM, team]);
  await sql("UPDATE teams SET use_mode = 'personal' WHERE owner_id = ?", [manu]);
  await sql("INSERT OR IGNORE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'admin', '*')", [team, manu]);
  teamId = team;
});

let teamId = '';

async function switchTo(request: APIRequestContext, id: string | null) {
  const res = await request.post('/api/teams/switch', { data: { teamId: id } });
  expect(res.ok(), await res.text()).toBe(true);
}

interface Line {
  id: string;
  webhookUrl: string;
}

async function events(request: APIRequestContext, n: Line, list: unknown[]) {
  const res = await request.post(new URL(n.webhookUrl).pathname, { data: { events: list } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Una línea falsa con su propio teléfono; `connect` la deja conectada con ese teléfono guardado. */
async function fakeLine(request: APIRequestContext, number: string, opts: { connect: boolean }): Promise<Line> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: 'WhatsApp' } });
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

async function inbound(request: APIRequestContext, n: Line, name: string, body: string) {
  const chatId = `549${Date.now().toString().slice(-7)}${String(++seq).padStart(3, '0')}@c.us`;
  await events(request, n, [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `tw-${uid()}`, body }]);
}

const lineIds = async (request: APIRequestContext) => ((await (await request.get('/api/groups/numbers')).json()) as { numbers: Array<{ id: string }> }).numbers.map((n) => n.id);

test('copia caída en el equipo: el aviso dice dónde está conectado el número y la trae', async ({ page }) => {
  const number = phone();
  const req = page.request;
  // En Personal: la línea viva, con un chat de hoy.
  await switchTo(req, null);
  const personal = await fakeLine(req, number, { connect: true });
  await inbound(req, personal, `Ana ${tag}`, 'hola de hoy');
  // En el equipo: la misma línea, que tuvo chats y se cayó.
  await switchTo(req, teamId);
  const darwin = await fakeLine(req, number, { connect: true });
  await inbound(req, darwin, `Viejo ${tag}`, 'mensaje viejo');
  await events(req, darwin, [{ type: 'session', status: 'disconnected' }]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  const banner = page.getByTestId('line-dropped').filter({ hasText: number.slice(-4) });
  await expect(banner).toHaveAttribute('data-elsewhere', 'move');
  // Dónde está conectada: el nombre del workspace (un dato, no un texto de la interfaz).
  await expect(banner).toContainText('Personal');
  // Compacto: a lo sumo tres renglones de 16 px a 390 (dos a lo ancho normal) y sin scroll de costado.
  expect((await banner.boundingBox())!.height).toBeLessThanOrEqual(64);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, 'banner-390-light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'banner-390-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(banner).toBeVisible();
  expect((await banner.boundingBox())!.height).toBeLessThanOrEqual(48);
  await shot(page, 'banner-1280');
  await banner.getByRole('button', { name: 'Move it here' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Personal');
  await dialog.getByRole('button', { name: 'Move it here' }).click();
  await expect(banner).toHaveCount(0, { timeout: 15_000 });

  // Una sola conexión: la del equipo, viva; la personal ya no existe.
  expect(((await (await req.get(`/api/groups/numbers/${darwin.id}/connect`)).json()) as { status: string }).status).toBe('connected');
  await switchTo(req, null);
  expect(await lineIds(req)).not.toContain(personal.id);
  await switchTo(req, teamId);
});

test('vincular en el equipo un número vivo en Personal: el diálogo ofrece quedarse con una', async ({ page }) => {
  const number = phone();
  const req = page.request;
  await switchTo(req, null);
  const personal = await fakeLine(req, number, { connect: true });
  await switchTo(req, teamId);
  // La línea nueva del equipo, todavía sin vincular (el QR del falso queda escaneado a los 1,5 s).
  const fresh = await fakeLine(req, number, { connect: false });

  await page.goto(`/en/app/lines/settings?tab=numbers&reconnect=${fresh.id}`, { waitUntil: 'networkidle' });
  const twin = page.getByTestId('line-twin');
  await expect(twin).toBeVisible({ timeout: 20_000 });
  await expect(twin).toContainText('also connected in Personal');
  await shot(page, 'connect-dialog');
  await twin.getByRole('button', { name: 'Keep it in Personal' }).click();
  // Borrar esta copia se borra con sus chats: lo confirma en el mismo diálogo.
  const confirm = page.getByTestId('line-twin-confirm');
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete this copy' }).click();
  await expect(twin).toBeHidden();
  await expect.poll(() => lineIds(req)).not.toContain(fresh.id);
  // La de Personal sigue conectada.
  await switchTo(req, null);
  expect(((await (await req.get(`/api/groups/numbers/${personal.id}/connect`)).json()) as { status: string }).status).toBe('connected');
  await switchTo(req, teamId);
});
