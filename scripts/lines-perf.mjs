/**
 * Lines: cuánto tarda cada cosa que se hace en la bandeja, con un navegador de verdad (Playwright) contra un
 * `next start` local con la carga de scripts/seed-lines-load.ts.
 *
 *   DEMO_MODE_ALLOW_PRODUCTION=true DB_QUERY_LOG=$PWD/data/db-query.log npx next start -p 3417
 *   node scripts/lines-perf.mjs --base http://localhost:3417 --runs 5 [--log data/db-query.log]
 *
 * Cada medición es el tiempo desde el clic (o el Enter) hasta que lo que se espera se ve en pantalla. Con --log
 * (el archivo de DB_QUERY_LOG del servidor) también cuenta las consultas a la base y su tiempo por interacción.
 * Escribe la mediana y el p95 de cada una (y un JSON con --json <archivo>).
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};
const BASE = opt('base', 'http://localhost:3417');
const RUNS = Number(opt('runs', '5'));
const LOG = opt('log', '');
const JSON_OUT = opt('json', '');

const results = {};
function record(name, ms, queries) {
  (results[name] ??= []).push({ ms, ...queries });
}
const logSize = () => (LOG && fs.existsSync(LOG) ? fs.statSync(LOG).size : 0);
function queriesSince(offset) {
  if (!LOG || !fs.existsSync(LOG)) return {};
  const fd = fs.openSync(LOG, 'r');
  const size = fs.statSync(LOG).size;
  const buf = Buffer.alloc(size - offset);
  fs.readSync(fd, buf, 0, buf.length, offset);
  fs.closeSync(fd);
  const lines = buf.toString('utf8').split('\n').filter(Boolean);
  const dbMs = lines.reduce((s, l) => s + Number(l.split('\t')[1] || 0), 0);
  return { queries: lines.length, dbMs: Math.round(dbMs) };
}

/** Corre `act` y espera `done` (en la página); devuelve ms medidos en el navegador. */
async function timed(page, name, act, done, arg) {
  const before = logSize();
  const t0 = await page.evaluate(() => performance.now());
  await act();
  await page.waitForFunction(done, arg, { timeout: 30_000, polling: 'raf' });
  const t1 = await page.evaluate(() => performance.now());
  // Lo que el servidor sigue haciendo por esa interacción (p. ej. la relectura de la lista) entra en la cuenta.
  await page.waitForTimeout(400);
  const q = queriesSince(before);
  record(name, Math.round(t1 - t0), q);
  return t1 - t0;
}

const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-AR' });
const page = await ctx.newPage();
page.setDefaultTimeout(180_000);
page.setDefaultNavigationTimeout(180_000);

// Calentar el servidor (la primera compilación de cada ruta no cuenta).
await page.goto(`${BASE}/es/app/lines/inbox`);
await page.waitForSelector('[data-testid=chat-row]');
const rowIds = await page.$$eval('[data-testid=chat-row]', (els) => els.map((e) => e.getAttribute('data-chat-id')));
await page.goto(`${BASE}/es/app/lines/inbox/${rowIds[0]}`);
await page.waitForSelector('[data-testid=wa-message]');

const threadReady = (id) =>
  location.pathname.endsWith(`/inbox/${id}`) &&
  !document.querySelector('.gr-thread-loading') &&
  document.querySelector('[data-testid=composer-input]') != null &&
  document.querySelector('[data-testid=wa-message]') != null &&
  document.querySelector('.gr-row.is-active')?.closest('[data-chat-id]')?.getAttribute('data-chat-id') === id;

// Las rutas de la API que usa la bandeja, una por una (sin el navegador en el medio): tiempo y consultas.
const API = opt('api', '1') !== '0';
if (API) {
  const chatId = rowIds[7];
  const longId = rowIds[0];
  const tz = '&tz=-180';
  const endpoints = [
    ['GET list (first page)', `/api/groups/chats?cursor=&limit=60${tz}`],
    ['GET list (poll, meta=0)', `/api/groups/chats?cursor=&limit=60&meta=0${tz}`],
    ['GET list unread', `/api/groups/chats?cursor=&limit=60&f=${encodeURIComponent(JSON.stringify({ unread: true }))}${tz}`],
    ['GET list search', `/api/groups/chats?cursor=&limit=60&q=Ruiz${tz}`],
    ['GET messages (60)', `/api/groups/chats/${chatId}/messages?limit=60`],
    ['GET messages long chat (60)', `/api/groups/chats/${longId}/messages?limit=60`],
    ['GET folders', '/api/groups/folders'],
    ['GET brief', '/api/groups/brief'],
    ['RSC open chat', `/es/app/lines/inbox/${chatId}`, { rsc: '1', 'next-router-state-tree': encodeURIComponent(JSON.stringify(['', { children: ['__PAGE__', {}] }, null, null, true])) }],
  ];
  for (const [name, url, headers] of endpoints) {
    for (let i = 0; i < RUNS + 1; i++) {
      const before = logSize();
      const t0 = Date.now();
      const r = await ctx.request.get(`${BASE}${url}`, { headers: headers ?? {} });
      await r.body();
      const ms = Date.now() - t0;
      await new Promise((d) => setTimeout(d, 150));
      if (i === 0) continue; // la primera calienta
      if (!r.ok()) console.warn(name, r.status());
      record(`api: ${name}`, ms, queriesSince(before));
    }
  }
}

for (let run = 0; run < RUNS; run++) {
  // 1. Primera carga de la bandeja (navegación completa): hasta ver filas.
  {
    const before = logSize();
    const t0 = Date.now();
    await page.goto(`${BASE}/es/app/lines/inbox`, { waitUntil: 'commit' });
    await page.waitForSelector('[data-testid=chat-row]', { timeout: 30_000 });
    const ms = Date.now() - t0;
    await page.waitForTimeout(600);
    const nav = await page.evaluate(() => {
      const n = performance.getEntriesByType('navigation')[0];
      return { ttfb: Math.round(n.responseStart - n.requestStart), dcl: Math.round(n.domContentLoadedEventEnd) };
    });
    record('first load: rows visible', ms, { ...queriesSince(before), ...nav });
  }

  // 2. Abrir un chat (cada vez uno distinto): primer feedback y mensajes pintados.
  const ids = await page.$$eval('[data-testid=chat-row]', (els) => els.map((e) => e.getAttribute('data-chat-id')));
  const pickId = ids[5 + run * 3];
  {
    const before = logSize();
    const t0 = await page.evaluate(() => performance.now());
    await page.click(`[data-chat-id="${pickId}"] a.gr-row`);
    await page.waitForFunction(
      (id) => document.querySelector(`[data-chat-id="${id}"] .gr-row.is-active`) || document.querySelector('.gr-thread-loading') || location.pathname.endsWith(id),
      pickId,
      { polling: 'raf' },
    );
    const t1 = await page.evaluate(() => performance.now());
    await page.waitForFunction(threadReady, pickId, { timeout: 30_000, polling: 'raf' });
    const t2 = await page.evaluate(() => performance.now());
    await page.waitForTimeout(400);
    record('open chat: first feedback', Math.round(t1 - t0));
    record('open chat: messages painted (cold)', Math.round(t2 - t0), queriesSince(before));
  }
  // 3. Volver a un chat ya abierto (caché caliente).
  {
    const other = ids[6 + run * 3];
    await page.click(`[data-chat-id="${other}"] a.gr-row`);
    await page.waitForFunction(threadReady, other, { timeout: 30_000, polling: 'raf' });
    await page.waitForTimeout(300);
    await timed(page, 'open chat: messages painted (warm, revisit)', () => page.click(`[data-chat-id="${pickId}"] a.gr-row`), threadReady, pickId);
  }
  // 4. Pestaña "No leídos" y vuelta a "Todos".
  await timed(
    page,
    'filter: No leídos',
    () => page.click('[data-testid=lines-tab-unread]'),
    () => document.querySelector('[data-testid=lines-tab-unread]')?.getAttribute('aria-selected') === 'true' && [...document.querySelectorAll('[data-testid=chat-row] .gr-row')].length > 0 && [...document.querySelectorAll('[data-testid=chat-row] .gr-row')].slice(0, 5).every((r) => r.classList.contains('is-unread')),
  );
  await timed(
    page,
    'filter: Grupos',
    () => page.click('[data-testid=lines-tab-groups]'),
    () => document.querySelector('[data-testid=lines-tab-groups]')?.getAttribute('aria-selected') === 'true' && [...document.querySelectorAll('[data-testid=chat-row]')].slice(0, 5).every((r) => r.querySelector('.gr-row-name')?.textContent?.startsWith('Grupo')),
  );
  await timed(
    page,
    'filter: back to Todos',
    () => page.click('[data-testid=lines-tab-all]'),
    () => document.querySelector('[data-testid=lines-tab-all]')?.getAttribute('aria-selected') === 'true' && ![...document.querySelectorAll('[data-testid=chat-row]')].slice(0, 8).every((r) => r.querySelector('.gr-row-name')?.textContent?.startsWith('Grupo')),
  );

  // 5. Carpeta del sidebar (personal) y vuelta.
  {
    const folder = page.locator('[data-testid=lines-folder] a').first();
    if (await folder.count()) {
      const href = await folder.getAttribute('href');
      const fid = new URL(href, BASE).searchParams.get('folder');
      await timed(
        page,
        'folder: open',
        () => folder.click(),
        (f) => new URL(location.href).searchParams.get('folder') === f && document.querySelectorAll('[data-testid=chat-row]').length > 0 && document.querySelectorAll('[data-testid=chat-row]').length < 120,
        fid,
      );
    }
  }

  // 6. Búsqueda: escribir un nombre y ver el resultado.
  {
    const name = `Grupo`;
    const term = `${name} ${['Ruiz', 'Sosa', 'Silva', 'Torres', 'López'][run % 5]}`;
    await page.goto(`${BASE}/es/app/lines/inbox`);
    await page.waitForSelector('[data-testid=chat-row]');
    await page.waitForTimeout(500);
    await timed(
      page,
      'search: results visible',
      () => page.fill('input.gr-search', term),
      (q) => {
        const rows = [...document.querySelectorAll('[data-testid=chat-row] .gr-row-name')];
        return rows.length > 0 && rows.every((r) => r.textContent?.toLowerCase().includes(q.toLowerCase()));
      },
      term,
    );
  }

  // 7. Mandar un mensaje: hasta verlo en el hilo (y hasta que lo confirma el servidor).
  {
    await page.goto(`${BASE}/es/app/lines/inbox/${ids[1]}`);
    await page.waitForFunction(threadReady, ids[1], { timeout: 30_000 });
    await page.waitForTimeout(500);
    const text = `perf ${Date.now()} ${run}`;
    await page.fill('[data-testid=composer-input]', text);
    const before = logSize();
    const t0 = await page.evaluate(() => performance.now());
    await page.press('[data-testid=composer-input]', 'Enter');
    await page.waitForFunction((t) => [...document.querySelectorAll('[data-testid=wa-message]')].some((m) => m.textContent?.includes(t)), text, { polling: 'raf' });
    const t1 = await page.evaluate(() => performance.now());
    // Confirmado: la lista muestra el texto como vista previa de la fila.
    await page.waitForFunction((t) => document.querySelector('.gr-row.is-active .gr-row-preview')?.textContent?.includes(t), text, { polling: 'raf', timeout: 30_000 });
    const t2 = await page.evaluate(() => performance.now());
    await page.waitForTimeout(400);
    record('send: message visible', Math.round(t1 - t0));
    record('send: list preview updated', Math.round(t2 - t0), queriesSince(before));
  }

  // 8. Marcar como atendido (chat esperando respuesta).
  {
    const waiting = await page.$$eval('[data-testid=chat-row]', (els) => els.filter((e) => e.querySelector('.gr-row-time.is-waiting')).map((e) => e.getAttribute('data-chat-id')));
    const wid = waiting[0];
    if (wid) {
      await page.click(`[data-chat-id="${wid}"] a.gr-row`);
      await page.waitForFunction(threadReady, wid, { timeout: 30_000 });
      const btn = page.locator('.gr-banner.wa-strip button');
      if (await btn.count()) {
        await timed(page, 'mark attended: banner gone', () => btn.click(), () => !document.querySelector('.gr-banner.wa-strip'));
      }
    }
  }
}

// Chats largos (los primeros de la carga): abrir y scrollear.
{
  for (let run = 0; run < Math.min(RUNS, 3); run++) {
    await page.goto(`${BASE}/es/app/lines/inbox?q=`);
    await page.waitForSelector('[data-testid=chat-row]');
    // Los chats largos se llaman "... 0", "... 1", "... 2": se buscan por nombre.
    await page.fill('input.gr-search', ` ${run}`);
    await page.waitForTimeout(800);
    const id = await page.$$eval('[data-testid=chat-row]', (els, n) => els.find((e) => e.querySelector('.gr-row-name')?.textContent?.trim().endsWith(` ${n}`))?.getAttribute('data-chat-id') ?? null, run);
    if (!id) continue;
    await timed(page, 'open long chat (3000 msgs)', () => page.click(`[data-chat-id="${id}"] a.gr-row`), threadReady, id);
    const count = () => page.$$eval('[data-testid=wa-message]', (e) => e.length);
    const n0 = await count();
    await timed(
      page,
      'history: older page loaded after scroll to top',
      () =>
        page.evaluate(() => {
          const el = document.querySelector('.gr-messages');
          if (el) el.scrollTop = 0;
        }),
      (n) => document.querySelectorAll('[data-testid=wa-message]').length > n,
      n0,
    );
  }
}

await browser.close();

const table = Object.entries(results).map(([name, xs]) => {
  const ms = xs.map((x) => x.ms);
  const q = xs.map((x) => x.queries).filter((v) => v != null);
  const dbMs = xs.map((x) => x.dbMs).filter((v) => v != null);
  return {
    interaction: name,
    n: xs.length,
    p50: pct(ms, 50),
    p95: pct(ms, 95),
    queries: q.length ? pct(q, 50) : '',
    dbMs: dbMs.length ? pct(dbMs, 50) : '',
    ...(xs[0].ttfb != null ? { ttfb: pct(xs.map((x) => x.ttfb), 50) } : {}),
  };
});
console.table(table);
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ at: new Date().toISOString(), table, raw: results }, null, 2));
