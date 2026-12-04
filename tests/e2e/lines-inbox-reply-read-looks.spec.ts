import { expect, test, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Responder desde el teléfono deja el chat leído" (#903) en los cinco aspectos (Actual, Líneas, Clásico, Líquido,
 * Retro), en Lines y en Inbox. En cada aspecto: llegan dos mensajes y el globito de no leídos se ve con un 2; llega la
 * respuesta propia (fromMe) y el globito se va; en Lines, al abrir el chat, no queda el separador de no leídos.
 * Una persona propia (cambia su aspecto sin tocar a las demás), con una línea falsa en Lines y un número falso en
 * Inbox. Aspectos pares en claro, impares en oscuro. Nombres y números inventados.
 */

test.describe.configure({ timeout: 600_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

type Ev = Record<string, unknown>;

/** Dos mensajes que llegan y, un minuto después, la respuesta desde el teléfono (fromMe). */
function conversation(name: string): [Ev[], Ev[]] {
  const p = phone();
  const tag = uid();
  const t0 = Date.now() - 10 * 60_000;
  const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
  const base = { type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false };
  return [
    [
      { ...base, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `in1-${tag}`, body: 'hola', timestamp: at(0) },
      { ...base, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `in2-${tag}`, body: 'una pregunta', timestamp: at(1) },
    ],
    [{ ...base, fromMe: true, senderPhone: '', senderName: '', providerMessageId: `out-${tag}`, body: 'respuesta', status: 'sent', timestamp: at(2) }],
  ];
}

async function linesWebhook(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Leído ${uid()}` } });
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

test('Lines e Inbox: responder desde el teléfono deja el chat leído en los cinco aspectos', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  try {
    const email = `rrl-${uid()}@${uid()}.rrl-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Read', locale: 'en' } });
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
      await test.step(`${look}/${theme}`, async () => {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);

        // Lines.
        const lname = `Leído ${uid()}`;
        const [lin, lout] = conversation(lname);
        await post(ctx, linesHook, lin);
        await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const lrow = page.getByRole('link', { name: new RegExp(lname) }).first();
        await expect(lrow.getByTestId('row-unread')).toBeVisible({ timeout: 30_000 });
        await expect(lrow.getByTestId('row-unread')).toHaveText('2');
        await post(ctx, linesHook, lout);
        await page.reload({ waitUntil: 'networkidle' });
        await expect(lrow).toBeVisible();
        await expect(lrow.getByTestId('row-unread')).toHaveCount(0);
        await lrow.click();
        await expect(page.locator('.gr-msg-out').first()).toBeVisible();
        await expect(page.locator('#wa-unread')).toHaveCount(0);

        // Inbox.
        const iname = `Leído ${uid()}`;
        const [iin, iout] = conversation(iname);
        await post(ctx, inboxHook, iin);
        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const irow = page.locator('.ib-item', { hasText: iname });
        await expect(irow.getByTestId('row-unread')).toBeVisible({ timeout: 30_000 });
        await expect(irow.getByTestId('row-unread')).toHaveText('2');
        await post(ctx, inboxHook, iout);
        await page.reload({ waitUntil: 'networkidle' });
        await expect(irow).toBeVisible();
        await expect(irow.getByTestId('row-unread')).toHaveCount(0);
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
