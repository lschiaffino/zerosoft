import fs from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * La fecha fija de arriba ("Hoy", "Ayer", una fecha) no se monta sobre la hora de un mensaje al desplazar en el
 * teléfono: en Lines y en Inbox (comparten la conversación de WhatsApp), a 390 y a 1280, en los cinco aspectos, claro
 * y oscuro. Se mide por cajas: la fecha que se ve (opacidad > 0) no se cruza con ninguna hora (`.gr-msg-foot time`)
 * que no tape del todo. Fechas fijas del fixture (enero de 2026, mediodía UTC): nada depende de la hora del día.
 * Con DAY_CHIP_SHOTS=<carpeta> guarda capturas. Nombres y números inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

const BODIES = ['Test message with some text to fill the line and wrap on a phone', 'Ok', 'See you at the office', 'Sounds good to me, thanks', 'Perfect', 'Can we move it to Friday?'];

/** Tres días de mensajes (13, 14 y 15 de enero de 2026, desde el mediodía UTC), cortos y largos, propios y ajenos. */
function events(name: string, jid: string, tag: string) {
  const out: Array<Record<string, unknown>> = [];
  for (const [d, n] of [[13, 14], [14, 6], [15, 14]] as const) {
    const base = Date.UTC(2026, 0, d, 12);
    for (let i = 0; i < n; i++) {
      const mine = i % 3 === 0;
      out.push({
        type: 'message',
        chatId: jid,
        isGroup: false,
        fromMe: mine,
        senderPhone: mine ? '' : jid.replace(/@.*/, ''),
        senderName: mine ? '' : name,
        providerMessageId: `dco-${tag}-${d}-${i}`,
        // Burbujas largas, cortas y medianas: en el teléfono la hora de una mediana cae en el medio, bajo la fecha.
        body: BODIES[i % BODIES.length],
        timestamp: new Date(base + i * 60_000).toISOString(),
      });
    }
  }
  return out;
}

async function linesChat(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Day ${uid()}` } });
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const jid = `${phone()}@s.whatsapp.net`;
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: events(`Dora ${uid()}`, jid, uid()) } })).ok()).toBe(true);
  const db = e2eDb();
  try {
    const [row] = (await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [id, jid] })).rows as unknown as Array<{ id: string }>;
    return String(row.id);
  } finally {
    db.close();
  }
}

async function inboxThread(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [acc] = (await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")).rows as unknown as Array<Record<string, unknown>>;
    const jid = `${phone()}@s.whatsapp.net`;
    expect((await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: events(`Dora ${uid()}`, jid, uid()) } })).ok()).toBe(true);
    const [thread] = (await db.execute({ sql: 'SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', args: [String(acc.id), jid] })).rows as unknown as Array<{ id: string }>;
    return String(thread.id);
  } finally {
    db.close();
  }
}

/** Las transiciones de opacidad de las fechas terminaron (se mide lo que se ve, no un paso intermedio). */
async function settled(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || !(a.effect instanceof KeyframeEffect && (a.effect.target as Element | null)?.closest?.('.wa-day'))),
  );
}

type Overlap = { day: string; time: string; stuck: boolean; scrolling: boolean };

/**
 * Lleva la conversación a `top` (px desde arriba) como con la rueda, avisa el scroll como lo hace el navegador y devuelve los cruces
 * entre una fecha que se ve y una hora. `rest`: espera a que termine el desplazamiento (la fecha pegada se esconde).
 */
async function overlapsAt(page: Page, top: number, rest: boolean): Promise<Overlap[]> {
  await page.evaluate((y) => {
    const el = document.querySelector<HTMLElement>('.wa-messages')!;
    // La rueda antes del scroll: la fecha pegada se ve solo cuando desplaza la persona (components/groups/wa/stuck-days.ts).
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    el.scrollTop = y;
    el.dispatchEvent(new Event('scroll'));
  }, top);
  const box = page.locator('.wa-messages').first();
  if (rest) {
    await expect(box).not.toHaveClass(/is-scrolling/, { timeout: 5_000 });
    await settled(page);
  } else {
    // Mientras se desplaza (antes de que pase 1,2 s quieta): la fecha que tapa una hora termina de esconderse.
    await settled(page);
    await expect(box).toHaveClass(/is-scrolling/);
  }
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.wa-messages')!;
    const view = el.getBoundingClientRect();
    const seen = (n: Element) => {
      for (let x: Element | null = n; x && x !== el; x = x.parentElement) if (Number(getComputedStyle(x).opacity) < 0.05 || getComputedStyle(x).visibility === 'hidden') return false;
      return true;
    };
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const out: Array<{ day: string; time: string; stuck: boolean; scrolling: boolean }> = [];
    const times = [...el.querySelectorAll<HTMLElement>('.gr-msg-foot time')].map((t) => ({ t, r: t.getBoundingClientRect() })).filter(({ r }) => r.bottom > view.top && r.top < view.bottom);
    for (const day of el.querySelectorAll<HTMLElement>('.wa-day')) {
      const chip = day.firstElementChild as HTMLElement | null;
      if (!chip || !seen(chip)) continue;
      const c = chip.getBoundingClientRect();
      if (c.bottom <= view.top || c.top >= view.bottom) continue;
      for (const { t, r } of times) {
        if (!hit(c, r)) continue;
        out.push({ day: chip.textContent ?? '', time: t.textContent ?? '', stuck: day.classList.contains('is-stuck'), scrolling: el.classList.contains('is-scrolling') });
      }
    }
    return out;
  });
}

/** Recorre la conversación de abajo hacia arriba en pasos chicos (también los que dejan la fecha a medio pegar). */
async function sweep(page: Page, label: string) {
  const box = page.locator('.wa-messages').first();
  // Con next dev el primer pedido del chat puede pasar lo que espera la pantalla, que ofrece "Try again": se toca
  // (con el build de CI abre a la primera).
  const again = page.getByRole('button', { name: 'Try again' });
  for (let i = 0; i < 4 && !(await box.locator('.wa-day').first().isVisible()); i++) {
    await expect(box.locator('.wa-day').or(again).first()).toBeVisible({ timeout: 40_000 });
    if (await again.isVisible()) await again.click();
  }
  await expect(box.locator('.wa-day')).toHaveCount(3, { timeout: 30_000 });
  await expect(box.locator('.gr-msg-foot time').first()).toBeVisible();
  const height = await box.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(height, 'la conversación tiene que desplazarse').toBeGreaterThan(200);
  // Las posiciones exactas en que cada fecha llega arriba, y unos px antes y después (el borde que fallaba).
  const edges = await box.evaluate((el) => {
    const top = el.getBoundingClientRect().top;
    return [...el.querySelectorAll<HTMLElement>('.wa-dayblock')].map((b) => b.getBoundingClientRect().top - top + el.scrollTop);
  });
  const stops = new Set<number>([height, Math.round(height / 2), 0]);
  for (const e of edges) for (const d of [-14, -6, -2, 0, 2, 6, 14]) if (e + d >= 0 && e + d <= height) stops.add(Math.round(e + d));
  const found: Array<Overlap & { y: number }> = [];
  for (const y of [...stops].sort((a, b) => b - a)) {
    for (const o of await overlapsAt(page, y, true)) found.push({ ...o, y });
  }
  // Mientras se desplaza, de a 9 px, por el último día entero y el borde con el anterior (pasan horas de todos los
  // anchos por debajo de la fecha pegada).
  const from = Math.max(0, Math.round(edges[edges.length - 1]) - 60);
  for (let y = from; y <= Math.min(height, from + 480); y += 9) {
    for (const o of await overlapsAt(page, y, false)) found.push({ ...o, y });
  }
  expect(found, `${label}: fecha encima de una hora\n${JSON.stringify(found.slice(0, 5))}`).toEqual([]);
}

/** Mientras se desplaza: la fecha pegada tapa lo que pasa por debajo con un fondo sin transparencia (nunca texto sobre texto). */
async function opaqueWhileScrolling(page: Page) {
  const box = page.locator('.wa-messages').first();
  const height = await box.evaluate((el) => el.scrollHeight - el.clientHeight);
  for (const y of [height - 160, Math.round(height / 2), 40]) {
    await overlapsAt(page, y, false);
    const bg = await page.evaluate(() => {
      const chip = document.querySelector<HTMLElement>('.wa-messages .wa-day.is-stuck > span');
      return chip ? getComputedStyle(chip).backgroundColor : null;
    });
    if (bg === null) continue;
    const alpha = /rgba?\(([^)]+)\)/.exec(bg)?.[1].split(',').map((x) => x.trim())[3];
    expect(bg === 'transparent' || (alpha !== undefined && Number(alpha) < 1), `fondo de la fecha pegada: ${bg}`).toBe(false);
  }
}

async function shot(page: Page, name: string) {
  const body = await page.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.DAY_CHIP_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.png`), body);
}

/** Las vistas: a 390 los cinco aspectos en claro (estilo WhatsApp) y oscuro (estilo zerosoft); a 1280, el de siempre. */
const VIEWS = [
  ...LOOKS.flatMap((look) => [
    { look, theme: 'light', width: 390, style: 'whatsapp' },
    { look, theme: 'dark', width: 390, style: 'zerosoft' },
  ]),
  { look: 'current', theme: 'light', width: 1280, style: 'zerosoft' },
  { look: 'current', theme: 'dark', width: 1280, style: 'whatsapp' },
] as const;

for (const app of ['lines', 'inbox'] as const) {
  test(`${app}: la fecha fija no se monta sobre la hora al desplazar, 390 y 1280, cinco aspectos, claro y oscuro`, async ({ page, request, baseURL }) => {
    test.setTimeout(900_000);
    test.slow(process.env.E2E_DEV === '1');
    const id = app === 'lines' ? await linesChat(request) : await inboxThread(request);
    const url = app === 'lines' ? `/en/app/lines/inbox/${id}` : `/en/app/inbox?t=${id}`;
    const style0 = ((await (await request.get('/api/chat-style')).json().catch(() => ({}))) as { style?: string }).style ?? 'whatsapp';
    const errors = watchErrors(page);
    try {
      for (const v of VIEWS) {
        expect((await request.put('/api/profile/look', { data: { look: v.look } })).ok()).toBe(true);
        expect((await request.put('/api/chat-style', { data: { style: v.style } })).ok()).toBe(true);
        await page.setViewportSize({ width: v.width, height: v.width < 500 ? 760 : 800 });
        await page.context().addCookies([{ name: 'zs_theme', value: v.theme, url: baseURL! }]);
        await page.goto(url, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', v.look);
        await expect(page.locator('.gr-inbox').first()).toHaveAttribute('data-chat-style', v.style);
        const label = `${app}-${v.look}-${v.theme}-${v.width}-${v.style}`;
        await sweep(page, label);
        await opaqueWhileScrolling(page);
        // Quieta con la fecha del último día recién llegada arriba (el caso que se veía en el teléfono), para la captura.
        const edge = await page.locator('.wa-messages').first().evaluate((el) => {
          const top = el.getBoundingClientRect().top;
          const b = el.querySelectorAll<HTMLElement>('.wa-dayblock')[2];
          return Math.round(b.getBoundingClientRect().top - top + el.scrollTop + 4);
        });
        expect(await overlapsAt(page, edge, true)).toEqual([]);
        await shot(page, label);
      }
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
      await request.put('/api/chat-style', { data: { style: style0 } }).catch(() => null);
      await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);
    }
  });
}
