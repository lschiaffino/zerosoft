import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lo sin leer dentro de la conversación, como WhatsApp, en Lines y en Inbox, en los cinco aspectos (Actual, Líneas,
 * Clásico, Líquido, Retro), claro y oscuro, a 1280 y a 390 de ancho:
 *
 * - Un chat ya leído recibe más mensajes de los que entran en pantalla. Al abrirlo, el separador "N mensajes sin
 *   leer" está antes del primero nuevo, la conversación arranca ahí (el separador a la vista, el último no).
 * - Leyendo más arriba, lo que llega se cuenta en el botón para ir al final; tocarlo lleva abajo de todo y el número
 *   se va.
 *
 * Una persona propia (cambia su aspecto sin tocar a las demás), con una línea falsa en Lines y un número falso en
 * Inbox. Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 900_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Cada tema pasa por los dos anchos: claro en 1280, 390 y 1280; oscuro en 390 y 1280.
const WIDTHS = [1280, 390, 390, 1280, 1280] as const;
const NEW = 40;

type Ev = Record<string, unknown>;

/** Un chat 1:1: `n` mensajes que llegan, desde start, uno cada step ms. */
function incoming(p: string, name: string, n: number, start: number, step = 60_000): Ev[] {
  const tag = uid();
  return Array.from({ length: n }, (_, i) => ({
    type: 'message',
    chatId: `${p}@s.whatsapp.net`,
    isGroup: false,
    fromMe: false,
    senderPhone: p,
    senderName: name,
    providerMessageId: `u-${tag}-${i}`,
    body: `mensaje ${i + 1} ${tag}`,
    timestamp: new Date(start + i * step).toISOString(),
  }));
}

async function linesWebhook(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Sin leer ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await ctx.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await ctx.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await ctx.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return new URL(webhookUrl).pathname;
}

async function inboxWebhook(ctx: BrowserContext, email: string): Promise<string> {
  expect((await ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect
    .poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 })
    .toBe('connected');
  const db = e2eDb();
  try {
    const [row] = (
      await db.execute({
        sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?",
        args: [email],
      })
    ).rows;
    return `/api/inbox/webhook/${String(row.id)}/${String(row.webhook_secret)}`;
  } finally {
    db.close();
  }
}

async function post(ctx: BrowserContext, path: string, events: Ev[]) {
  const res = await ctx.request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function shot(page: Page, name: string) {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
  await test.info().attach(name, { path, contentType: 'image/png' });
}

/**
 * El recorrido en una app: `list` abre la lista, `row` es la fila del chat, `msgs` los mensajes de la conversación.
 */
async function walk(
  ctx: BrowserContext,
  page: Page,
  hook: string,
  app: { list: string; row: (name: string) => Locator; open: (row: Locator) => Promise<void>; msgs: Locator; label: string },
) {
  const p = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const name = `Sin leer ${uid()}`;
  const t0 = Date.now() - 3 * 60 * 60_000;

  // Un chat con historia ya leída.
  await post(ctx, hook, incoming(p, name, 6, t0));
  await page.goto(app.list, { waitUntil: 'networkidle' });
  const row = app.row(name);
  await expect(row).toBeVisible({ timeout: 30_000 });
  await app.open(row);
  await expect(app.msgs.last()).toBeVisible();
  await expect(page.getByTestId('unread-sep')).toBeVisible();
  // Leído: vuelve a la lista sin globito.
  await page.goto(app.list, { waitUntil: 'networkidle' });
  await expect(row.getByTestId('row-unread')).toHaveCount(0, { timeout: 30_000 });

  // Llegan más de los que entran en pantalla.
  await post(ctx, hook, incoming(p, name, NEW, t0 + 60 * 60_000));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(row.getByTestId('row-unread')).toHaveText(String(NEW), { timeout: 30_000 });
  await app.open(row);
  const sep = page.getByTestId('unread-sep');
  await expect(sep).toBeVisible();
  await expect(sep).toHaveAttribute('role', 'separator');
  await expect(sep).toContainText(String(NEW));
  // Arranca en lo sin leer: el separador a la vista, el último mensaje abajo, fuera de la pantalla.
  await expect(sep).toBeInViewport();
  await expect(app.msgs.last()).not.toBeInViewport();
  // El separador va justo antes del primero nuevo.
  const firstNew = sep.locator('xpath=following-sibling::*[@data-testid="wa-message"][1]');
  await expect(firstNew).toContainText('mensaje 1 ');
  await shot(page, `${app.label}-separator`);

  // Leyendo más arriba, lo que llega se cuenta en el botón para ir al final.
  const toEnd = page.getByTestId('to-end');
  await expect(toEnd).toBeVisible();
  await expect(page.getByTestId('to-end-count')).toHaveCount(0);
  await post(ctx, hook, incoming(p, name, 2, Date.now() - 5_000, 1_000));
  await expect(page.getByTestId('to-end-count')).toHaveText('2', { timeout: 30_000 });
  await expect(sep).toBeInViewport();
  await shot(page, `${app.label}-to-end-count`);
  await toEnd.click();
  await expect(app.msgs.last()).toBeInViewport();
  await expect(toEnd).toHaveCount(0);
}

test('Lines e Inbox: separador de sin leer y mensajes nuevos en el botón para ir al final, en los cinco aspectos', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  try {
    const email = `uns-${uid()}@${uid()}.uns-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Unread', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const linesHook = await linesWebhook(ctx);
    const inboxHook = await inboxWebhook(ctx, email);

    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('response', (res) => {
      if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
    });

    for (const [i, look] of LOOKS.entries()) {
      const theme = i % 2 === 0 ? 'light' : 'dark';
      const width = WIDTHS[i];
      await test.step(`${look}/${theme}/${width}`, async () => {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize(width === 390 ? { width: 390, height: 844 } : { width: 1280, height: 800 });

        await walk(ctx, page, linesHook, {
          list: '/en/app/lines/inbox',
          row: (name) => page.getByRole('link', { name: new RegExp(name) }).first(),
          open: (row) => row.click(),
          msgs: page.getByTestId('wa-message'),
          label: `lines-${look}-${theme}-${width}`,
        });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        await walk(ctx, page, inboxHook, {
          list: '/en/app/inbox',
          row: (name) => page.getByTestId('inbox-row').filter({ hasText: name }),
          open: (row) => row.locator('.ib-row-btn').click(),
          msgs: page.getByTestId('wa-message'),
          label: `inbox-${look}-${theme}-${width}`,
        });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        // Sin scroll de costado en el teléfono.
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
