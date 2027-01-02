import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * Lines e Inbox: dar formato a lo que se escribe, como en WhatsApp Web. Al elegir texto en el campo aparece la barra
 * (negrita, cursiva, tachado, monoespaciado, código, viñetas, lista numerada y cita); aplicar lo mismo otra vez lo
 * saca; Ctrl/⌘+B, I, Shift+X y Shift+M lo hacen desde el teclado y Ctrl/⌘+Z lo deshace; Esc cierra la barra. Lo que
 * sale va con el formato de WhatsApp y la burbuja lo pinta. En los cinco aspectos, claro y oscuro, a 1280 y a 390,
 * sin scroll de costado y con la barra entera a la vista. Todo por testid, rol o atributos; textos inventados.
 */

test.describe.configure({ timeout: 360_000 });

const email = ownWorkspace('compose-format');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Una persona nueva con los datos de ejemplo de Lines (su aspecto no toca a nadie más). */
async function linesPerson(browser: Browser, baseURL: string): Promise<{ ctx: BrowserContext; chat: string }> {
  const who = `lines-format-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: who, url: baseURL }]);
  await ctx.request.get('/api/groups/numbers');
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [who]);
  expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
  const rows = ((await (await ctx.request.get('/api/groups/chats?limit=100')).json()) as { rows: Array<{ id: string; name: string }> }).rows.filter((c) => c.name);
  expect(rows.length).toBeGreaterThan(0);
  return { ctx, chat: rows[0].id };
}

/** Un chat de WhatsApp en el Inbox del workspace propio de este archivo. */
async function inboxChat(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
  const chatId = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: `Persona ${uid()}`, providerMessageId: `cf-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const [t] = await sql('SELECT id FROM inbox_threads WHERE external_id = ? ORDER BY created_at DESC LIMIT 1', [chatId]);
  return String(t.id);
}

const composer = (page: Page) => page.getByTestId('composer-input').filter({ visible: true }).first();
const bar = (page: Page) => page.getByTestId('compose-format-bar');
const fmt = (page: Page, kind: string) => bar(page).locator(`[data-format="${kind}"]`);

/** El campo listo (el chat ya hidratado: sin texto, Enviar deja lugar al micrófono). */
async function ready(page: Page) {
  await expect(composer(page)).toBeVisible({ timeout: 90_000 });
  await expect(composer(page)).toBeEditable();
  await expect(page.getByTestId('composer-send')).toHaveCount(0);
}

/** Elige `part` dentro de lo escrito (como arrastrar el mouse sobre esas letras). */
async function choose(field: Locator, part: string) {
  await field.evaluate((el, p) => {
    const area = el as HTMLTextAreaElement;
    const at = area.value.indexOf(p);
    area.focus();
    area.setSelectionRange(at, at + p.length);
  }, part);
}

async function flow(page: Page, sentTag: string) {
  const field = composer(page);
  await field.fill('nos vemos mañana temprano');
  await expect(bar(page)).toHaveCount(0);

  // Elegir una palabra muestra la barra; negrita la envuelve y la deja elegida; otra vez la saca.
  await choose(field, 'mañana');
  await expect(bar(page)).toBeVisible();
  await expect(bar(page)).toHaveAttribute('role', 'toolbar');
  await fmt(page, 'bold').click();
  await expect(field).toHaveValue('nos vemos *mañana* temprano');
  await expect(field).toBeFocused();
  await expect(bar(page)).toBeVisible();
  await fmt(page, 'bold').click();
  await expect(field).toHaveValue('nos vemos mañana temprano');
  await fmt(page, 'strike').click();
  await expect(field).toHaveValue('nos vemos ~mañana~ temprano');
  await fmt(page, 'strike').click();

  // Teclado: ⌘/Ctrl+I cursiva, ⌘/Ctrl+Shift+M monoespaciado, ⌘/Ctrl+Z deshace.
  await field.selectText();
  await field.press('ControlOrMeta+i');
  await expect(field).toHaveValue('_nos vemos mañana temprano_');
  await field.press('ControlOrMeta+z');
  await expect(field).toHaveValue('nos vemos mañana temprano');
  await field.selectText();
  await field.press('ControlOrMeta+Shift+m');
  await expect(field).toHaveValue('```nos vemos mañana temprano```');
  await field.press('ControlOrMeta+Shift+m');
  await expect(field).toHaveValue('nos vemos mañana temprano');

  // Esc cierra la barra y el texto queda como estaba.
  await field.selectText();
  await expect(bar(page)).toBeVisible();
  await field.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await expect(field).toHaveValue('nos vemos mañana temprano');

  // Por renglón: viñetas, números y cita.
  await field.fill('pan\nleche');
  await field.selectText();
  await fmt(page, 'bullets').click();
  await expect(field).toHaveValue('- pan\n- leche');
  await fmt(page, 'numbers').click();
  await expect(field).toHaveValue('1. pan\n2. leche');
  await fmt(page, 'quote').click();
  await expect(field).toHaveValue('> pan\n> leche');

  // Algo que ya tiene una parte en negrita: toda en negrita, sin asteriscos sueltos adentro.
  await field.fill('hola *mundo* chau');
  await field.selectText();
  await fmt(page, 'bold').click();
  await expect(field).toHaveValue('*hola mundo chau*');

  // Negrita sobre una palabra de adentro se la saca solo a esa, como en un editor de texto (antes anidaba:
  // "*hola *mundo* chau*"); la palabra queda elegida y otra vez la pone, en un solo tramo. ⌘/Ctrl+Z vuelve atrás.
  await choose(field, 'mundo');
  await fmt(page, 'bold').click();
  await expect(field).toHaveValue('*hola* mundo *chau*');
  await expect.poll(() => field.evaluate((el) => { const a = el as HTMLTextAreaElement; return a.value.slice(a.selectionStart, a.selectionEnd); })).toBe('mundo');
  await field.press('ControlOrMeta+b');
  await expect(field).toHaveValue('*hola mundo chau*');
  await choose(field, 'chau');
  await field.press('ControlOrMeta+b');
  await expect(field).toHaveValue('*hola mundo* chau');
  await field.press('ControlOrMeta+z');
  await expect(field).toHaveValue('*hola mundo chau*');

  // Lo que sale va con el formato de WhatsApp y la burbuja lo pinta en negrita. Elegir solo parte de la palabra
  // toma la palabra entera: WhatsApp no pinta media palabra ("listo fm*t12*3" salía con los asteriscos).
  await field.fill(`listo ${sentTag}`);
  await choose(field, sentTag.slice(2, -2));
  await field.press('ControlOrMeta+b');
  await expect(field).toHaveValue(`listo *${sentTag}*`);
  await field.press('Enter');
  await expect(field).toHaveValue('');
  await expect(page.getByTestId('wa-message').filter({ hasText: sentTag }).locator('strong')).toHaveText(sentTag, { timeout: 30_000 });
}

/** La barra en los cinco aspectos, claro y oscuro, a 1280 y 390: entera a la vista y sin scroll de costado. */
async function looks(page: Page, request: APIRequestContext, ctxAddTheme: (theme: string) => Promise<void>, url: string, name: string, testInfo: { outputPath: (p: string) => string }) {
  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await ctxAddTheme(theme);
      await test.step(`${name} ${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(url, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await ready(page);
        await composer(page).fill('Te paso la dirección y el horario de mañana');
        await choose(composer(page), 'dirección y el horario');
        await expect(bar(page)).toBeVisible();
        const box = await bar(page).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
        // Cada botón con lugar para tocarlo.
        for (const b of await bar(page).getByRole('button').all()) expect((await b.boundingBox())!.width).toBeGreaterThanOrEqual(24);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: testInfo.outputPath(`${name}-format-${look}-${theme}-${width}.png`) });
        await composer(page).fill('');
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
}

test('Lines: barra de formato y atajos al escribir, en los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const { ctx, chat } = await linesPerson(browser, baseURL!);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/en/app/lines/inbox/${chat}`, { waitUntil: 'networkidle' });
    await ready(page);
    await flow(page, `fmt${uid()}`);
    await looks(page, ctx.request, (theme) => ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]), `/en/app/lines/inbox/${chat}`, 'lines', testInfo);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('Inbox: barra de formato y atajos al escribir, en los cinco aspectos', async ({ page, request, context, baseURL }, testInfo) => {
  expect(email).toContain('@');
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const id = await inboxChat(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/en/app/inbox?t=${id}`, { waitUntil: 'networkidle' });
  await ready(page);
  await flow(page, `fmt${uid()}`);
  await looks(page, request, (theme) => context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]), `/en/app/inbox?t=${id}`, 'inbox', testInfo);
  expect(errors).toEqual([]);
});
