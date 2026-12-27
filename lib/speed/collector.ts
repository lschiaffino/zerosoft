/**
 * Velocidad: las mediciones se juntan en memoria (por instancia, por día y por métrica, en histogramas de baldes
 * fijos: lib/speed/hist.ts) y se guardan como mucho una vez cada FLUSH_MS por instancia, en UNA fila por día
 * (speed_days). Nunca una escritura por pedido ni por aviso del navegador: Turso cobra por fila escrita. Con
 * FLUSH_MS = 15 min son ≤ 96 filas por instancia y por día, solo si hubo algo que medir.
 *
 * Lo guardado no tiene nada de quién: ni personas, ni workspaces, ni chats, ni URLs. Solo contadores por balde
 * de cada métrica del catálogo (lib/speed/catalog.ts). Server-only.
 */
import { after } from 'next/server';
import { getDb } from '../db';
import { addTo, cleanHist, emptyHist, MAX_MS, mergeInto, type Hist } from './hist';
import { parseSpeedKey, speedKey, type SpeedDevice } from './catalog';

export const FLUSH_MS = 15 * 60_000;
const DAY_MS = 86_400_000;
/** Si la base no contesta, lo pendiente se queda en memoria hasta este tope de días (después se descarta). */
const MAX_PENDING_DAYS = 3;

/** día UTC -> clave -> histograma. */
let pending = new Map<number, Map<string, Hist>>();
let lastFlush = Date.now();
let flushing: Promise<number> | null = null;

export function dayOf(now: number): number {
  return Math.floor(now / DAY_MS);
}

function bucket(day: number, key: string): Hist {
  let d = pending.get(day);
  if (!d) {
    d = new Map();
    pending.set(day, d);
    for (const old of [...pending.keys()].sort((a, b) => a - b).slice(0, Math.max(0, pending.size - MAX_PENDING_DAYS))) pending.delete(old);
  }
  let h = d.get(key);
  if (!h) d.set(key, (h = emptyHist()));
  return h;
}

/** Anota una medición (ms) de una métrica del catálogo. Desconocida o fuera de rango: no se anota. */
export function recordSpeed(id: string, ms: number, device?: SpeedDevice, now = Date.now()): boolean {
  let key: string;
  try {
    key = speedKey(id, device);
  } catch {
    return false;
  }
  if (!Number.isFinite(ms) || ms < 0 || ms > MAX_MS) return false;
  addTo(bucket(dayOf(now), key), ms);
  scheduleFlush(now);
  return true;
}

/** Corre `fn` y anota lo que tardó en la métrica `id` (también si falla). */
export async function timeServer<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    return await fn();
  } finally {
    recordSpeed(id, performance.now() - t0);
  }
}

/** Empieza a medir; la función devuelta anota lo que pasó desde ahora (para un try/finally en el handler). */
export function speedTimer(id: string): () => void {
  const t0 = performance.now();
  return () => {
    recordSpeed(id, performance.now() - t0);
  };
}

/** Si ya pasó FLUSH_MS desde el último guardado, guarda después de responder (after); fuera de un pedido, nada. */
export function scheduleFlush(now = Date.now()): void {
  if (flushing || now - lastFlush < FLUSH_MS || pending.size === 0) return;
  try {
    after(() => flushSpeed(now).catch(() => 0));
  } catch {
    /* fuera de un pedido (scripts, tests): se guarda en el próximo pedido */
  }
}

/** Desde el cron de estado (runStatusCron): guarda si ya toca. */
export async function flushSpeedIfDue(now = Date.now()): Promise<number> {
  if (flushing || now - lastFlush < FLUSH_MS || pending.size === 0) return 0;
  return flushSpeed(now);
}

/**
 * Guarda lo pendiente: por cada día, lee la fila, suma y escribe con compare-and-set sobre `ver` (otra instancia
 * pudo escribir en el medio; se reintenta una vez leyendo de nuevo). Devuelve cuántas filas escribió.
 */
export function flushSpeed(now = Date.now()): Promise<number> {
  if (flushing) return flushing;
  const batch = pending;
  pending = new Map();
  lastFlush = now;
  flushing = (async () => {
    let written = 0;
    for (const [day, keys] of batch) {
      let ok = false;
      try {
        for (let attempt = 0; attempt < 3 && !ok; attempt++) ok = await writeDay(day, keys);
      } catch {
        // La base no contestó: lo de este día vuelve a pendiente (mismo tope de días).
        ok = false;
      }
      if (ok) written++;
      else for (const [k, h] of keys) mergeInto(bucket(day, k), h);
    }
    return written;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

async function writeDay(day: number, keys: Map<string, Hist>): Promise<boolean> {
  const db = getDb();
  const row = (await db.prepare('SELECT data, ver FROM speed_days WHERE day = ?').get(day)) as { data: string; ver: number } | undefined;
  const merged = row ? parseDay(row.data) : {};
  for (const [k, h] of keys) merged[k] = mergeInto(merged[k] ?? emptyHist(), h);
  const data = JSON.stringify(merged);
  if (!row) {
    const r = await db.prepare('INSERT INTO speed_days (day, data, ver) VALUES (?, ?, 1) ON CONFLICT(day) DO NOTHING').run(day, data);
    return r.changes > 0;
  }
  const r = await db.prepare('UPDATE speed_days SET data = ?, ver = ver + 1 WHERE day = ? AND ver = ?').run(data, day, Number(row.ver));
  return r.changes > 0;
}

/** El JSON de un día, solo con claves del catálogo e histogramas válidos. */
export function parseDay(raw: unknown): Record<string, Hist> {
  let obj: unknown;
  try {
    obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return {};
  }
  const out: Record<string, Hist> = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (!parseSpeedKey(k)) continue;
    const h = cleanHist(v);
    if (h) out[k] = h;
  }
  return out;
}

/** Tests: vacía lo pendiente y el reloj del último guardado. */
export function resetSpeedForTests(lastFlushAt = Date.now()): void {
  pending = new Map();
  lastFlush = lastFlushAt;
  flushing = null;
}

/** Tests: lo pendiente, como objeto plano. */
export function pendingSpeed(): Record<number, Record<string, Hist>> {
  const out: Record<number, Record<string, Hist>> = {};
  for (const [d, keys] of pending) out[d] = Object.fromEntries(keys);
  return out;
}
