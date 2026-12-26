import fs from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Locator } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Lines, "Lo primero" (la contraparte de la de Inbox, como el Home de Superhuman Mail): sin chat abierto, el panel
 * de la derecha muestra los tres chats sin responder, tuyos o de nadie, que más esperan. Ordena por espera (tope de
 * tres días) con lo tuyo y las preguntas adelante, deja afuera lo asignado a otra persona, Cerrar saca uno y sube el
 * siguiente, Deshacer lo reabre y abrir uno lo abre en la bandeja. En los cinco aspectos, claro y oscuro, a 1280; a
 * 390 el panel sin chat no está (solo la lista) y no hay scroll de costado. Con los datos de ejemplo; todo por
 * testid, rol o atributos; las horas son relativas a ahora.
 */

test.describe.configure({ timeout: 300_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql<T>(query: string, args: Array<string | number | null>): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: query, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

async function newPerson(browser: Browser, baseURL: string): Promise<{ ctx: BrowserContext; me: string }> {
  const email = `lines-first-up-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await ctx.request.get('/api/groups/numbers');
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [email]);
  const [row] = await sql<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
  expect(row, 'persona de prueba').toBeTruthy();
  return { ctx, me: String(row.id) };
}

type Chat = { id: string; name: string; kind: string };

/** La etiqueta (VIP, Pregunta, Tuyo) se lee como etiqueta: un fondo distinto del de atrás, o un borde o relieve. */
async function tagStandsOut(tag: Locator): Promise<boolean> {
  return tag.evaluate((el) => {
    const s = getComputedStyle(el);
    const clear = (c: string) => c === 'transparent' || /rgba\(.*,\s*0\)$/.test(c);
    let back = 'rgb(255, 255, 255)';
    for (let p = el.parentElement; p; p = p.parentElement) {
      const c = getComputedStyle(p).backgroundColor;
      if (!clear(c)) { back = c; break; }
    }
    return (!clear(s.backgroundColor) && s.backgroundColor !== back) || s.boxShadow !== 'none' || parseFloat(s.borderTopWidth) > 0;
  });
}

test('Lines, lo primero: los tres chats que más esperan, tuyo y pregunta adelante, cerrar y deshacer, abrir, aspectos', async ({ browser, baseURL }, testInfo) => {
  const { ctx, me } = await newPerson(browser, baseURL!);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try {
    expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
    const chats = ((await (await ctx.request.get('/api/groups/chats?limit=100')).json()) as { rows: Chat[] }).rows.filter((c) => c.name);
    expect(chats.length).toBeGreaterThan(4);
    const [a, b, c, d, e] = chats;

    // Nada espera, salvo cinco: a hace 3 días, b hace 2, c hace 1, d hace una hora (tuyo y con una pregunta) y e hace
    // 4 días pero asignado a otra persona (no va).
    const now = Date.now();
    const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
    await sql("UPDATE groups_chats SET awaiting_since = NULL, assigned_to = NULL, status = 'open', archived_at = NULL WHERE user_id = ?", [me]);
    const waiting: Array<[Chat, number, string, string | null]> = [
      [a, 72, 'Te paso los planos', null],
      [b, 48, 'Quedo atento', null],
      [c, 24, 'Te mando el contrato', null],
      [d, 1, 'Me confirmás el sábado?', me],
      [e, 96, 'Hola', `other-${uid()}`],
    ];
    for (const [chat, hours, preview, who] of waiting)
      await sql('UPDATE groups_chats SET awaiting_since = ?, last_message_preview = ?, assigned_to = ? WHERE id = ?', [ago(hours), preview, who, chat.id]);

    const card = page.getByTestId('first-up');
    const items = card.getByTestId('first-up-item');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    await expect(card).toHaveAttribute('data-state', 'ok', { timeout: 60_000 });
    // a (72 h), b (48 h), d (1 h + tuyo + pregunta) delante de c (24 h); e no está.
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toHaveAttribute('data-chat', a.id);
    await expect(items.nth(1)).toHaveAttribute('data-chat', b.id);
    await expect(items.nth(2)).toHaveAttribute('data-chat', d.id);
    await expect(items.nth(2).locator('[data-testid="first-up-reason"][data-reason="mine"]')).toBeVisible();
    await expect(items.nth(2).locator('[data-testid="first-up-reason"][data-reason="question"]')).toBeVisible();
    await expect(card.locator(`[data-chat="${e.id}"]`)).toHaveCount(0);

    // Cerrar saca a y sube c; el chat queda cerrado. Deshacer lo reabre.
    await items.nth(0).getByTestId('first-up-done').click();
    await expect(items.nth(0)).toHaveAttribute('data-chat', b.id);
    await expect(items.nth(2)).toHaveAttribute('data-chat', c.id);
    await expect.poll(async () => (await sql<{ status: string }>('SELECT status FROM groups_chats WHERE id = ?', [a.id]))[0]?.status).toBe('closed');
    await card.getByTestId('first-up-undo').click();
    await expect(items.nth(0)).toHaveAttribute('data-chat', a.id);
    await expect(card.getByTestId('first-up-undo')).toHaveCount(0);
    await expect.poll(async () => (await sql<{ status: string }>('SELECT status FROM groups_chats WHERE id = ?', [a.id]))[0]?.status).toBe('open');

    // En los cinco aspectos, claro y oscuro, a 1280 (la tarjeta) y a 390 (solo la lista, sin scroll de costado).
    for (const look of LOOKS) {
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const width of [1280, 390]) {
        for (const theme of ['light', 'dark'] as const) {
          await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
            await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            if (width > 500) {
              await expect(items).toHaveCount(3, { timeout: 60_000 });
              const box = await card.boundingBox();
              expect(box && box.width).toBeLessThanOrEqual(381);
              // Retro claro dejaba VIP y Pregunta como texto suelto: en cada aspecto la etiqueta tiene fondo propio o relieve.
              for (const tag of await card.getByTestId('first-up-reason').all()) expect(await tagStandsOut(tag), `${look}/${theme}`).toBe(true);
            } else {
              await expect(card).toBeHidden();
            }
            expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
            const shot = `lines-first-up-${look}-${theme}-${width}.png`;
            await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : testInfo.outputPath(shot) });
          });
        }
      }
    }
    expect((await ctx.request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);

    // Abrir uno lo abre en la bandeja.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    await expect(items).toHaveCount(3, { timeout: 60_000 });
    await items.nth(1).getByTestId('first-up-open').click();
    await expect(page).toHaveURL(new RegExp(`/app/lines/inbox/${b.id}(\\?|$)`));
    await expect(card).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
