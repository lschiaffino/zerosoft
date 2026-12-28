import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Resumen del día con IA (lib/wa-day-digest.ts) en la tarjeta "Hoy" de Lines y de Inbox, con el WhatsApp y el modelo
 * falsos: el botón lo pide, el panel muestra el panorama y cada chat de hoy, un chat se abre con un clic, Esc y
 * "Ocultar" lo pliegan (y "Ver" lo vuelve a mostrar sin pedirlo de nuevo), y con la IA apagada lo dice. En los cinco
 * aspectos (Actual, Líneas, Clásico, Líquido, Retro), a 1280 y a 390, claro y oscuro alternados (a 390 al revés, así
 * cada aspecto pasa por los dos), sin scroll lateral y con objetivos de 40 px. Una persona propia por ancho (su
 * aspecto no toca a las demás). Nombres y números inventados. Con WA_DIGEST_SHOTS=<carpeta> guarda capturas.
 */

test.describe.configure({ timeout: 900_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

type Ev = Record<string, unknown>;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un mensaje que llega hoy de un contacto inventado, con una pregunta (y el id de su chat en WhatsApp). */
function incoming(name: string): { jid: string; phone: string; events: Ev[] } {
  const p = phone();
  const events = [
    {
      type: 'message',
      chatId: `${p}@s.whatsapp.net`,
      isGroup: false,
      fromMe: false,
      senderPhone: p,
      senderName: name,
      providerMessageId: `dg-${uid()}`,
      body: `Can you send the invoice ${uid()}?`,
      timestamp: new Date(Date.now() - 60_000).toISOString(),
    },
  ];
  return { jid: `${p}@s.whatsapp.net`, phone: p, events };
}

async function linesWebhook(ctx: BrowserContext): Promise<{ id: string; path: string }> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Digest ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await ctx.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await ctx.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await ctx.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, path: new URL(webhookUrl).pathname };
}

async function inboxWebhook(ctx: BrowserContext, email: string): Promise<{ account: string; path: string }> {
  expect((await ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect
    .poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 })
    .toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret, a.owner_id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  return { account: String(row.id), path: `/api/inbox/webhook/${String(row.id)}/${String(row.webhook_secret)}` };
}

async function post(ctx: BrowserContext, path: string, events: Ev[]) {
  const res = await ctx.request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

/** Los botones de la tarjeta (con el resumen abierto) miden al menos 40 px de alto. */
async function tapTargets(page: Page) {
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('[data-testid="daily-brief"] button')) {
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.height < 40) out.push(`${el.dataset.testid ?? el.className} ${Math.round(box.height)}`);
    }
    return out;
  });
  expect(small).toEqual([]);
}

async function shot(page: Page, name: string) {
  const dir = process.env.WA_DIGEST_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

/**
 * En la tarjeta ya visible: pide el resumen, espera la respuesta y comprueba el panel; Esc lo pliega con el foco en el
 * botón, "Ver" lo trae sin otro pedido, y "Ocultar" también lo pliega. Devuelve el botón del chat `chatId`.
 */
async function runDigest(page: Page, endpoint: string, chatId: string, label: string) {
  const card = page.getByTestId('daily-brief');
  await expect(card).toBeVisible({ timeout: 90_000 });
  const run = card.getByTestId('daily-brief-digest');
  await expect(run).toBeVisible();
  await expect(run).toHaveAttribute('aria-expanded', 'false');
  const answered = page.waitForResponse((r) => r.url().includes(endpoint) && r.request().method() === 'POST');
  await run.click();
  const res = await answered;
  expect(res.status()).toBe(200);
  const panel = card.getByTestId('daily-brief-digest-panel');
  const result = panel.getByTestId('daily-brief-digest-result');
  await expect(result).toBeVisible();
  const chat = result.locator(`[data-testid="daily-brief-digest-chat"][data-chat-id="${chatId}"]`);
  await expect(chat).toBeVisible();
  // Cada chat dice su ánimo.
  await expect(chat.locator('[data-mood]')).toHaveCount(1);
  await noSideScroll(page);
  await tapTargets(page);
  await shot(page, `${label}-open`);

  // Esc dentro del panel lo pliega; el foco queda en el botón para volver a abrirlo.
  await panel.getByTestId('daily-brief-digest-hide').focus();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(run).toBeFocused();
  // "Ver" lo trae de nuevo sin pedirlo otra vez.
  let again = 0;
  const count = (r: { url(): string; request(): { method(): string } }) => {
    if (r.url().includes(endpoint) && r.request().method() === 'POST') again++;
  };
  page.on('response', count);
  await run.click();
  await expect(result).toBeVisible();
  page.off('response', count);
  expect(again).toBe(0);
  // "Ocultar" también lo pliega, y lo vuelve a abrir para seguir.
  await panel.getByTestId('daily-brief-digest-hide').click();
  await expect(panel).toHaveCount(0);
  await run.click();
  await expect(chat).toBeVisible();
  return chat;
}

for (const [w, width] of [1280, 390].entries()) {
  test(`Lines e Inbox: resumen del día con IA en los cinco aspectos (${width})`, async ({ browser }) => {
    const baseURL = test.info().project.use.baseURL as string;
    const ctx = await browser.newContext({ baseURL, viewport: { width, height: width > 500 ? 800 : 844 } });
    try {
      const email = `dgst-${uid()}@${uid()}.dgst-e2e.test`;
      await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
      const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Digest', locale: 'en' } });
      expect(onb.ok(), await onb.text()).toBe(true);
      await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
      // La tarjeta "Hoy" arranca apagada: se prende (Ajustes › Avisos › Resumen del día › Avanzado).
      expect((await ctx.request.patch('/api/daily-brief', { data: { card: true } })).ok()).toBe(true);
      const lines = await linesWebhook(ctx);
      const inbox = await inboxWebhook(ctx, email);

      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
      page.on('response', (res) => {
        if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
      });

      for (const [i, look] of LOOKS.entries()) {
        const theme = (i + w) % 2 === 0 ? 'light' : 'dark';
        await test.step(`${look}/${theme}`, async () => {
          expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
          await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);

          // Lines: un chat nuevo de hoy entra en el resumen y se abre desde ahí.
          const lmsg = incoming(`Digest ${uid()}`);
          await post(ctx, lines.path, lmsg.events);
          const [lchat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND phone = ?', [lines.id, lmsg.phone]);
          expect(lchat, 'el chat de Lines').toBeTruthy();
          await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          const lrow = await runDigest(page, '/api/groups/brief', String(lchat.id), `lines-${look}-${theme}-${width}`);
          await lrow.click();
          await expect(page).toHaveURL(new RegExp(`/app/lines/inbox/${String(lchat.id)}`));

          // Inbox: lo mismo con su número.
          const imsg = incoming(`Digest ${uid()}`);
          await post(ctx, inbox.path, imsg.events);
          const threadOf = () => sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [inbox.account, imsg.jid]);
          await expect.poll(async () => (await threadOf()).length, { timeout: 30_000 }).toBe(1);
          const [ithread] = await threadOf();
          await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const irow = await runDigest(page, '/api/inbox/brief', String(ithread.id), `inbox-${look}-${theme}-${width}`);
          await irow.click();
          await expect(page).toHaveURL(new RegExp(`[?&]t=${String(ithread.id)}`));
        });
      }

      // Con la IA apagada, el panel lo dice (y no hay resultado).
      await test.step('IA apagada', async () => {
        await ctx.addCookies([
          { name: 'groups_ai_fake', value: 'off', url: baseURL },
          { name: 'inbox_ai_fake', value: 'off', url: baseURL },
        ]);
        for (const [path, endpoint] of [
          ['/en/app/lines/inbox', '/api/groups/brief'],
          ['/en/app/inbox', '/api/inbox/brief'],
        ] as const) {
          await page.goto(path, { waitUntil: 'networkidle' });
          const card = page.getByTestId('daily-brief');
          await expect(card).toBeVisible({ timeout: 90_000 });
          const answered = page.waitForResponse((r) => r.url().includes(endpoint) && r.request().method() === 'POST');
          await card.getByTestId('daily-brief-digest').click();
          expect((await answered).status()).toBe(503);
          await expect(card.getByTestId('daily-brief-digest-error')).toHaveAttribute('data-code', 'ai_disabled');
          await expect(card.getByTestId('daily-brief-digest-result')).toHaveCount(0);
          await noSideScroll(page);
        }
      });
      expect(errors.filter((e) => !e.startsWith('503 ')), errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}
