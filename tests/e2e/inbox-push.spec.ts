import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox › Ajustes › Avisos: con los avisos prendidos, un mensaje nuevo de WhatsApp (el falso) deja el aviso push de
 * ese chat para los navegadores de la persona; apagados, no. El navegador de prueba no tiene servicio de push: la
 * suscripción se manda por la API con un endpoint de prueba (GROUPS_PUSH_FAKE=1), y el interruptor se mira y se apaga
 * desde la pantalla, en claro y en oscuro, a 1280 y a 390. Cada test con su propia persona.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function person(browser: Browser, width: number, theme: 'light' | 'dark'): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `ipush-${uid()}@${uid()}.ipush-e2e.test`;
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL },
    { name: 'zs_theme', value: theme, url: baseURL },
  ]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Push', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage(), email };
}

async function webhook(ctx: BrowserContext, email: string): Promise<string> {
  expect((await ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 15_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [row] = (await db.execute({ sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", args: [email] })).rows;
    return `/api/inbox/webhook/${String(row.id)}/${String(row.webhook_secret)}`;
  } finally {
    db.close();
  }
}

async function incoming(ctx: BrowserContext, hook: string) {
  const p = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const res = await ctx.request.post(hook, {
    data: { events: [{ type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: `Push ${uid()}`, providerMessageId: `ipush-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

async function inboxPushes(email: string): Promise<number> {
  const db = e2eDb();
  try {
    const [row] = (await db.execute({ sql: "SELECT COUNT(*) AS n FROM groups_notifications n JOIN users u ON u.id = n.person_id WHERE u.email = ? AND n.url LIKE '/app/inbox?t=%'", args: [email] })).rows;
    return Number(row.n);
  } finally {
    db.close();
  }
}

for (const theme of ['light', 'dark'] as const) for (const width of [1280, 390]) {
  test(`Inbox: avisos push de los mensajes nuevos (${theme}, ${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page, email } = await person(browser, width, theme);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    try {
      const hook = await webhook(ctx, email);

      // Apagados (lo de siempre): un mensaje no deja aviso.
      await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const toggle = page.getByTestId('inbox-push-toggle');
      await expect(toggle).toBeVisible();
      await expect(toggle).not.toBeChecked();
      const box = await toggle.boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= width, `toggle ${JSON.stringify(box)}`).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await incoming(ctx, hook);
      expect(await inboxPushes(email)).toBe(0);

      // Prendidos con la suscripción de este navegador: el mensaje nuevo deja su aviso.
      const on = await ctx.request.put('/api/inbox/push', { data: { on: true, subscription: { endpoint: `http://push.e2e.test/${uid()}`, keys: { p256dh: 'k', auth: 'a' } } } });
      expect(on.ok(), await on.text()).toBe(true);
      await incoming(ctx, hook);
      await expect.poll(() => inboxPushes(email), { timeout: 15_000 }).toBe(1);

      // Desde la pantalla: prendido, y se apaga.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(toggle).toBeChecked();
      await toggle.click();
      await expect(page.getByTestId('inbox-push-note')).toBeVisible();
      await expect(toggle).not.toBeChecked();
      expect(((await (await ctx.request.get('/api/inbox/push')).json()) as { on: boolean }).on).toBe(false);
      await incoming(ctx, hook);
      expect(await inboxPushes(email)).toBe(1);
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}
