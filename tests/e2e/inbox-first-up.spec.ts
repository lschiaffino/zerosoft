import fs from 'node:fs';
import { expect, test, type APIRequestContext, type Locator } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Inbox, "Lo primero" (como el Home de Superhuman Mail): sin nada abierto, el panel de la derecha muestra los tres
 * hilos de Por responder que más te esperan. Ordena por espera (tope de tres días) con los VIP y las preguntas
 * adelante, Hecho saca uno y sube el siguiente, Deshacer lo devuelve y abrir uno abre la conversación. Se ve en los
 * cinco aspectos, claro y oscuro, a 1280; a 390 el panel vacío no está (solo la lista) y no hay scroll de costado. Con
 * la cuenta de Gmail de prueba; todo por testid, rol o atributos; las horas son relativas a ahora.
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('mail-first-up');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

async function exec<T>(sql: string, args: Array<string | number>): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

async function connect(request: APIRequestContext): Promise<string> {
  const res = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(res.status(), await res.text()).toBeLessThan(400);
  const [account] = await exec<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const accountId = String(account.id);
  const sync = await request.post('/api/inbox/gmail', { data: { accountId } });
  expect(sync.ok(), await sync.text()).toBe(true);
  for (const url of ['/api/inbox/state', '/api/inbox/threads?view=reply&cursor=&limit=100', '/en/app/inbox'])
    expect((await request.get(url, { timeout: 240_000 })).ok(), url).toBe(true);
  return accountId;
}

async function threadId(accountId: string, external: string): Promise<string> {
  const [row] = await exec<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [accountId, external]);
  expect(row, external).toBeTruthy();
  return String(row.id);
}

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

test('first up: the three threads waiting on you most, VIP and question ahead, done and undo, open, looks', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const accountId = await connect(request);
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

  // Cuatro hilos esperan respuesta: a hace 3 días, b hace 2, c hace 1 y d hace una hora, con una pregunta y de una
  // persona VIP. El resto de la cuenta ya está contestado.
  const a = await threadId(accountId, 'fake-t4');
  const b = await threadId(accountId, 'fake-t5');
  const c = await threadId(accountId, 'fake-t1');
  const d = await threadId(accountId, 'fake-t3');
  const now = Date.now();
  await exec('UPDATE inbox_threads SET last_from_me = 1, done_at = NULL, archived_at = NULL, snoozed_until = NULL WHERE account_id = ?', [accountId]);
  const waiting: Array<[string, number, string]> = [
    [a, 72, 'Te paso los planos'],
    [b, 48, 'Quedo atento'],
    [c, 24, 'Te mando el contrato'],
    [d, 1, 'Me confirmás el sábado?'],
  ];
  for (const [id, hours, preview] of waiting)
    await exec('UPDATE inbox_threads SET last_from_me = 0, last_message_at = ?, preview = ? WHERE id = ?', [new Date(now - hours * 3_600_000).toISOString(), preview, id]);
  // VIP por la API (además cambia la versión de la lista, así nada sale de una caché).
  const vip = await request.post('/api/inbox/threads', { data: { ids: [d], action: 'vip' } });
  expect(vip.ok(), await vip.text()).toBe(true);

  const card = page.getByTestId('first-up');
  const items = card.getByTestId('first-up-item');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('inbox-blank')).toBeVisible({ timeout: 90_000 });
  await expect(card).toHaveAttribute('data-state', 'ok', { timeout: 60_000 });
  // Tres, en orden: a (72 h), b (48 h), d (1 h + VIP + pregunta) delante de c (24 h).
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toHaveAttribute('data-chat', a);
  await expect(items.nth(1)).toHaveAttribute('data-chat', b);
  await expect(items.nth(2)).toHaveAttribute('data-chat', d);
  await expect(items.nth(2).locator('[data-testid="first-up-reason"][data-reason="vip"]')).toBeVisible();
  await expect(items.nth(2).locator('[data-testid="first-up-reason"][data-reason="question"]')).toBeVisible();
  await expect(items.nth(0).getByTestId('first-up-reason')).toHaveCount(0);
  await expect(items.nth(0).getByTestId('first-up-waiting')).toBeVisible();

  // Hecho saca a de la tarjeta y de la bandeja; sube c. Deshacer lo devuelve.
  await items.nth(0).getByTestId('first-up-done').click();
  await expect(items.nth(0)).toHaveAttribute('data-chat', b);
  await expect(items.nth(2)).toHaveAttribute('data-chat', c);
  await expect(page.locator(`[data-testid="inbox-row"][data-thread="${a}"]`)).toHaveCount(0);
  await expect.poll(async () => (await exec<{ done_at: string | null }>('SELECT done_at FROM inbox_threads WHERE id = ?', [a]))[0]?.done_at ?? null).not.toBeNull();
  await card.getByTestId('first-up-undo').click();
  await expect(items.nth(0)).toHaveAttribute('data-chat', a);
  await expect(card.getByTestId('first-up-undo')).toHaveCount(0);
  await expect.poll(async () => (await exec<{ done_at: string | null }>('SELECT done_at FROM inbox_threads WHERE id = ?', [a]))[0]?.done_at ?? null).toBeNull();

  // Los dos son botones de verdad: toman foco desde el teclado.
  await items.nth(0).getByTestId('first-up-open').focus();
  await expect(items.nth(0).getByTestId('first-up-open')).toBeFocused();

  // En los cinco aspectos, claro y oscuro, a 1280 (la tarjeta) y a 390 (sin panel vacío y sin scroll de costado).
  for (const look of LOOKS) {
    await switchLook(page, look, request);
    for (const width of [1280, 390]) {
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.getByTestId('inbox-row').first()).toBeVisible({ timeout: 60_000 });
          if (width > 500) {
            await expect(items).toHaveCount(3, { timeout: 60_000 });
            // Nada se sale de la tarjeta: el nombre y la vista previa se cortan con puntos suspensivos.
            const box = await card.boundingBox();
            expect(box && box.width).toBeLessThanOrEqual(381);
            // Retro claro dejaba VIP y Pregunta como texto suelto: en cada aspecto la etiqueta tiene fondo propio o relieve.
            for (const tag of await card.getByTestId('first-up-reason').all()) expect(await tagStandsOut(tag), `${look}/${theme}`).toBe(true);
          } else {
            await expect(card).toBeHidden();
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          const shot = `inbox-first-up-${look}-${theme}-${width}.png`;
          await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : testInfo.outputPath(shot) });
        });
      }
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);

  // Abrir uno abre la conversación (la tarjeta se va con el panel vacío).
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(items).toHaveCount(3, { timeout: 60_000 });
  await items.nth(1).getByTestId('first-up-open').click();
  await expect(page).toHaveURL(new RegExp(`[?&]t=${b}`));
  await expect(page.getByTestId('inbox-blank')).toHaveCount(0);
  expect(errors).toEqual([]);
});
