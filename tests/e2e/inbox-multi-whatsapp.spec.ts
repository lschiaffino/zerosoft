import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox con varios números de WhatsApp (el WhatsApp falso, GROUPS_FAKE=1): en Ajustes, "Vincular otro número" abre
 * su propio QR y el número queda en su tarjeta; el chat nuevo y el mensaje nuevo eligen desde qué número se escribe;
 * desvincular uno deja el otro. 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll lateral. Cada test con
 * su propia persona (la cookie de identidad de e2e). Con MULTI_WA_SHOTS=<carpeta> guarda capturas para mirarlas.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function person(browser: Browser, width = 1280, theme?: 'light' | 'dark'): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `mwa-${uid()}@${uid()}.mwa-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }, ...(theme ? [{ name: 'zs_theme', value: theme, url: baseURL }] : [])]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Multi', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage(), email };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(target: Page | Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.MULTI_WA_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

type Acc = { id: string; kind: string; status: string };
const waAccounts = async (ctx: BrowserContext) => ((await (await ctx.request.get('/api/inbox/accounts')).json()) as { accounts: Acc[] }).accounts.filter((a) => a.kind === 'whatsapp');

/** El primer número, por la API (vincular tiene tope por IP: cada vinculación de un test va con su propia IP). */
async function linkFirst(ctx: BrowserContext) {
  expect((await ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 15_000 }).toBe('connected');
}

/** El segundo número, por la API con su propia IP (para los tests que miran otra cosa). */
async function linkSecond(ctx: BrowserContext): Promise<string> {
  const res = await ctx.request.post('/api/inbox/whatsapp?add=1', waLinkIp());
  expect(res.ok(), await res.text()).toBe(true);
  const id = ((await res.json()) as { account: { id: string } }).account.id;
  await expect.poll(async () => ((await (await ctx.request.get(`/api/inbox/whatsapp?account=${id}`)).json()) as { state: { status: string } }).state.status, { timeout: 15_000 }).toBe('connected');
  return id;
}

test('vincular otro número desde Ajustes, elegir desde cuál escribir y desvincular uno solo', async ({ browser }) => {
  test.setTimeout(180_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser);
  const page = owner.page;
  const errors = watchErrors(page);
  try {
    await linkFirst(owner.ctx);
    await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
    const cards = page.getByTestId('inbox-wa-card');
    await expect(cards).toHaveCount(1);

    // "Vincular otro número": su propio QR; al quedar vinculado, su tarjeta.
    await cards.first().getByTestId('inbox-wa-add').click();
    const qr = page.getByRole('dialog');
    await expect(qr.getByRole('img')).toBeVisible();
    await expect(qr.getByRole('status')).toBeVisible({ timeout: 20_000 });
    await qr.getByRole('button').last().click();
    await expect(qr).toBeHidden();
    await expect(cards).toHaveCount(2);
    const accs = await waAccounts(owner.ctx);
    expect(accs.map((a) => a.status)).toEqual(['connected', 'connected']);
    // Agregar se ofrece en el último número.
    await expect(page.getByTestId('inbox-wa-add')).toHaveCount(1);
    await expect(cards.last().getByTestId('inbox-wa-add')).toBeVisible();

    // Chat nuevo: arriba se elige el número; el chat sale del elegido.
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await page.getByTestId('side-new').click();
    const panel = page.getByRole('dialog', { name: 'New chat' });
    const from = panel.getByTestId('inbox-nc-account');
    await expect(from).toBeVisible();
    await expect(from.locator('option')).toHaveCount(2);
    await expect(from).toHaveValue(accs[0].id);
    await from.selectOption(accs[1].id);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();

    // Mensaje nuevo (la API del panel): el número elegido.
    const to = `5491${Math.floor(1e9 + Math.random() * 8e9)}`;
    const made = await owner.ctx.request.post('/api/inbox/compose', { data: { channel: 'whatsapp', to, accountId: accs[1].id } });
    expect(made.ok(), await made.text()).toBe(true);
    const thread = ((await made.json()) as { thread: { id: string; accountId: string } }).thread;
    expect(thread.accountId).toBe(accs[1].id);

    // Desvincular el segundo deja el primero vinculado.
    await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
    await cards.last().getByTestId('inbox-wa-unlink').click();
    await page.getByTestId('inbox-wa-unlink-yes').click();
    await expect.poll(async () => (await waAccounts(owner.ctx)).map((a) => a.status)).toEqual(['connected', 'disconnected']);
    await expect(cards.first().getByTestId('inbox-wa-unlink')).toBeVisible();
    await expect(cards.last().getByTestId('inbox-wa-link')).toBeVisible();
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await owner.ctx.close();
  }
});

test('dos números en los cinco aspectos: claro a 1280 y oscuro a 390', async ({ browser }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    await linkFirst(owner.ctx);
    await linkSecond(owner.ctx);
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
        await ctx.addCookies([
          { name: 'zs_e2e_as', value: owner.email, url: baseURL },
          { name: 'zs_theme', value: theme, url: baseURL },
        ]);
        const page = await ctx.newPage();
        const errors = watchErrors(page);
        await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.getByTestId('inbox-wa-card')).toHaveCount(2);
        await noSideScroll(page);
        await shot(page.locator('#accounts'), `multi-wa-settings-${look}-${theme}-${width}`);

        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        // A 390 el lateral está escondido: el chat nuevo se abre desde el botón de la lista.
        await page.getByTestId(width < 500 ? 'ib-compose' : 'side-new').click();
        const panel = page.getByRole('dialog', { name: 'New chat' });
        await expect(panel.getByTestId('inbox-nc-account')).toBeVisible();
        await noSideScroll(page);
        await shot(panel, `multi-wa-newchat-${look}-${theme}-${width}`);
        expect(errors, errors.join('\n')).toEqual([]);
        await ctx.close();
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
