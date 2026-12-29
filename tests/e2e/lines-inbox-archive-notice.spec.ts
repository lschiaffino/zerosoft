import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';

/**
 * El aviso de archivado roto donde se trabaja (no solo en Ajustes), en Inbox y en Lines: una línea con
 * archive_sync_error muestra un renglón arriba de la lista con una sola acción; se cierra por sesión (en otra sesión
 * vuelve); a 390 no tapa el escritorio de mensajes; sin scroll lateral y con objetivos táctiles de 40 px. Aspectos
 * Actual y Retro, claro y oscuro. WhatsApp falso; nombres y números inventados.
 */

const email = ownWorkspace('archive-notice');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

function message(chatId: string, body: string, senderName: string) {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName, providerMessageId: `e2e-${uid()}`, body, timestamp: new Date().toISOString() };
}

async function linkInbox(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect
    .poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 15_000 })
    .toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  return { id: String(row.id), secret: String(row.webhook_secret) };
}

async function linesNumber(request: APIRequestContext): Promise<{ id: string; webhookUrl: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Ventas ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 15_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, webhookUrl: info.webhookUrl };
}

async function context(browser: Browser, width: number, theme: 'light' | 'dark') {
  const baseURL = test.info().project.use.baseURL as string;
  const mobile = width < 600;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: 860 }, ...(mobile ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

async function tapTargets(notice: ReturnType<Page['getByTestId']>) {
  for (const el of await notice.locator('a, button').all()) {
    const box = (await el.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40);
  }
}

test('Inbox y Lines: el aviso de archivado roto arriba de la lista, con una acción, cerrable por sesión, en 1280 y 390', async ({ browser, request }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const inbox = await linkInbox(request);
  const name = `Paula ${tag}`;
  const jid = `${phone()}@s.whatsapp.net`;
  expect((await request.post(`/api/inbox/webhook/${inbox.id}/${inbox.secret}`, { data: { events: [message(jid, `hola ${tag}`, name)] } })).ok()).toBe(true);
  const line = await linesNumber(request);
  const lineName = `Lucía ${tag}`;
  const lineJid = `${phone()}@s.whatsapp.net`;
  expect((await request.post(line.webhookUrl, { data: { events: [message(lineJid, `hola ${tag}`, lineName)] } })).ok()).toBe(true);

  // Sin error, no hay aviso.
  {
    const ctx = await context(browser, 1280, 'light');
    const p = await ctx.newPage();
    await p.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await expect(p.locator('.ib-item', { hasText: name })).toBeVisible();
    await expect(p.getByTestId('inbox-archive-notice')).toHaveCount(0);
    await ctx.close();
  }

  await sql("UPDATE inbox_accounts SET archive_sync_error = 'app_state_unavailable' WHERE id = ?", [inbox.id]);
  await sql("UPDATE groups_numbers SET archive_sync_error = 'app_state_unavailable' WHERE id = ?", [line.id]);

  for (const [look, theme] of [['current', 'light'], ['current', 'dark'], ['retro', 'light'], ['retro', 'dark']] as const) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const width of [1280, 390]) {
      const label = `${look} ${theme} ${width}`;
      const ctx = await context(browser, width, theme);
      const p = await ctx.newPage();
      const errors = watchErrors(p);

      // Inbox
      await p.goto('/en/app/inbox', { waitUntil: 'networkidle' });
      await expect(p.locator('html'), label).toHaveAttribute('data-look', look);
      const notice = p.getByTestId('inbox-archive-notice');
      await expect(notice, label).toBeVisible();
      await expect(notice.getByTestId('inbox-archive-fix'), label).toBeVisible();
      await noSideScroll(p);
      if (width === 390) {
        await tapTargets(notice);
        // Con un chat abierto el aviso no está encima del escritorio de mensajes.
        await p.locator('.ib-item', { hasText: name }).click();
        const composer = p.locator('textarea').first();
        await expect(composer, label).toBeVisible();
        if (await notice.isVisible()) {
          const a = (await notice.boundingBox())!;
          const b = (await composer.boundingBox())!;
          expect(a.y + a.height <= b.y || b.y + b.height <= a.y, label).toBe(true);
        }
        await p.goto('/en/app/inbox', { waitUntil: 'networkidle' });
      }

      // Lines
      await p.goto('/en/app/lines', { waitUntil: 'networkidle' });
      const lnotice = p.getByTestId('lines-archive-notice');
      await expect(lnotice, label).toBeVisible();
      await expect(lnotice.getByTestId('lines-archive-fix'), label).toHaveAttribute('href', new RegExp(`relink=${line.id}`));
      await noSideScroll(p);
      if (width === 390) await tapTargets(lnotice);

      // Cerrar: no vuelve en esta sesión (recargar), sí en otra.
      if (look === 'current' && theme === 'light') {
        await lnotice.getByTestId('lines-archive-close').click();
        await expect(lnotice).toHaveCount(0);
        await p.reload({ waitUntil: 'networkidle' });
        await expect(p.getByTestId('chat-row').first()).toBeVisible();
        await expect(p.getByTestId('lines-archive-notice')).toHaveCount(0);
        await p.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await p.getByTestId('inbox-archive-close').click();
        await expect(p.getByTestId('inbox-archive-notice')).toHaveCount(0);
        await p.reload({ waitUntil: 'networkidle' });
        await expect(p.locator('.ib-item', { hasText: name })).toBeVisible();
        await expect(p.getByTestId('inbox-archive-notice')).toHaveCount(0);
      }
      expect(errors, `${label}\n${errors.join('\n')}`).toEqual([]);
      await ctx.close();
    }
  }

  // Arreglado (se volvió a vincular): el aviso se va.
  await sql("UPDATE inbox_accounts SET archive_sync_error = '' WHERE id = ?", [inbox.id]);
  await sql("UPDATE groups_numbers SET archive_sync_error = '' WHERE id = ?", [line.id]);
  const ctx = await context(browser, 1280, 'light');
  const p = await ctx.newPage();
  await p.goto('/en/app/lines', { waitUntil: 'networkidle' });
  await expect(p.getByTestId('lines-archive-notice')).toHaveCount(0);
  await ctx.close();
});

test('Lines › Ajustes: un proveedor que no sincroniza el archivado lo dice', async ({ page, request }) => {
  const line = await linesNumber(request);
  await sql("UPDATE groups_numbers SET provider = 'waha' WHERE id = ?", [line.id]);
  try {
    await page.goto(`/en/app/lines/settings?tab=numbers&relink=${line.id}`, { waitUntil: 'networkidle' });
    const row = page.locator(`[data-number-id="${line.id}"]`);
    await row.getByTestId('line-row').click();
    await expect(row.getByTestId('line-archive-unsupported')).toBeVisible();
  } finally {
    await request.delete(`/api/groups/numbers/${line.id}`).catch(() => null);
  }
});

test('Inbox y Lines: lo que detecta el chequeo de salud (archive_health) usa el mismo aviso', async ({ page, request }) => {
  const inbox = await linkInbox(request);
  const line = await linesNumber(request);
  await sql("UPDATE inbox_accounts SET archive_health = 'missing_key' WHERE id = ?", [inbox.id]);
  await sql("UPDATE groups_numbers SET archive_health = 'push_failing' WHERE id = ?", [line.id]);
  try {
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('inbox-archive-notice')).toBeVisible();
    await page.goto('/en/app/lines', { waitUntil: 'networkidle' });
    await expect(page.locator(`[data-testid="lines-archive-notice"][data-number="${line.id}"]`)).toBeVisible();
  } finally {
    await sql("UPDATE inbox_accounts SET archive_health = '' WHERE id = ?", [inbox.id]);
    await sql("UPDATE groups_numbers SET archive_health = '' WHERE id = ?", [line.id]);
  }
});
