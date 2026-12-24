import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track: avisos push (como Linear). Una persona del equipo prende los avisos
 * push en Ajustes de Track › Avisos: este navegador se suscribe y elige los
 * tipos. Cuando el demo le asigna un issue, el cron de cada minuto deja el
 * aviso para su navegador (con el link al issue) y el service worker lo
 * recibe una vez; un comentario, que no eligió, no sale. Después, en otro
 * navegador (que todavía no recibe), "También en este navegador" lo suma. A
 * 1280 y a 390 sin scroll lateral, con controles dentro de la pantalla y de
 * 40 px, en los cinco aspectos, claro y oscuro.
 *
 * El navegador de prueba no tiene servicio de push: el permiso y
 * PushManager.subscribe se reemplazan antes de cargar la página por una
 * suscripción con un endpoint de prueba (GROUPS_PUSH_FAKE=1 deja http y no
 * sale nada a la red). El resto (service worker, ruta, cron, pendientes) es el de verdad.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const CRON = { authorization: 'Bearer e2e-cron' };
const API = '/api/track/notify-prefs/push';

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

/** Permiso concedido y una suscripción push de prueba, guardada en el navegador (sobrevive a recargar). */
async function fakePush(ctx: BrowserContext, endpoint: string) {
  await ctx.addInitScript((ep: string) => {
    const KEY = 'zs-e2e-push-sub';
    const sub = { endpoint: ep, expirationTime: null, toJSON: () => ({ endpoint: ep, keys: { p256dh: 'k', auth: 'a' } }) };
    try {
      Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
      Notification.requestPermission = async () => 'granted';
      PushManager.prototype.subscribe = async function () {
        localStorage.setItem(KEY, '1');
        return sub as unknown as PushSubscription;
      };
      PushManager.prototype.getSubscription = async function () {
        return (localStorage.getItem(KEY) ? sub : null) as unknown as PushSubscription | null;
      };
    } catch {
      /* sin push en este navegador */
    }
  }, endpoint);
}

/** Invita a `email` al workspace del demo y devuelve su contexto ya adentro y su id. */
async function joinAs(request: APIRequestContext, browser: Browser, baseURL: string, email: string) {
  const invite = await request.post('/api/teams/invites', { data: { emails: [email], role: 'member' } });
  expect(invite.ok(), await invite.text()).toBe(true);
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [email]))[0]?.token);
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const accepted = await ctx.request.post('/api/teams/accept', { data: { token } });
  expect(accepted.ok(), await accepted.text()).toBe(true);
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [email]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0]?.id);
  return { ctx, id };
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

/** Dentro de la pantalla a lo ancho; en el teléfono, con 40 px de alto para el dedo (en escritorio los botones miden 36). */
async function fits(target: Locator, width: number) {
  const box = await target.boundingBox();
  expect(box, 'visible').not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(width <= 480 ? 40 : 32);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
}

async function looks(p: Page, width: number, name: string, controls: Locator[]) {
  const section = p.getByTestId('track-push');
  for (const scheme of ['light', 'dark'] as const) {
    await p.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await p.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(p);
      await noHorizontalScroll(p);
      for (const c of controls) {
        await c.scrollIntoViewIfNeeded();
        await fits(c, width);
      }
      await section.scrollIntoViewIfNeeded();
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/track-push-${width}-${name}-${look}-${scheme}.png` });
    }
  }
  await p.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await p.emulateMedia({ colorScheme: 'light' });
}

function controls(p: Page): Locator[] {
  const section = p.getByTestId('track-push');
  return [
    section.locator('button[type="submit"]'),
    p.getByTestId('track-push-enabled').locator('xpath=..'),
    ...['assigned', 'mentions', 'comments', 'status', 'reminders'].map((ty) => p.getByTestId(`track-push-type-${ty}`).locator('xpath=..')),
  ];
}

test('Track push: prender en este navegador, elegir tipos y el aviso de un issue asignado (1280 y 390)', async ({ request, browser, baseURL }) => {
  test.setTimeout(600_000);
  test.slow(process.env.E2E_DEV === '1');
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Push ${uid()}` } }));
  const email = `tpush-${uid()}@example.test`;
  const person = await joinAs(request, browser, baseURL!, email);
  const contexts: BrowserContext[] = [person.ctx];
  const endpoint = `http://push.e2e.test/${uid()}`;
  await fakePush(person.ctx, endpoint);
  const errors: string[] = [];
  try {
    // 1280: prender, dejar asignaciones y menciones, guardar.
    const p = await person.ctx.newPage();
    p.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    await p.setViewportSize({ width: 1280, height: 800 });
    await expect(async () => {
      await p.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
      await expect(p.getByTestId('track-push')).toHaveAttribute('data-state', 'off', { timeout: 15_000 });
    }).toPass({ timeout: 120_000 });
    const section = p.getByTestId('track-push');
    await expect(p.getByTestId('track-push-type-assigned')).toBeDisabled();
    await looks(p, 1280, 'off', controls(p));
    await p.getByTestId('track-push-enabled').check();
    await expect(p.getByTestId('track-push-type-assigned')).toBeEnabled();
    for (const ty of ['comments', 'status', 'reminders']) await p.getByTestId(`track-push-type-${ty}`).uncheck();
    const saved = p.waitForResponse((r) => new URL(r.url()).pathname === API && r.request().method() === 'PUT');
    await section.locator('button[type="submit"]').click();
    expect((await saved).status()).toBe(200);
    await expect(section).toHaveAttribute('data-state', 'on');
    await expect(section).toHaveAttribute('data-here', '1');
    await expect(p.getByTestId('track-push-status')).toBeVisible();
    const prefs = (await sql('SELECT push_enabled, push_types FROM track_notify_prefs WHERE user_id = ?', [person.id]))[0];
    expect(prefs?.push_enabled).toBe(1);
    expect(JSON.parse(String(prefs?.push_types))).toEqual(['assigned', 'mentions']);
    expect(await sql('SELECT 1 FROM groups_push_subscriptions WHERE endpoint = ? AND person_id = ?', [endpoint, person.id])).toHaveLength(1);
    await looks(p, 1280, 'on', controls(p));

    // 390: recargado sigue prendido, con este navegador.
    await p.setViewportSize({ width: 390, height: 844 });
    await p.reload({ waitUntil: 'networkidle' });
    await expect(section).toHaveAttribute('data-state', 'on', { timeout: 60_000 });
    await expect(section).toHaveAttribute('data-here', '1');
    await expect(p.getByTestId('track-push-type-assigned')).toBeChecked();
    await expect(p.getByTestId('track-push-type-comments')).not.toBeChecked();
    await looks(p, 390, 'on', controls(p));

    // El demo le asigna un issue y comenta (el comentario no lo eligió).
    const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Push ${uid()}`, assigneeId: person.id } }));
    await ok(request.post(`/api/track/issues/${issue.id}/comments`, { data: { body: 'Looking into it' } }));
    const assigned = (await sql("SELECT id FROM notifications WHERE user_id = ? AND type = 'assigned' AND source_id = ?", [person.id, issue.id]))[0];
    expect(assigned?.id).toBeTruthy();
    const pushed = () => sql("SELECT chat_id, url FROM groups_notifications WHERE person_id = ? AND url LIKE '/en/app/track%'", [person.id]);
    await expect
      .poll(
        async () => {
          await request.get('/api/cron/minute', { headers: CRON, timeout: 150_000 }).catch(() => null);
          return (await pushed()).length;
        },
        { timeout: 300_000, intervals: [3_000, 5_000, 5_000] },
      )
      .toBeGreaterThan(0);
    const rows = await pushed();
    expect(rows.map((r) => r.chat_id)).toEqual([assigned.id]);
    expect(rows[0].url).toBe(`/en/app/track/issues/${issue.id}`);

    // Lo que pide el service worker: el aviso, una sola vez.
    const first = await ok<{ notifications: Array<{ title: string; url: string }> }>(person.ctx.request.get('/api/groups/push/pending'));
    expect(first.notifications.map((n) => n.url)).toEqual([`/en/app/track/issues/${issue.id}`]);
    expect(first.notifications[0].title.length).toBeGreaterThan(0);
    const again = await ok<{ notifications: unknown[] }>(person.ctx.request.get('/api/groups/push/pending'));
    expect(again.notifications).toHaveLength(0);

    // Otro navegador de la misma persona: todavía no recibe; "También en este navegador" lo suma.
    const other = await browser.newContext({ baseURL: baseURL! });
    contexts.push(other);
    await other.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    const otherEndpoint = `http://push.e2e.test/${uid()}`;
    await fakePush(other, otherEndpoint);
    const q = await other.newPage();
    q.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    await q.setViewportSize({ width: 390, height: 844 });
    await q.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
    await expect(q.getByTestId('track-push')).toHaveAttribute('data-state', 'on', { timeout: 60_000 });
    await expect(q.getByTestId('track-push')).toHaveAttribute('data-here', '0');
    const add = q.getByTestId('track-push-add-browser');
    await looks(q, 390, 'other', [add, ...controls(q)]);
    const added = q.waitForResponse((r) => new URL(r.url()).pathname === API && r.request().method() === 'PUT');
    await add.click();
    expect((await added).status()).toBe(200);
    await expect(q.getByTestId('track-push')).toHaveAttribute('data-here', '1');
    await expect(add).toHaveCount(0);
    expect(await sql('SELECT 1 FROM groups_push_subscriptions WHERE endpoint = ? AND person_id = ?', [otherEndpoint, person.id])).toHaveLength(1);

    // Apagar desde la pantalla.
    await q.getByTestId('track-push-enabled').uncheck();
    const off = q.waitForResponse((r) => new URL(r.url()).pathname === API && r.request().method() === 'PUT');
    await q.getByTestId('track-push').locator('button[type="submit"]').click();
    expect((await off).status()).toBe(200);
    await expect(q.getByTestId('track-push')).toHaveAttribute('data-state', 'off');
    expect((await sql('SELECT push_enabled FROM track_notify_prefs WHERE user_id = ?', [person.id]))[0]?.push_enabled).toBe(0);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
    await sql('DELETE FROM groups_push_subscriptions WHERE person_id = ?', [person.id]);
    await sql("DELETE FROM team_members WHERE team_id IN (SELECT id FROM teams WHERE owner_id = 'demo') AND user_id = ?", [person.id]);
    await sql("UPDATE team_invites SET status = 'revoked' WHERE email = ?", [email]);
  }
});
