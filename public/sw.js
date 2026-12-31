/* zerosoft service worker: el único de la suite (scope /, lo registra
 * lib/sw-client.ts desde el CRM y desde Groups).
 *
 * CRM y Notes offline:
 * - /_next/static/**: cache-first (los archivos tienen hash).
 * - Navegaciones a /<locale>/app/crm/** y GET /api/crm/**: network-first con
 *   fallback a la caché, así lo ya visitado abre sin red.
 * - POST/PATCH/PUT/DELETE a /api/crm/** que fallan por red: se guardan en
 *   IndexedDB y se responde 202 con `x-zs-queued: 1`. Se reenvían en orden
 *   cuando la página avisa que volvió la red (o con Background Sync).
 *
 * Las reglas de qué se encola son las de lib/offline-queue.ts (shouldQueue,
 * replayQueue); tests/unit/offline-queue.test.ts carga este archivo y
 * compara. Sin dependencias ni build.
 * - El inicio de la app instalada (/app, start_url de app/manifest.ts) también
 *   es network-first con la última versión guardada.
 *
 * Lines e Inbox sin conexión: lectura de lo ya abierto.
 * - Navegaciones a /<locale>/app/lines/** y /<locale>/app/inbox/**, y los GET
 *   de sus listas y conversaciones (/api/groups/chats, /api/inbox/threads...):
 *   network-first con la última versión guardada. Con red siempre se ve al día.
 * - Los mensajes escritos sin red no pasan por esta cola: los guarda la página
 *   (localStorage, lib/optimistic-send.ts) y los manda al volver la red, en
 *   orden y con su clientId.
 *
 * Cal sin conexión: solo lectura. Navegaciones a /<locale>/app/calendar/**:
 *   network-first con la última versión guardada; nada de Cal se encola.
 *
 * Docs sin conexión (D5):
 * - Navegaciones a /<locale>/app/docs/**: network-first con la última versión
 *   guardada, así una página ya abierta (o marcada "Disponible sin conexión",
 *   que la página manda a guardar con zs-warm junto con sus subpáginas) se lee
 *   sin red. Lo que se escribe sin red lo guarda el editor en el dispositivo
 *   (lib/docs-offline.ts) y lo manda al volver: acá no se encola nada de Docs.
 *
 * Track sin conexión (y cualquier app que lo pida):
 * - Navegaciones a /<locale>/app/track/**: network-first con la última versión
 *   guardada (lo que la persona ya abrió: listas, issues, proyectos).
 * - Escrituras con el header `x-zs-offline: 1` (lib/offline-fetch.ts) a una
 *   API de OPT_IN_PREFIXES: si falla la red se encolan igual que las del CRM,
 *   con su clave de idempotencia, la versión sobre la que se editó (x-zs-base)
 *   y un nombre para la lista de pendientes (x-zs-label).
 * - Track entero (Ajustes › Sin conexión, lib/track-offline-client.ts): la
 *   página manda lotes de vistas con zs-warm y un `id`; al terminar cada lote
 *   se avisa {type:'zs-warm-done', id, saved, total, reason}.
 *
 * Cola (replayQueue, igual que lib/offline-queue.ts):
 * - En orden; solo lo de la persona de la sesión (owner) y su workspace.
 * - 5xx, 429 o `x-zs-retry`: se corta y se reintenta después, sin perder nada.
 * - Otro 4xx: el cambio pasa a `failed` (la barra de estado ofrece reintentar
 *   o descartar). Un DELETE que da 404 ya está hecho.
 * - Respuesta con `x-zs-conflict: 1`: se guardó (gana lo último) pero alguien
 *   había guardado otra versión; queda en `conflicts` para avisar.
 *
 * Por persona (re-QA D5): las vistas guardadas son de quien estaba en la
 * sesión. La app avisa quién es ({type:'zs-user', id: '<persona>:<workspace>'},
 * components/app/OfflineIdentity.tsx); cada persona tiene su caché
 * (zs-app-<v>-pages-<id>), sin persona no se guarda ni se sirve nada, y si
 * cambia (o cierra sesión: id null) se borran todas las vistas guardadas.
 *
 * Push de Groups y Chat (lib/groups-push.ts):
 * - push: el servidor manda un push vacío (firma VAPID). Acá se piden los
 *   avisos pendientes con la sesión (/api/groups/push/pending) y se muestran.
 *   El texto nunca pasa por el servicio de push.
 * - notificationclick: abre (o enfoca) el chat del aviso.
 * - La bandeja de Lines es network-first: con red siempre se ve al día.
 *
 * Ajustes de la persona (Ajustes › Sin conexión, lib/offline-prefs.ts):
 * - La página manda {type:'zs-offline-prefs', prefs}: prendido o apagado, qué
 *   apps se guardan, cuánto (vistas y megas) y por cuántos días. Se guardan en
 *   META y valen para todo lo de abajo. Apagado: no se guarda ni se sirve nada
 *   (se borran las vistas y los archivos guardados) y los cambios sin red ya no
 *   se encolan; lo que ya estaba en la cola se sigue enviando.
 * - Cada vista o archivo guardado se anota en un índice (META) con su app, su
 *   tamaño y cuándo se guardó: con eso se recorta (offlineEvictions) y se
 *   muestra el uso por app (zs-offline-usage).
 * - zs-offline-clear borra vistas y archivos guardados; nunca la cola.
 */
const VERSION = 'zs-app-v7';
const PAGES = `${VERSION}-pages`;
const META = `${VERSION}-meta`;
const USER_KEY = '/__zs-user';
const STATIC = `${VERSION}-static`;
const DB_NAME = 'zs-offline';
const STORE = 'queue';
const FAILED = 'failed';
const CONFLICTS = 'conflicts';
const DB_VERSION = 2;
const SYNC_TAG = 'zs-crm-queue';
const QUEUED_HEADER = 'x-zs-queued';
const WORKSPACE_HEADER = 'x-zs-workspace';
const OPT_IN_HEADER = 'x-zs-offline';
const IDEMPOTENCY_HEADER = 'x-zs-idempotency-key';
const BASE_HEADER = 'x-zs-base';
const LABEL_HEADER = 'x-zs-label';
const CONFLICT_HEADER = 'x-zs-conflict';
const RETRY_HEADER = 'x-zs-retry';
const REPLAY_HEADER = 'x-zs-replay';
const PREFS_KEY = '/__zs-offline-prefs';
// "Mostrar vistas previas" de los avisos de WhatsApp (components/groups/wa/push-previews.ts). Caché propia, sin la
// versión en el nombre: una versión nueva del worker no la borra (si no, el texto volvería a verse sin que nadie lo
// prenda).
const PUSH_PREFS = 'zs-push-prefs';
const PUSH_PREFS_KEY = '/__zs-push-prefs';
const INDEX_KEY = '/__zs-offline-index';

// ---------- Ajustes (las mismas reglas que lib/offline-prefs.ts) ----------

const OFFLINE_APPS = ['crm', 'docs', 'track', 'notes', 'board', 'cal', 'lines', 'inbox'];
const OFFLINE_SIZES = ['light', 'normal', 'max'];
const OFFLINE_DAYS = [7, 30, 90];
const OFFLINE_LIMITS = { light: { pages: 60, mb: 50 }, normal: { pages: 300, mb: 200 }, max: { pages: 1000, mb: 1024 } };
const DEFAULT_PREFS = { enabled: true, apps: { crm: true, docs: true, track: true, notes: true, board: true, cal: true, lines: true, inbox: true }, size: 'normal', days: 30 };

function parseOfflinePrefs(raw) {
  const d = DEFAULT_PREFS;
  const apps = { ...d.apps };
  if (!raw || typeof raw !== 'object') return { ...d, apps };
  if (raw.apps && typeof raw.apps === 'object') for (const a of OFFLINE_APPS) if (typeof raw.apps[a] === 'boolean') apps[a] = raw.apps[a];
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : d.enabled,
    apps,
    size: OFFLINE_SIZES.includes(raw.size) ? raw.size : d.size,
    days: OFFLINE_DAYS.includes(raw.days) ? raw.days : d.days,
  };
}

function offlineAppOf(pathname) {
  const p = pathname.replace(/^\/(en|es|pt)(?=\/)/, '');
  if (/^\/app\/notes\/?$/.test(p)) return 'notes';
  if (/^\/app\/?$/.test(p) || /^\/app\/crm(\/|$)/.test(p) || /^\/api\/crm\//.test(p)) return 'crm';
  if (/^\/app\/docs(\/|$)/.test(p)) return 'docs';
  if (/^\/app\/track(\/|$)/.test(p)) return 'track';
  if (/^\/app\/board(\/|$)/.test(p)) return 'board';
  if (/^\/app\/calendar(\/|$)/.test(p)) return 'cal';
  if (/^\/app\/(lines|groups)(\/|$)/.test(p) || /^\/api\/groups\//.test(p)) return 'lines';
  if (/^\/app\/inbox(\/|$)/.test(p) || /^\/api\/inbox\//.test(p)) return 'inbox';
  return null;
}

function offlineAllows(prefs, pathname) {
  if (!prefs.enabled) return false;
  const app = offlineAppOf(pathname);
  return app !== null && prefs.apps[app];
}

function offlineEvictions(entries, prefs, now) {
  const limit = OFFLINE_LIMITS[prefs.size];
  const maxAge = prefs.days * 86400000;
  const out = new Set();
  const live = [...entries].sort((a, b) => a.at - b.at).filter((e) => {
    if (now - e.at > maxAge) {
      out.add(e.url);
      return false;
    }
    return true;
  });
  let pages = live.filter((e) => e.app !== 'static').length;
  let bytes = live.reduce((n, e) => n + e.bytes, 0);
  const cap = limit.mb * 1024 * 1024;
  for (const e of live) {
    if (pages <= limit.pages && bytes <= cap) break;
    if (e.app === 'static' && bytes <= cap) continue;
    out.add(e.url);
    bytes -= e.bytes;
    if (e.app !== 'static') pages -= 1;
  }
  return [...out];
}

const NEVER_QUEUE = [
  '/api/crm/emails',
  '/api/crm/import',
  '/api/crm/export',
  '/api/crm/files',
  '/api/crm/email-templates/preview',
  '/api/crm/search',
  '/api/crm/voice',
  '/api/crm/calls',
  '/api/crm/hubspot-sync',
  // Sondeo del CRM en vivo: una lectura, nunca un cambio para sincronizar después.
  '/api/crm/live',
];

// APIs que aceptan encolar cuando la página lo pide (header x-zs-offline).
const OPT_IN_PREFIXES = ['/api/track/'];
// Nunca se encolan aunque se pida: integraciones, exportar, importar, en vivo.
const NEVER_OPT_IN = ['/api/track/export', '/api/track/github', '/api/track/slack', '/api/track/integrations', '/api/track/live', '/api/track/import'];

function shouldQueue(pathname, method, contentType, optIn) {
  const m = String(method).toUpperCase();
  if (m !== 'POST' && m !== 'PATCH' && m !== 'PUT' && m !== 'DELETE') return false;
  const ct = String(contentType || '').toLowerCase();
  if (ct !== '' && !ct.startsWith('application/json')) return false;
  if (pathname.endsWith('/draft') || pathname.includes('/ai')) return false;
  if (pathname.startsWith('/api/crm/')) return !NEVER_QUEUE.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!optIn) return false;
  if (!OPT_IN_PREFIXES.some((p) => pathname.startsWith(p))) return false;
  if (NEVER_OPT_IN.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return false;
  return !/\/(attachments|agent)(\/|$)/.test(pathname);
}

/**
 * Reenvía la cola en orden (la misma lógica que lib/offline-queue.ts, que la testea).
 * `owner`: persona:workspace de la sesión; lo de otra persona no se envía.
 */
async function replayQueue(store, doFetch, owner) {
  const items = (await store.all()).sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
  let done = 0;
  let failed = 0;
  let conflicts = 0;
  const blocked = new Set();
  let unknown = 0;
  const keyOf = (it) => (it.owner ? `o:${it.owner}|${it.workspace}` : `w:${it.workspace}`);
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    // Sin workspace o sin persona (cola de antes de este cambio): no se sabe de quién es.
    // No se envía con ninguna sesión; se avisa y se puede descartar.
    if (!it.workspace || !it.owner) {
      unknown += 1;
      continue;
    }
    const key = keyOf(it);
    // De otra persona (o sin sesión confirmada): espera a que vuelva la suya.
    if (it.owner && it.owner !== owner) blocked.add(key);
    if (blocked.has(key)) continue;
    let res;
    try {
      res = await doFetch(it);
    } catch {
      return { done, failed, conflicts, remaining: items.length - i };
    }
    // Sin sesión o con otro workspace activo: el item no se pierde ni se escribe en otro lado.
    // Queda, y lo que sigue del mismo workspace espera para no cambiar el orden.
    if (res.status === 401) {
      blocked.add(key);
      continue;
    }
    // El servidor no pudo ahora (caído, saturado o la misma alta en curso): se prueba después, en orden.
    if (res.status >= 500 || res.status === 429 || res.status === 408 || res.retry) {
      return { done, failed, conflicts, remaining: items.length - i, retry: true };
    }
    const gone = String(it.method).toUpperCase() === 'DELETE' && (res.status === 404 || res.status === 410);
    if (res.ok || gone) {
      await store.remove(it.id);
      done += 1;
      if (res.conflict && store.conflict) {
        await store.conflict(it);
        conflicts += 1;
      }
      continue;
    }
    // Rechazado (403, 404, 400...): no se pierde; queda aparte para reintentar o descartar.
    if (store.fail) await store.fail(it, res.status);
    else await store.remove(it.id);
    failed += 1;
  }
  let remaining = unknown;
  for (const it of items) if (it.workspace && it.owner && blocked.has(keyOf(it))) remaining += 1;
  if (!remaining) return { done, failed, conflicts, remaining: 0 };
  return unknown ? { done, failed, conflicts, remaining, blocked: true, unknown } : { done, failed, conflicts, remaining, blocked: true };
}

// El CRM entero, Notes y el inicio de la app (/app, sin subruta). Notes
// guarda sus notas en IndexedDB (components/notes/notesOffline.ts); acá
// solo se guarda la página para poder abrirla sin red.
const CRM_PAGE = /^\/(en|es|pt)\/app(\/crm(\/|$)|\/notes\/?$|\/?$)/;
const CRM_ROOT = /^\/app(\/crm(\/|$)|\/notes\/?$|\/?$)/;

// Track: listas, issues, proyectos y vistas que la persona abrió.
const TRACK_PAGE = /^\/(en|es|pt)\/app\/track(\/|$)/;
const TRACK_ROOT = /^\/app\/track(\/|$)/;

// Board: la lista y las pizarras que la persona abrió. Lo que dibuja sin red lo guarda el
// editor en el dispositivo (borrador de lib/board-sync.ts) y lo combina al volver: acá no se encola.
const BOARD_PAGE = /^\/(en|es|pt)\/app\/board(\/|$)/;
const BOARD_ROOT = /^\/app\/board(\/|$)/;

// Cal: solo lectura. Las vistas que la persona abrió (inicio, reservas, tipos de evento...) se
// guardan para leerlas sin red; la página deshabilita lo que edita (components/calendar/CalOffline).
const CAL_PAGE = /^\/(en|es|pt)\/app\/calendar(\/|$)/;
const CAL_ROOT = /^\/app\/calendar(\/|$)/;

// Lines e Inbox: la bandeja y los chats que la persona abrió (lectura sin red). Lo que escribe sin red lo
// guarda la página y lo manda al volver (lib/optimistic-send.ts): acá no se encola nada de mensajes.
const LINES_PAGE = /^\/(en|es|pt)\/app\/lines(\/|$)/;
const LINES_ROOT = /^\/app\/lines(\/|$)/;
const INBOX_PAGE = /^\/(en|es|pt)\/app\/inbox(\/|$)/;
const INBOX_ROOT = /^\/app\/inbox(\/|$)/;

/**
 * GET de las listas y conversaciones de Lines e Inbox que se guardan para leerlas sin red. Nunca archivos,
 * exportaciones, búsquedas ni el aviso en vivo (stream o consulta de cambios).
 */
function isChatRead(url) {
  const p = url.pathname;
  if (/^\/api\/groups\/(chats|folders|lists)$/.test(p)) return true;
  if (/^\/api\/groups\/chats\/[^/]+\/messages$/.test(p)) return true;
  if (p === '/api/inbox/threads') return true;
  return /^\/api\/inbox\/threads\/[^/]+(\/messages)?$/.test(p);
}

// Docs: el editor y la lista (D5).
const DOCS_PAGE = /^\/(en|es|pt)\/app\/docs(\/|$)/;
const DOCS_ROOT = /^\/app\/docs(\/|$)/;

// Notes: solo la lista (/app/notes) se guarda; nunca una nota abierta por
// link (?note=), y al bloquear una nota la página la pide borrar (zs-drop-notes).
const NOTES_PAGE = /^\/(en|es|pt)?\/?app\/notes\/?$/;

/** ¿Se puede guardar esta respuesta? Notes con ?note= (u otros parámetros) no. */
function storable(url) {
  if (NOTES_PAGE.test(url.pathname) && url.search) return false;
  return true;
}

function isCrmNavigation(url) {
  return CRM_PAGE.test(url.pathname) || CRM_ROOT.test(url.pathname);
}

/** Navegaciones que se guardan para abrir sin red: el CRM, el inicio, Docs, Notes y Track. Nunca el sitio público. */
function isOfflineNavigation(url) {
  return (
    isCrmNavigation(url) ||
    DOCS_PAGE.test(url.pathname) ||
    DOCS_ROOT.test(url.pathname) ||
    TRACK_PAGE.test(url.pathname) ||
    TRACK_ROOT.test(url.pathname) ||
    BOARD_PAGE.test(url.pathname) ||
    BOARD_ROOT.test(url.pathname) ||
    CAL_PAGE.test(url.pathname) ||
    CAL_ROOT.test(url.pathname) ||
    LINES_PAGE.test(url.pathname) ||
    LINES_ROOT.test(url.pathname) ||
    INBOX_PAGE.test(url.pathname) ||
    INBOX_ROOT.test(url.pathname)
  );
}

// ---------- IndexedDB ----------

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains(FAILED)) db.createObjectStore(FAILED, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(CONFLICTS)) db.createObjectStore(CONFLICTS, { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(mode, fn, name) {
  const storeName = name || STORE;
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeName, mode);
        const out = fn(t.objectStore(storeName));
        t.oncomplete = () => {
          db.close();
          resolve(out && 'result' in out ? out.result : undefined);
        };
        t.onerror = () => {
          db.close();
          reject(t.error);
        };
      }),
  );
}

const idbStore = {
  add: (item) => tx('readwrite', (s) => s.add(item)),
  put: (item) => tx('readwrite', (s) => s.put(item)),
  all: () => tx('readonly', (s) => s.getAll()),
  remove: (id) => tx('readwrite', (s) => s.delete(id)),
  count: () => tx('readonly', (s) => s.count()),
  /** Rechazado por el servidor: pasa a `failed` con el código. */
  fail: async (item, status) => {
    await tx('readwrite', (s) => s.put({ ...item, status, failedAt: Date.now() }), FAILED);
    await tx('readwrite', (s) => s.delete(item.id));
  },
  /** Se guardó encima de una versión más nueva de otra persona: se avisa. */
  conflict: (item) =>
    tx('readwrite', (s) => s.add({ url: item.url, method: item.method, label: item.label || null, owner: item.owner || null, at: Date.now() }), CONFLICTS),
};

const failedStore = {
  all: () => tx('readonly', (s) => s.getAll(), FAILED),
  remove: (id) => tx('readwrite', (s) => s.delete(id), FAILED),
};
const conflictStore = {
  all: () => tx('readonly', (s) => s.getAll(), CONFLICTS),
  remove: (id) => tx('readwrite', (s) => s.delete(id), CONFLICTS),
};

// ---------- Mensajes a la página ----------

async function broadcast(msg) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  for (const c of clients) c.postMessage(msg);
}

/** Lo que la barra de estado muestra: pendientes, rechazados y avisos de "editado en otro lado" de la persona actual. */
async function broadcastCount() {
  const owner = await getUser().catch(() => null);
  const mine = (it) => Boolean(owner) && it.owner === owner;
  const all = await idbStore.all().catch(() => []);
  const queue = all.filter(mine);
  // Sin persona o sin workspace: no se muestra qué son, solo cuántos (para descartarlos).
  const unknown = all.filter((it) => !it.owner || !it.workspace).length;
  const failed = (await failedStore.all().catch(() => [])).filter(mine);
  const conflicts = (await conflictStore.all().catch(() => [])).filter(mine);
  const brief = (it) => ({ id: it.id, url: it.url, method: it.method || null, label: it.label || null, status: it.status || null, at: it.failedAt || it.at || it.createdAt });
  await broadcast({
    type: 'zs-queue',
    count: queue.length,
    unknown,
    pending: queue.slice(0, 50).map(brief),
    failed: failed.slice(0, 50).map(brief),
    conflicts: conflicts.slice(-20).map(brief),
  });
}

let replaying = null;
function replay() {
  if (replaying) return replaying;
  replaying = (async () => {
    const pending = await idbStore.count().catch(() => 0);
    if (!pending) return { done: 0, failed: 0, remaining: 0 };
    await broadcast({ type: 'zs-sync-start', count: pending });
    // Solo con la sesión de quien escribió (zs_who igual al confirmado): si no, nada tiene dueño válido y todo espera.
    const owner = (await sessionMatches().catch(() => false)) ? await getUser().catch(() => null) : null;
    // Varios cambios al mismo registro: el segundo se apoya en lo que dejó el primero, no en la base vieja.
    const latest = new Map();
    const result = await replayQueue(
      idbStore,
      async (item) => {
        const base = latest.get(item.url) || item.base;
        const res = await fetch(item.url, {
          method: item.method,
          headers: {
            ...(item.contentType ? { 'content-type': item.contentType } : {}),
            ...(item.workspace ? { [WORKSPACE_HEADER]: item.workspace } : {}),
            ...(item.idem ? { [IDEMPOTENCY_HEADER]: item.idem } : {}),
            ...(base ? { [BASE_HEADER]: base } : {}),
            [REPLAY_HEADER]: '1',
          },
          body: item.body === null ? undefined : item.body,
          credentials: 'same-origin',
        });
        if (res.ok) {
          const data = await res
            .clone()
            .json()
            .catch(() => null);
          if (data && typeof data.updated_at === 'string') latest.set(item.url, data.updated_at);
        }
        return { ok: res.ok, status: res.status, conflict: res.headers.get(CONFLICT_HEADER) === '1', retry: res.headers.get(RETRY_HEADER) === '1' };
      },
      owner,
    );
    await broadcast({ type: 'zs-sync-done', ...result });
    await broadcastCount();
    return result;
  })().finally(() => {
    replaying = null;
  });
  return replaying;
}

// ---------- Ciclo de vida ----------

// Apps con modo sin conexión (las mismas que lib/offline-apps.ts, OFFLINE_PRODUCTS): nombre y ruta de inicio.
const OFFLINE_PRODUCTS = [
  ['docs', 'Docs', '/app/docs'],
  ['notes', 'Notes', '/app/notes'],
  ['track', 'Track', '/app/track'],
  ['crm', 'CRM', '/app/crm'],
  ['board', 'Board', '/app/board'],
  ['cal', 'Cal', '/app/calendar'],
  ['groups', 'Lines', '/app/lines'],
  ['inbox', 'Inbox', '/app/inbox'],
];

const OFFLINE_TEXT = {
  en: {
    title: 'You are offline',
    notCached: 'This page has not been opened on this device yet. It loads when the connection is back.',
    onlineOnly: '{app} needs a connection. It opens as soon as you are back online.',
    worksOffline: 'These apps work offline. Changes you make are saved on this device and sent when the connection is back:',
    retry: 'Try again',
    home: 'Home',
  },
  es: {
    title: 'Sin conexión',
    notCached: 'Esta página todavía no se abrió en este dispositivo. Carga cuando vuelva la conexión.',
    onlineOnly: '{app} necesita conexión. Se abre apenas vuelva la red.',
    worksOffline: 'Estas apps andan sin conexión. Lo que cambies se guarda en este dispositivo y se manda cuando vuelva la red:',
    retry: 'Probar de nuevo',
    home: 'Inicio',
  },
  pt: {
    title: 'Sem conexão',
    notCached: 'Esta página ainda não foi aberta neste dispositivo. Ela carrega quando a conexão voltar.',
    onlineOnly: '{app} precisa de conexão. Abre assim que a conexão voltar.',
    worksOffline: 'Estes apps funcionam sem conexão. O que você mudar fica salvo neste dispositivo e é enviado quando a conexão voltar:',
    retry: 'Tentar de novo',
    home: 'Início',
  },
};

/** Nombre de la app de una ruta /app/<path> (para "X necesita conexión"); null si no se sabe. */
const APP_NAMES = {
  lines: 'Lines', inbox: 'Inbox', calendar: 'Cal', talk: 'Talk', voice: 'Voice', rec: 'Rec', links: 'Link', flow: 'Flow',
  forms: 'Forms', send: 'Send', calls: 'Calls', sign: 'Sign', people: 'People', pulse: 'Pulse', analytics: 'Analytics', chat: 'Chat',
  agents: 'Agents', robots: 'Robots', design: 'Design', shop: 'Shop', social: 'Social', hiring: 'Hiring', books: 'Books', assistant: 'Assistant', settings: null,
};

function appNameOf(pathname) {
  const m = /^(?:\/(?:en|es|pt))?\/app\/([^/]+)/.exec(pathname);
  if (!m) return null;
  return Object.prototype.hasOwnProperty.call(APP_NAMES, m[1]) ? APP_NAMES[m[1]] : null;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/**
 * Página sin red para una pantalla de la app que no se puede mostrar:
 * - kind 'not-cached': una app que anda sin conexión, pero esta vista nunca se abrió acá.
 * - kind 'online-only': una app que necesita conexión (Lines, Talk, Voice...).
 * Lleva a las apps que sí andan sin red (las prendidas en los ajustes) y se
 * recarga sola cuando vuelve la red.
 */
function offlineHtml(locale, kind, appName, prefs) {
  const l = OFFLINE_TEXT[locale] ? locale : 'en';
  const t = OFFLINE_TEXT[l];
  const body = kind === 'online-only' && appName ? t.onlineOnly.replace('{app}', escapeHtml(appName)) : t.notCached;
  const apps = OFFLINE_PRODUCTS.filter(([key]) => !prefs || (prefs.enabled && prefs.apps[key]));
  const links = apps.map(([key, name, path]) => `<li><a href="/${l}${path}" data-app="${key}">${name}</a></li>`).join('');
  const list = apps.length ? `<p>${t.worksOffline}</p><ul>${links}</ul>` : '';
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title}</title><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:15px/1.5 system-ui,sans-serif;background:Canvas;color:CanvasText}main{max-width:380px;padding:24px}h1{font-size:1.25rem;margin:0 0 8px}p{margin:0 0 12px}ul{list-style:none;margin:0 0 16px;padding:0;display:flex;flex-wrap:wrap;gap:8px}a{color:inherit}ul a{display:inline-block;padding:6px 12px;border:1px solid color-mix(in srgb,currentColor 30%,transparent);border-radius:3px;text-decoration:none}ul a:hover,ul a:focus-visible{border-color:currentColor}.row{display:flex;gap:12px;align-items:center}button{font:inherit;padding:8px 14px;border:1px solid currentColor;border-radius:3px;background:none;color:inherit;cursor:pointer}</style></head><body><main data-zs-offline="${kind}"><h1>${t.title}</h1><p>${body}</p>${list}<div class="row"><button type="button" onclick="location.reload()">${t.retry}</button><a href="/${l}/app">${t.home}</a></div></main><script>addEventListener('online',function(){location.reload()})</script></body></html>`;
}

function offlineResponse(locale, kind, appName, prefs) {
  return new Response(offlineHtml(locale, kind, appName, prefs), { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

/*
 * Rutas que no pasan por el worker (Static Routing API, Chromium): los PATCH de
 * Notes no se encolan acá, y uno que sale con keepalive al cerrar la página
 * (lib/notes-unload-save.ts) se perdía si el navegador primero se lo pasaba al
 * worker: la pestaña ya no existía cuando el worker lo devolvía a la red.
 * Lo mismo con Inbox: el borrador de un hilo (PATCH /api/inbox/threads/<id>)
 * se guarda con keepalive al irse, también el correo que esperaba para salir
 * con Deshacer envío (lib/undo-send.ts), y los adjuntos sin mandar se borran
 * igual (DELETE /api/inbox/upload). Ninguno se encola acá.
 */
function addNetworkRoutes(event) {
  if (typeof event.addRoutes !== 'function' || typeof URLPattern !== 'function') return;
  try {
    event.waitUntil(
      Promise.resolve(
        event.addRoutes([
          { condition: { urlPattern: new URLPattern({ pathname: '/api/notes/*' }), requestMethod: 'PATCH' }, source: 'network' },
          { condition: { urlPattern: new URLPattern({ pathname: '/api/inbox/threads/*' }), requestMethod: 'PATCH' }, source: 'network' },
          { condition: { urlPattern: new URLPattern({ pathname: '/api/inbox/upload' }), requestMethod: 'DELETE' }, source: 'network' },
        ]),
      ).catch(() => undefined),
    );
  } catch {
    /* navegador sin esta condición: el worker deja pasar el pedido como antes */
  }
}

self.addEventListener('install', (event) => {
  addNetworkRoutes(event);
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !k.startsWith(VERSION) && k !== PUSH_PREFS).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

// ---------- Persona de la sesión ----------

// La sesión dura 30 días (NextAuth): una persona confirmada hace más que eso no cuenta.
const IDENTITY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
// Sin Cookie Store (Safari, Firefox) el worker no puede mirar la cookie: lo guardado vale
// un día desde la última vez que la app confirmó a la persona con red, y la página misma
// revisa la cookie al abrir (lib/session-guard.ts).
const IDENTITY_MAX_AGE_NO_COOKIE_MS = 24 * 60 * 60 * 1000;
// Cookie no httpOnly que el middleware pone con la sesión (hash de la persona) y que
// se va con ella: si no está o es de otra persona, no se sirve nada guardado.
const WHO_COOKIE = 'zs_who';

let currentMeta;

async function getMeta() {
  if (currentMeta !== undefined) return currentMeta;
  try {
    const hit = await (await caches.open(META)).match(USER_KEY);
    const data = hit ? await hit.json() : null;
    currentMeta = data && data.id ? { id: data.id, who: data.who || null, at: Number(data.at) || 0 } : null;
  } catch {
    currentMeta = null;
  }
  return currentMeta;
}

async function getUser() {
  const meta = await getMeta();
  return meta ? meta.id : null;
}

async function dropPages() {
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith(PAGES)).map((k) => caches.delete(k)));
  await editIndex((index) => index.filter((e) => e.app === 'static'));
}

let currentPrefs;

async function getPrefs() {
  if (currentPrefs) return currentPrefs;
  try {
    const hit = await (await caches.open(META)).match(PREFS_KEY);
    currentPrefs = parseOfflinePrefs(hit ? await hit.json() : null);
  } catch {
    currentPrefs = parseOfflinePrefs(null);
  }
  return currentPrefs;
}

/**
 * Ajustes nuevos: se guardan y se aplican. Apagado: fuera vistas y archivos.
 * Una app apagada: fuera sus vistas. Después se recorta con los topes nuevos.
 */
async function setPrefs(raw) {
  const next = parseOfflinePrefs(raw);
  currentPrefs = next;
  await (await caches.open(META)).put(PREFS_KEY, new Response(JSON.stringify(next), { headers: { 'content-type': 'application/json' } }));
  if (!next.enabled) {
    await clearOffline();
    return;
  }
  const index = await readIndex();
  await evict(index.filter((e) => e.app !== 'static' && !next.apps[e.app]).map((e) => e.url));
  await trim();
}

// Índice de lo guardado: [{ url, cache, app, bytes, at }]. Las escrituras van en fila.
let indexChain = Promise.resolve();

async function readIndex() {
  await indexChain;
  try {
    const hit = await (await caches.open(META)).match(INDEX_KEY);
    const data = hit ? await hit.json() : [];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function editIndex(fn) {
  indexChain = indexChain
    .then(async () => {
      let cur = [];
      try {
        const hit = await (await caches.open(META)).match(INDEX_KEY);
        const data = hit ? await hit.json() : [];
        cur = Array.isArray(data) ? data : [];
      } catch {
        cur = [];
      }
      await (await caches.open(META)).put(INDEX_KEY, new Response(JSON.stringify(fn(cur)), { headers: { 'content-type': 'application/json' } }));
    })
    .catch(() => undefined);
  return indexChain;
}

/** Guarda una respuesta y la anota en el índice (con el tamaño del cuerpo). */
async function store(cache, cacheName, request, res, app) {
  const buf = await res.clone().arrayBuffer().catch(() => null);
  if (!buf) return;
  await cache.put(request, res.clone()).catch(() => undefined);
  const url = typeof request === 'string' ? request : request.url;
  await editIndex((index) => [...index.filter((e) => e.url !== url), { url, cache: cacheName, app, bytes: buf.byteLength, at: Date.now() }]);
}

async function evict(urls) {
  if (!urls.length) return;
  const drop = new Set(urls);
  for (const e of await readIndex()) {
    if (!drop.has(e.url)) continue;
    try {
      await (await caches.open(e.cache)).delete(e.url);
    } catch {
      /* ya no estaba */
    }
  }
  await editIndex((cur) => cur.filter((e) => !drop.has(e.url)));
}

/** Que lo guardado respete los ajustes: lo vencido y lo más viejo, afuera. */
async function trim() {
  await evict(offlineEvictions(await readIndex(), await getPrefs(), Date.now()));
}

/** Borra vistas y archivos guardados (nunca la cola de cambios). */
async function clearOffline() {
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith(PAGES) || k === STATIC).map((k) => caches.delete(k)));
  await editIndex(() => []);
}

/** Uso de la persona actual: sus vistas por app y los archivos de la app. */
async function broadcastUsage() {
  const meta = await getMeta();
  const mine = meta ? `${PAGES}-${encodeURIComponent(meta.id)}` : null;
  const usage = { crm: { pages: 0, bytes: 0 }, docs: { pages: 0, bytes: 0 }, track: { pages: 0, bytes: 0 }, notes: { pages: 0, bytes: 0 }, board: { pages: 0, bytes: 0 }, cal: { pages: 0, bytes: 0 }, lines: { pages: 0, bytes: 0 }, inbox: { pages: 0, bytes: 0 }, static: { pages: 0, bytes: 0 } };
  for (const e of await readIndex()) {
    if (!usage[e.app]) continue;
    if (e.app !== 'static' && e.cache !== mine) continue;
    usage[e.app].pages += 1;
    usage[e.app].bytes += e.bytes;
  }
  await broadcast({ type: 'zs-offline-usage', usage, prefs: await getPrefs() });
}

/**
 * La app (con red) dice quién es: persona:workspace y el valor de zs_who.
 * Si cambió la persona (otra cuenta, otro workspace o cerró sesión: id null),
 * fuera todas las vistas guardadas. Cada aviso renueva la confirmación.
 */
async function setUser(id, who) {
  const next = typeof id === 'string' && id ? id.slice(0, 200) : null;
  const prevMeta = await getMeta();
  const prev = prevMeta ? prevMeta.id : null;
  if (prev !== next) await dropPages();
  const meta = await caches.open(META);
  if (!next) {
    currentMeta = null;
    await meta.delete(USER_KEY);
    return;
  }
  // Sin `who` en el aviso (mensajes viejos): se mantiene el de la misma persona.
  const nextWho = typeof who === 'string' && who ? who.slice(0, 100) : prev === next && prevMeta ? prevMeta.who : null;
  currentMeta = { id: next, who: nextWho, at: Date.now() };
  await meta.put(USER_KEY, new Response(JSON.stringify(currentMeta), { headers: { 'content-type': 'application/json' } }));
}

/**
 * ¿La sesión actual es la de quien guardó las vistas? Con Cookie Store
 * (Chromium) se compara zs_who: sin la cookie (sesión vencida o cerrada) o con
 * la de otra persona, no. Sin Cookie Store, alcanza con que la persona se haya
 * confirmado con red en el último día (y la página revisa la cookie al abrir).
 */
async function sessionMatches() {
  const meta = await getMeta();
  if (!meta) return false;
  const store = self.cookieStore;
  const hasCookieStore = Boolean(store && typeof store.get === 'function');
  const maxAge = hasCookieStore ? IDENTITY_MAX_AGE_MS : IDENTITY_MAX_AGE_NO_COOKIE_MS;
  if (!meta.at || Date.now() - meta.at > maxAge) return false;
  if (hasCookieStore) {
    let cookie = null;
    try {
      cookie = await store.get(WHO_COOKIE);
    } catch {
      cookie = null;
    }
    if (!cookie || !cookie.value || !meta.who || cookie.value !== meta.who) return false;
  }
  return true;
}

/** Caché de vistas de la persona actual, solo si la sesión es la suya (null: no se guarda ni se sirve nada). */
async function pagesCache() {
  const meta = await getMeta();
  if (!meta || !(await sessionMatches())) return null;
  return caches.open(`${PAGES}-${encodeURIComponent(meta.id)}`);
}

async function networkFirst(request) {
  const url = new URL(request.url);
  // Apagado o una app que no se guarda: como sin worker.
  if (!offlineAllows(await getPrefs(), url.pathname)) return fetch(request);
  const cache = await pagesCache();
  if (!cache) return fetch(request);
  try {
    const res = await fetch(request);
    if (res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected && storable(url)) {
      const meta = await getMeta();
      await store(cache, `${PAGES}-${encodeURIComponent(meta.id)}`, request, res, offlineAppOf(url.pathname));
      await trim();
    }
    return res;
  } catch (err) {
    const hit = await cache.match(request, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
}

/**
 * Lines e Inbox consultan su lista y la conversación abierta cada pocos segundos: la respuesta vuelve en el acto y
 * se guarda por detrás (waitUntil), sin esperar el índice de lo guardado. Sin red, la última copia.
 */
async function chatRead(event, request) {
  const url = new URL(request.url);
  if (!offlineAllows(await getPrefs(), url.pathname)) return fetch(request);
  const cache = await pagesCache();
  if (!cache) return fetch(request);
  try {
    const res = await fetch(request);
    if (res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected) {
      const meta = await getMeta();
      if (meta) event.waitUntil(store(cache, `${PAGES}-${encodeURIComponent(meta.id)}`, request, res.clone(), offlineAppOf(url.pathname)).then(trim).catch(() => undefined));
    }
    return res;
  } catch (err) {
    const hit = await cache.match(request, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
}

async function crmNavigation(request) {
  const url = new URL(request.url);
  try {
    return await networkFirst(request);
  } catch {
    // Sin conexión con el modo apagado (o esta app afuera): no se sirve nada guardado.
    const prefs = await getPrefs();
    if (!offlineAllows(prefs, url.pathname)) return offlineResponse(localeOf(url.pathname), 'not-cached', null, prefs);
    const cache = (await pagesCache()) || (await caches.open(`${PAGES}-none`));
    // /app, /app/crm o /app/docs sin locale (como abre la app instalada): la versión cacheada en cualquier idioma.
    if (CRM_ROOT.test(url.pathname) || DOCS_ROOT.test(url.pathname) || TRACK_ROOT.test(url.pathname) || BOARD_ROOT.test(url.pathname) || CAL_ROOT.test(url.pathname) || LINES_ROOT.test(url.pathname) || INBOX_ROOT.test(url.pathname)) {
      for (const l of ['en', 'es', 'pt']) {
        const hit = await cache.match(`${url.origin}/${l}${url.pathname}`, { ignoreSearch: true });
        if (hit) return hit;
      }
    }
    const loose = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
    if (loose) return loose;
    // /app/lines redirige a la bandeja (/app/lines/inbox), que es la que queda guardada.
    const linesHome = /^(\/(?:en|es|pt))?\/app\/lines\/?$/.exec(url.pathname);
    if (linesHome) {
      for (const l of linesHome[1] ? [linesHome[1].slice(1)] : ['en', 'es', 'pt']) {
        const hit = await cache.match(`${url.origin}/${l}/app/lines/inbox`, { ignoreSearch: true });
        if (hit) return hit;
      }
    }
    // Un issue de Track cambia de slug con el título (/issue/<ref>/<slug>): sin red vale la copia del mismo issue.
    const ISSUE_PAGE = /^(\/(?:en|es|pt))?\/app\/track\/issue\/([^/]+)(?:\/|$)/;
    const issue = ISSUE_PAGE.exec(url.pathname);
    if (issue) {
      for (const key of await cache.keys()) {
        const m = ISSUE_PAGE.exec(new URL(key.url).pathname);
        if (m && m[2] === issue[2] && (!issue[1] || m[1] === issue[1])) {
          const hit = await cache.match(key);
          if (hit) return hit;
        }
      }
    }
    return offlineResponse(localeOf(url.pathname), 'not-cached', null, prefs);
  }
}

/** Locale de la ruta; sin locale (/app/docs, como abre la app instalada), el del sistema. */
function localeOf(pathname) {
  const m = /^\/(en|es|pt)(?=\/|$)/.exec(pathname);
  if (m) return m[1];
  const nav = String((self.navigator && self.navigator.language) || '').slice(0, 2).toLowerCase();
  return OFFLINE_TEXT[nav] ? nav : 'en';
}

// Cualquier otra pantalla de la app (/app/**). Con red, como sin worker: nada se guarda.
const APP_ANY = /^(?:\/(?:en|es|pt))?\/app(?:\/|$)/;

/**
 * Pantallas de apps que necesitan conexión (Lines, Talk, Voice, Ajustes...):
 * con red pasan derecho; sin red, en vez del error del navegador (o la
 * ventana en blanco de la app de escritorio), una página que dice que esa app
 * necesita conexión y lleva a las que andan sin red.
 */
async function onlineOnlyNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    const url = new URL(request.url);
    return offlineResponse(localeOf(url.pathname), 'online-only', appNameOf(url.pathname), await getPrefs());
  }
}

/**
 * Archivos de la app (/_next/static/...) que pide una página: se guardan junto con ella para abrirla sin red.
 * Los paréntesis valen dentro de la ruta (grupos de rutas: app/docs/(home)/page-….js); un `)` sin abrir es
 * el cierre de un `url(...)` de CSS y corta. Una vista de la app trae más de cien archivos: el tope es holgado.
 */
function staticUrlsIn(html) {
  const out = new Set();
  const re = /\/_next\/static\/[^"'\s\\<>]+/g;
  let m;
  while ((m = re.exec(String(html))) && out.size < 400) {
    let depth = 0;
    let end = m[0].length;
    for (let i = 0; i < m[0].length; i++) {
      if (m[0][i] === '(') depth += 1;
      else if (m[0][i] === ')' && --depth < 0) {
        end = i;
        break;
      }
    }
    out.add(m[0].slice(0, end));
  }
  return [...out];
}

async function cacheFirst(request) {
  // Apagado: los archivos de la app ni se guardan ni se sirven guardados.
  if (!(await getPrefs()).enabled) return fetch(request);
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) await store(cache, STATIC, request, res, 'static');
  return res;
}

function newKey() {
  return self.crypto && self.crypto.randomUUID ? self.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function decodeLabel(raw) {
  if (!raw) return null;
  try {
    return decodeURIComponent(raw).slice(0, 120);
  } catch {
    return null;
  }
}

async function queueOrSend(request) {
  const clone = request.clone();
  try {
    return await fetch(request);
  } catch (err) {
    // Modo sin conexión apagado: el cambio falla como sin worker (lo ya encolado se sigue enviando).
    if (!(await getPrefs()).enabled) throw err;
    // Sin persona confirmada no se guarda nada: el cambio falla como sin worker.
    const owner = (await sessionMatches().catch(() => false)) ? await getUser().catch(() => null) : null;
    if (!owner) throw err;
    const body = clone.method === 'DELETE' ? await clone.text().catch(() => '') : await clone.text();
    await idbStore.add({
      url: clone.url,
      method: clone.method,
      contentType: clone.headers.get('content-type'),
      // El workspace de la pestaña que escribió: al reenviar se exige el mismo.
      workspace: clone.headers.get(WORKSPACE_HEADER),
      // La persona de la sesión: lo suyo no se manda con la sesión de otra.
      owner,
      // La misma clave en cada reenvío: un alta que ya llegó no se crea dos veces.
      idem: clone.headers.get(IDEMPOTENCY_HEADER) || newKey(),
      base: clone.headers.get(BASE_HEADER),
      label: decodeLabel(clone.headers.get(LABEL_HEADER)),
      body: body === '' ? null : body,
      createdAt: Date.now(),
    });
    if (self.registration.sync) self.registration.sync.register(SYNC_TAG).catch(() => null);
    await broadcastCount();
    return new Response(JSON.stringify({ queued: true }), {
      status: 202,
      headers: { 'content-type': 'application/json', [QUEUED_HEADER]: '1' },
    });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method === 'GET') {
    if (url.pathname.startsWith('/_next/static/')) {
      event.respondWith(cacheFirst(request));
      return;
    }
    if (request.mode === 'navigate' && isOfflineNavigation(url)) {
      event.respondWith(crmNavigation(request));
      return;
    }
    if (request.mode === 'navigate' && APP_ANY.test(url.pathname)) {
      event.respondWith(onlineOnlyNavigation(request));
      return;
    }
    // GET de la API del CRM (listas, ajustes): network-first. Las páginas RSC
    // (?_rsc=) no se cachean: si fallan, Next hace una navegación completa.
    // Archivos (videos, PDFs) y pedidos con Range quedan afuera: una respuesta
    // parcial (206) no se puede guardar en la caché y el video no cargaba.
    // Los exports (/api/crm/export y los de tickets y reuniones, .../export)
    // tampoco: son descargas con datos de toda una vista, no lecturas para offline.
    if (
      url.pathname.startsWith('/api/crm/') &&
      !/^\/api\/crm\/(export|voice|extension)(\/|$)/.test(url.pathname) &&
      !/\/export$/.test(url.pathname) &&
      !/\/file$/.test(url.pathname) &&
      !request.headers.has('range')
    ) {
      event.respondWith(networkFirst(request));
      return;
    }
    // Lines e Inbox: la lista y las conversaciones ya abiertas se leen sin red.
    if (isChatRead(url) && !request.headers.has('range')) event.respondWith(chatRead(event, request));
    return;
  }

  if (shouldQueue(url.pathname, request.method, request.headers.get('content-type'), request.headers.get(OPT_IN_HEADER) === '1')) {
    event.respondWith(queueOrSend(request));
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === SYNC_TAG) event.waitUntil(replay());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'zs-user') event.waitUntil(setUser(data.id, data.who));
  else if (data.type === 'zs-offline-prefs') event.waitUntil(setPrefs(data.prefs).then(broadcastUsage));
  else if (data.type === 'zs-offline-usage') event.waitUntil(broadcastUsage());
  else if (data.type === 'zs-offline-clear') event.waitUntil(clearOffline().then(broadcastUsage));
  else if (data.type === 'zs-sync') event.waitUntil(replay());
  else if (data.type === 'zs-push-prefs') event.waitUntil(setPushPrefs(data));
  else if (data.type === 'zs-drop-unscoped') {
    // La persona descarta lo que no se sabe de qué workspace es.
    event.waitUntil(
      (async () => {
        for (const it of await idbStore.all()) if (!it.workspace || !it.owner) await idbStore.remove(it.id);
        await broadcastCount();
        await broadcast({ type: 'zs-sync-done', done: 0, failed: 0 });
      })(),
    );
  }
  else if (data.type === 'zs-drop-notes') {
    // Una nota se bloqueó: fuera las páginas de Notes guardadas (podían tener su texto).
    event.waitUntil(
      (async () => {
        const keys = await caches.keys();
        for (const k of keys.filter((name) => name.startsWith(PAGES))) {
          const cache = await caches.open(k);
          for (const req of await cache.keys()) if (NOTES_PAGE.test(new URL(req.url).pathname)) await cache.delete(req);
        }
        // Y se vuelve a guardar la lista actual (ya sin el texto), si la sesión es la de quien guarda.
        const pages = await pagesCache();
        for (const raw of (Array.isArray(data.refetch) ? data.refetch : []).slice(0, 3)) {
          try {
            const u = new URL(raw, self.location.origin);
            if (u.origin !== self.location.origin || !NOTES_PAGE.test(u.pathname) || !pages) continue;
            const res = await fetch(u.href, { credentials: 'same-origin' });
            if (res.ok && !res.redirected) await pages.put(u.href, res);
          } catch {
            /* sin red: queda sin guardar hasta la próxima visita */
          }
        }
      })(),
    );
  }
  else if (data.type === 'zs-count') event.waitUntil(broadcastCount());
  else if (data.type === 'zs-retry-failed') {
    // Reintentar lo rechazado (uno o todos los de la persona): vuelve a la cola en su orden original.
    event.waitUntil(
      (async () => {
        const owner = await getUser().catch(() => null);
        for (const it of await failedStore.all()) {
          if (data.id != null && it.id !== data.id) continue;
          if (it.owner !== owner) continue;
          const back = { ...it };
          delete back.status;
          delete back.failedAt;
          await idbStore.put(back);
          await failedStore.remove(it.id);
        }
        await broadcastCount();
        await replay();
      })(),
    );
  }
  else if (data.type === 'zs-discard-failed') {
    event.waitUntil(
      (async () => {
        const owner = await getUser().catch(() => null);
        for (const it of await failedStore.all()) {
          if (data.id != null && it.id !== data.id) continue;
          if (it.owner !== owner) continue;
          await failedStore.remove(it.id);
        }
        await broadcastCount();
      })(),
    );
  }
  else if (data.type === 'zs-clear-conflicts') {
    // Solo los avisos de la persona actual.
    event.waitUntil(
      (async () => {
        const owner = await getUser().catch(() => null);
        for (const it of await conflictStore.all()) if (it.owner === owner) await conflictStore.remove(it.id);
        await broadcastCount();
      })(),
    );
  }
  else if (data.type === 'zs-warm' && Array.isArray(data.urls)) {
    // La página ya cargó su JS y CSS antes de que el worker la controlara: se guardan ahora.
    event.waitUntil(
      (async () => {
        // La página manda quién es junto con lo que hay que guardar.
        if ('user' in data) await setUser(data.user, data.who);
        // Con `id` (Track entero, lib/track-offline.ts) se avisa al terminar cuántas vistas quedaron guardadas.
        let saved = 0;
        const done = (reason) =>
          data.id ? broadcast({ type: 'zs-warm-done', id: String(data.id), saved, total: Math.min(data.urls.length, 200), reason: reason || null }) : undefined;
        const prefs = await getPrefs();
        if (!prefs.enabled) return done('disabled');
        const statics = await caches.open(STATIC);
        const pages = await pagesCache();
        const meta = await getMeta();
        if (data.id && (!pages || !meta)) return done('no-user');
        for (const raw of data.urls.slice(0, 200)) {
          try {
            const u = new URL(raw, self.location.origin);
            if (u.origin !== self.location.origin) continue;
            if (u.pathname.startsWith('/_next/static/')) {
              if (!(await statics.match(u.href))) {
                const res = await fetch(u.href);
                if (res.ok) await store(statics, STATIC, u.href, res, 'static');
              }
            } else if (pages && meta && isOfflineNavigation(u) && storable(u) && offlineAllows(prefs, u.pathname)) {
              const res = await fetch(u.href, { credentials: 'same-origin' });
              if (res.ok && !res.redirected && (res.headers.get('content-type') || '').includes('text/html')) {
                // Una vista que la persona todavía no abrió (el inicio de cada app): primero su JS y CSS, y
                // recién después la vista. Guardada antes, si la red se cortaba a mitad quedaba una vista sin
                // sus archivos que sin red abría "Application error" (ChunkLoadError) en vez de la app.
                let complete = true;
                if (data.withStatics) {
                  for (const s of staticUrlsIn(await res.clone().text().catch(() => ''))) {
                    const su = new URL(s, self.location.origin).href;
                    if (await statics.match(su)) continue;
                    const sr = await fetch(su).catch(() => null);
                    // Sin red: la vista no se guarda a medias (se guarda entera en la próxima pasada). Un 404 no corta.
                    if (!sr) {
                      complete = false;
                      break;
                    }
                    if (sr.ok) await store(statics, STATIC, su, sr, 'static');
                  }
                }
                if (complete) {
                  await store(pages, `${PAGES}-${encodeURIComponent(meta.id)}`, u.href, res, offlineAppOf(u.pathname));
                  saved += 1;
                }
              }
            }
          } catch {
            /* sin red o recurso que ya no existe */
          }
        }
        await trim();
        await done(null);
      })(),
    );
  }
});

// ---------- Push de Groups ----------

const GROUPS_ICON = '/api/pwa-icon/192';
const GROUPS_INBOX = '/app/lines/inbox';

/** Las preferencias de los avisos: { previews: false, hidden } oculta el texto de los mensajes de WhatsApp. */
function parsePushPrefs(raw) {
  const previews = !(raw && raw.previews === false);
  const hidden = raw && typeof raw.hidden === 'string' && raw.hidden.trim() ? raw.hidden.slice(0, 80) : '';
  return { previews, hidden };
}

/** Un aviso de WhatsApp (Lines o Inbox): los de Chat, Crew y el resto de la suite no se tocan. */
function isWhatsAppNotice(url) {
  return typeof url === 'string' && (url === GROUPS_INBOX || url.startsWith(`${GROUPS_INBOX}/`) || url.startsWith('/app/inbox?'));
}

/**
 * El texto del aviso. Con las vistas previas apagadas, un mensaje de WhatsApp dice de qué chat es pero no lo que
 * dice (como WhatsApp Web); un chat bloqueado ya llega sin nombre ni texto desde el servidor.
 */
function noticeBody(n, prefs) {
  const body = (n && n.body) || '';
  if (prefs.previews || !isWhatsAppNotice((n && n.url) || GROUPS_INBOX)) return body;
  return prefs.hidden || '\u{1F4AC}';
}

let currentPushPrefs;

async function getPushPrefs() {
  if (currentPushPrefs) return currentPushPrefs;
  try {
    const hit = await (await caches.open(PUSH_PREFS)).match(PUSH_PREFS_KEY);
    currentPushPrefs = parsePushPrefs(hit ? await hit.json() : null);
  } catch {
    currentPushPrefs = parsePushPrefs(null);
  }
  return currentPushPrefs;
}

async function setPushPrefs(raw) {
  const next = parsePushPrefs(raw);
  currentPushPrefs = next;
  await (await caches.open(PUSH_PREFS)).put(PUSH_PREFS_KEY, new Response(JSON.stringify(next), { headers: { 'content-type': 'application/json' } }));
}

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let list = [];
      try {
        const res = await fetch('/api/groups/push/pending', { credentials: 'include', cache: 'no-store' });
        if (res.ok) list = (await res.json()).notifications || [];
      } catch {
        list = [];
      }
      if (list.length === 0) {
        // Varios mensajes juntos: cada pedido reclama hasta 5 avisos, así que el primer push ya mostró los de los
        // siguientes. En vez de un "Lines" en blanco, se vuelve a mostrar el último a la vista en su lugar (mismo
        // tag, sin sonar): cuenta como aviso para el navegador (Safari quita el permiso si un push no muestra nada).
        const visible = await self.registration.getNotifications().catch(() => []);
        const last = visible[visible.length - 1];
        if (last && last.tag) {
          await self.registration.showNotification(last.title, {
            body: last.body,
            tag: last.tag,
            data: last.data,
            icon: GROUPS_ICON,
            badge: GROUPS_ICON,
            silent: true,
          });
          return;
        }
        // Si no hay ninguno a la vista, el navegador exige mostrar algo por cada push.
        await self.registration.showNotification('Lines', { body: '', tag: 'groups', data: { url: GROUPS_INBOX }, icon: GROUPS_ICON });
        return;
      }
      const prefs = await getPushPrefs();
      for (const n of list) {
        await self.registration.showNotification(n.title || 'Lines', {
          body: noticeBody(n, prefs),
          tag: n.url || n.id,
          renotify: true,
          data: { url: n.url || GROUPS_INBOX },
          icon: GROUPS_ICON,
          badge: GROUPS_ICON,
        });
      }
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || GROUPS_INBOX;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of all) {
        if ('focus' in c && new URL(c.url).pathname.includes('/app/')) {
          await c.focus();
          if ('navigate' in c) await c.navigate(url).catch(() => null);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

// Para tests/unit/offline-queue.test.ts (en el navegador no molesta).
self.__zsOffline = { parsePushPrefs, noticeBody, isWhatsAppNotice, isChatRead, offlineHtml, appNameOf, localeOf, staticUrlsIn, APP_ANY, OFFLINE_PRODUCTS, shouldQueue, replayQueue, NEVER_QUEUE, NEVER_OPT_IN, OPT_IN_PREFIXES, isOfflineNavigation, setUser, getUser, pagesCache, sessionMatches, parseOfflinePrefs, offlineAppOf, offlineAllows, offlineEvictions, OFFLINE_LIMITS, DEFAULT_PREFS, setPrefs, getPrefs, clearOffline };
