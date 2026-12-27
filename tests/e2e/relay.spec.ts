import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Relay: la consola para desarrolladores sobre los números de Lines, con el WhatsApp falso (GROUPS_FAKE=1).
 * Recorre el inicio con el ejemplo de código, crear y revocar una API key, mandar desde el playground (y el mismo
 * pedido con una key por la API), los webhooks con evento de prueba, registro de entregas y reintento contra un
 * receptor local, el registro de mensajes, lo que ve un member y un guest, y todas las pantallas en los cinco
 * aspectos, claro y oscuro, a 1280 y 390. Datos inventados; sin textos visibles en los selectores.
 */
test.setTimeout(180_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const TO = '+15555550100';

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un número falso conectado (queda conectado a los ~1,5 s, como si se escaneara el QR). */
async function number(request: APIRequestContext, name: string): Promise<string> {
  const { id } = await ok<{ id: string }>(request.post('/api/groups/numbers', { data: { provider: 'fake', name } }));
  await ok(request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } }));
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  return id;
}

/** Otra persona del workspace demo, con el rol y las apps que se pidan. */
async function person(browser: Browser, baseURL: string, role: 'member' | 'guest'): Promise<BrowserContext> {
  const email = `relay-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const p = await ctx.newPage();
  await p.goto('/en/app', { waitUntil: 'domcontentloaded' });
  await p.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  let team = (await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0]?.id as string | undefined;
  if (!team) {
    team = `team-${uid()}`;
    await sql("INSERT INTO teams (id, name, owner_id) VALUES (?, 'Demo team', 'demo')", [team]);
  }
  await sql("UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [team, id]);
  await sql("INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, ?, '*')", [team, id, role]);
  return ctx;
}

/** Receptor local de webhooks: responde lo que diga `status` y cuenta lo que llega. */
async function receiver() {
  const state = { status: 200, hits: 0 };
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      state.hits += 1;
      res.statusCode = state.status;
      res.end('ok');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook-${uid()}`;
  return { state, url, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

test('inicio: lista los números y arma el ejemplo con el id real en curl, Node y Python', async ({ page }) => {
  const id = await number(page.request, `Relay ${uid()}`);
  await page.goto('/en/app/relay', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('relay-overview')).toBeVisible();
  await expect(page.getByTestId('relay-number-id').filter({ hasText: id })).toHaveCount(1);
  await page.getByTestId('relay-quick-number').selectOption(id);
  const snippet = page.getByTestId('relay-snippet');
  await expect(snippet).toContainText('/api/v1/groups/messages');
  await expect(snippet).toContainText(id);
  await expect(snippet).toContainText('zs_YOUR_API_KEY');
  await expect(snippet).toContainText('curl');
  await page.getByTestId('relay-lang-node').click();
  await expect(snippet).toContainText('fetch(');
  await page.getByTestId('relay-lang-python').click();
  await expect(snippet).toContainText('import requests');
  await page.getByTestId('relay-open-playground').click();
  await expect(page).toHaveURL(/\/app\/relay\/playground/);
  await expect(page.getByTestId('relay-playground')).toBeVisible();
});

test('playground: manda por el mismo camino que la API y muestra el pedido, la respuesta y el curl; queda en el registro', async ({ page }) => {
  const id = await number(page.request, `Relay ${uid()}`);
  const text = `Relay e2e ${uid()}`;
  await page.goto('/en/app/relay/playground', { waitUntil: 'networkidle' });
  const send = page.getByTestId('relay-pg-send');
  await page.getByTestId('relay-pg-from').selectOption(id);
  await page.getByTestId('relay-pg-to').fill('');
  await expect(send).toBeDisabled();
  await page.getByTestId('relay-pg-to').fill(TO);
  await page.getByTestId('relay-pg-body').fill(text);
  await expect(page.getByTestId('relay-pg-request')).toContainText('POST /api/v1/groups/messages');
  await expect(page.getByTestId('relay-pg-request')).toContainText(id);
  await expect(page.getByTestId('relay-pg-curl')).toContainText(text);
  await send.click();
  await expect(page.getByTestId('relay-pg-status')).toContainText('201');
  await expect(page.getByTestId('relay-pg-response')).toContainText(text);

  // Un teléfono que no es un teléfono: la respuesta de error de la API, tal cual.
  await page.getByTestId('relay-pg-to').fill('+12');
  await send.click();
  await expect(page.getByTestId('relay-pg-status')).toContainText('400');
  await expect(page.getByTestId('relay-pg-response')).toContainText('invalid_phone');

  // El mismo pedido con una key, por la API pública.
  const { id: keyId, key } = await ok<{ id: string; key: string }>(page.request.post('/api/keys', { data: { name: `Relay e2e ${uid()}`, scopes: ['groups:write'] } }));
  const viaApi = `Relay api ${uid()}`;
  const res = await page.request.post('/api/v1/groups/messages', { headers: { authorization: `Bearer ${key}` }, data: { from: id, to: TO, body: viaApi } });
  expect(res.status()).toBe(201);
  expect(((await res.json()) as { data: { body: string } }).data.body).toBe(viaApi);
  const anon = await page.request.post('/api/v1/groups/messages', { headers: { authorization: 'Bearer zs_nope' }, data: { from: id, to: TO, body: 'x' } });
  expect(anon.status()).toBe(401);
  await page.request.delete(`/api/keys/${keyId}`);

  // El registro: los dos mensajes, y los filtros.
  await page.goto('/en/app/relay/logs', { waitUntil: 'networkidle' });
  await page.getByTestId('relay-logs-number').selectOption(id);
  const rows = page.getByTestId('relay-logs-list').locator('li');
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('relay-logs-list')).toContainText(text);
  await expect(page.getByTestId('relay-logs-list')).toContainText(viaApi);
  await page.getByTestId('relay-logs-dir-in').click();
  await expect(page.getByTestId('relay-logs-list')).toHaveCount(0);
  await page.getByTestId('relay-logs-dir-out').click();
  await expect(rows).toHaveCount(2);
  await page.getByTestId('relay-logs-refresh').click();
  await expect(rows).toHaveCount(2);
});

test('API keys: crear (se ve una sola vez) y revocar desde Relay', async ({ page }) => {
  const name = `Relay key ${uid()}`;
  await page.goto('/en/app/relay/keys', { waitUntil: 'networkidle' });
  const panel = page.getByTestId('relay-keys');
  await panel.locator('form.st-create input[type="text"], form.st-create input:not([type])').first().fill(name);
  await panel.locator('form.st-create button[type="submit"]').click();
  const reveal = panel.locator('.st-reveal');
  await expect(reveal).toBeVisible();
  await expect(reveal).toContainText('zs_');
  await expect(panel).toContainText(name);
  const { keys } = await ok<{ keys: Array<{ id: string; name: string }> }>(page.request.get('/api/keys'));
  const mine = keys.find((k) => k.name === name);
  expect(mine).toBeTruthy();
  // Al recargar la key ya no se muestra.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('relay-keys').locator('.st-reveal')).toHaveCount(0);
  await expect(page.getByTestId('relay-keys')).toContainText(name);
  await ok(page.request.delete(`/api/keys/${mine!.id}`));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('relay-keys')).not.toContainText(name);
});

test('webhooks: crear, evento de prueba, registro de entregas, reintento, pausar y borrar (Esc cierra el diálogo)', async ({ page }) => {
  const hook = await receiver();
  try {
    await page.goto('/en/app/relay/webhooks', { waitUntil: 'networkidle' });
    await page.getByTestId('relay-wh-url').fill(hook.url);
    await page.getByTestId('relay-wh-add').click();
    await expect(page.getByTestId('relay-wh-secret')).toContainText('whsec_');
    const row = page.getByTestId('relay-wh-row').filter({ hasText: hook.url });
    await expect(row).toHaveCount(1);

    // Evento de prueba: llega al receptor y queda en el registro con su código.
    await row.getByTestId('relay-wh-test').click();
    await expect.poll(() => hook.state.hits, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(page.getByTestId('relay-wh-notice')).toBeVisible();
    if ((await row.getByTestId('relay-wh-deliveries').count()) === 0) await row.getByTestId('relay-wh-log-toggle').click();
    const deliveries = row.getByTestId('relay-wh-delivery');
    await expect(deliveries.first()).toBeVisible();
    await expect(deliveries.first()).toContainText('200');

    // Reintento: vuelve a llegar.
    const before = hook.state.hits;
    await deliveries.first().getByTestId('relay-wh-retry').click();
    await expect.poll(() => hook.state.hits, { timeout: 15_000 }).toBeGreaterThan(before);

    // Borrar: Esc cancela, confirmar borra.
    await row.getByTestId('relay-wh-delete').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(row).toHaveCount(1);
    await row.getByTestId('relay-wh-delete').click();
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(row).toHaveCount(0);
  } finally {
    await hook.close();
  }
});

test('un member no ve keys ni webhooks y solo usa los números que ve en Lines; un guest no entra', async ({ page, browser, baseURL }) => {
  const open = await number(page.request, `Relay open ${uid()}`);
  const closed = await number(page.request, `Relay closed ${uid()}`);
  await ok(page.request.patch(`/api/groups/numbers/${closed}`, { data: { visibility: 'restricted' } }));
  await ok(page.request.post('/api/relay/send', { data: { from: closed, to: TO, body: `closed ${uid()}` } }));

  const member = await person(browser, baseURL!, 'member');
  try {
    const p = await member.newPage();
    await p.goto('/en/app/relay', { waitUntil: 'networkidle' });
    await expect(p.getByTestId('relay-overview')).toBeVisible();
    await expect(p.getByTestId('relay-number-id').filter({ hasText: open })).toHaveCount(1);
    await expect(p.getByTestId('relay-number-id').filter({ hasText: closed })).toHaveCount(0);
    // Keys y webhooks: la pantalla explica quién los maneja, y las APIs no devuelven nada.
    await p.goto('/en/app/relay/keys', { waitUntil: 'networkidle' });
    await expect(p.getByTestId('relay-keys').locator('form')).toHaveCount(0);
    await p.goto('/en/app/relay/webhooks', { waitUntil: 'networkidle' });
    await expect(p.getByTestId('relay-wh-url')).toHaveCount(0);
    expect((await member.request.get('/api/groups/webhooks')).status()).toBe(403);
    // No manda desde el número que no ve, ni ve sus mensajes.
    const sent = await ok<{ status: number }>(member.request.post('/api/relay/send', { data: { from: closed, to: TO, body: 'x' } }));
    expect(sent.status).toBe(404);
    const log = await ok<{ messages: unknown[] }>(member.request.get(`/api/relay/messages?number=${closed}`));
    expect(log.messages).toEqual([]);
  } finally {
    await member.close();
  }

  const guest = await person(browser, baseURL!, 'guest');
  try {
    // Un guest no entra al workspace: su sesión cae en su propio espacio, vacío. Nada del workspace que lo invitó.
    const log = await ok<{ messages: Array<{ numberId: string }> }>(guest.request.get('/api/relay/messages'));
    expect(log.messages.filter((m) => m.numberId === open || m.numberId === closed)).toEqual([]);
    expect(((await ok<{ messages: unknown[] }>(guest.request.get(`/api/relay/messages?number=${closed}`))).messages)).toEqual([]);
    for (const from of [open, closed]) {
      const sent = await ok<{ status: number }>(guest.request.post('/api/relay/send', { data: { from, to: TO, body: 'x' } }));
      expect(sent.status).toBe(404);
    }
    const p = await guest.newPage();
    await p.goto('/en/app/relay', { waitUntil: 'networkidle' });
    await expect(p.getByTestId('relay-number-id').filter({ hasText: open })).toHaveCount(0);
    await expect(p.getByTestId('relay-number-id').filter({ hasText: closed })).toHaveCount(0);
  } finally {
    await guest.close();
  }
});

test('las pantallas en los cinco aspectos, claro y oscuro, a 1280 y 390: sin scroll lateral y con botones de 40 px', async ({ browser, baseURL, request }) => {
  const id = await number(request, `Relay looks ${uid()}`);
  await ok(request.post('/api/relay/send', { data: { from: id, to: TO, body: `Relay looks ${uid()} con un texto largo para ver cómo corta la fila del registro en una pantalla angosta` } }));
  const hook = await ok<{ id: string }>(request.post('/api/groups/webhooks', { data: { url: `http://127.0.0.1:9/relay-looks-${uid()}-con-una-url-bien-larga-para-ver-como-corta`, events: ['groups.message.received', 'groups.message.sent'] } }));
  await ok(request.patch(`/api/groups/webhooks/${hook.id}`, { data: { action: 'test' } }));
  const shots = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
  const urls = ['/en/app/relay', '/en/app/relay/keys', '/en/app/relay/playground', '/en/app/relay/webhooks', '/en/app/relay/logs', '/en/app/relay/settings'];
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
    ...LOOKS.slice(1).map((look, i) => ({ look, theme: i % 2 ? ('light' as const) : ('dark' as const), phone: false })),
  ];
  const errors: string[] = [];
  try {
    for (const { look, theme, phone } of combos) {
      await ok(request.put('/api/profile/look', { data: { look } }));
      const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
      await setTheme(ctx, baseURL!, theme);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
      page.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      for (const url of urls) {
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        if (url.endsWith('/webhooks')) {
          const row = page.getByTestId('relay-wh-row').filter({ hasText: 'relay-looks-' }).first();
          await row.getByTestId('relay-wh-log-toggle').click();
          await expect(row.getByTestId('relay-wh-delivery').first()).toBeVisible();
        }
        if (url.endsWith('/playground')) {
          await page.getByTestId('relay-pg-from').selectOption(id);
          await page.getByTestId('relay-pg-to').fill('+12');
          await page.getByTestId('relay-pg-body').fill('Relay looks');
          await page.getByTestId('relay-pg-send').click();
          await expect(page.getByTestId('relay-pg-status')).toBeVisible();
        }
        const label = `relay ${look} ${theme} ${phone ? 390 : 1280} ${url.split('/app/')[1]}`;
        await check(page, label, { tap: phone });
        if (shots) fs.mkdirSync(shots, { recursive: true });
        if (shots) await page.screenshot({ path: `${shots}/${label.replace(/[^a-z0-9]+/gi, '_')}.png`, fullPage: true });
      }
      // El diálogo de borrar un webhook: Esc lo cierra.
      await page.goto('/en/app/relay/webhooks', { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByTestId('relay-wh-row').filter({ hasText: 'relay-looks-' }).first().getByTestId('relay-wh-delete').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await check(page, `relay ${look} ${theme} ${phone ? 390 : 1280} delete dialog`, { tap: phone });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alertdialog')).toBeHidden();
      await ctx.close();
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
    await request.delete(`/api/groups/webhooks/${hook.id}`);
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
