/**
 * Track entero en este dispositivo, del lado del navegador: pide la lista
 * (GET /api/track/offline, lib/track-offline.ts) y se la manda al service
 * worker en lotes (zs-warm con id); el worker guarda cada lote y avisa con
 * zs-warm-done. Con "mantener al día" prendido, Track lo vuelve a bajar solo
 * cada 12 horas con red (TrackOfflineSync).
 */
import { readOfflinePrefs } from './offline-prefs-client';
import { whoCookie } from './docs-offline';

/** Lotes para mandar al service worker de a poco (cada lote lo guarda y avisa). */
export function offlineBatches<T>(items: readonly T[], size = 20): T[][] {
  const step = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += step) out.push(items.slice(i, i + step));
  return out;
}

export const TRACK_OFFLINE_EVERY_MS = 12 * 60 * 60 * 1000;
const BATCH = 20;
const BATCH_TIMEOUT_MS = 180_000;

type KV = Pick<Storage, 'getItem' | 'setItem'>;

export const trackOfflineKeys = (owner: string) => ({ auto: `zs-track-offline-auto:${owner}`, at: `zs-track-offline-at:${owner}` });

export interface TrackOfflineState {
  auto: boolean;
  /** Última descarga completa (ms) o null. */
  at: number | null;
}

export function readTrackOffline(storage: KV | null, owner: string): TrackOfflineState {
  try {
    const k = trackOfflineKeys(owner);
    const at = Number(storage?.getItem(k.at)) || null;
    return { auto: storage?.getItem(k.auto) === '1', at };
  } catch {
    return { auto: false, at: null };
  }
}

export function writeTrackOffline(storage: KV | null, owner: string, patch: Partial<TrackOfflineState>): void {
  try {
    const k = trackOfflineKeys(owner);
    if (patch.auto !== undefined) storage?.setItem(k.auto, patch.auto ? '1' : '0');
    if (patch.at !== undefined) storage?.setItem(k.at, String(patch.at ?? 0));
  } catch {
    /* sin storage: vale para esta visita */
  }
}

/** ¿Toca volver a bajar Track? Solo con "mantener al día", y como mucho cada 12 horas. */
export function trackOfflineDue(state: TrackOfflineState, now: number): boolean {
  return state.auto && (!state.at || now - state.at >= TRACK_OFFLINE_EVERY_MS);
}

export interface TrackOfflineProgress {
  saved: number;
  done: number;
  total: number;
  issues: number;
  totalIssues: number;
}

export type TrackOfflineResult = { ok: true; progress: TrackOfflineProgress } | { ok: false; reason: 'offline' | 'no-worker' | 'disabled' | 'failed' | 'aborted' };

function waitDone(id: string, signal?: AbortSignal): Promise<{ saved: number; reason: string | null } | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(null), BATCH_TIMEOUT_MS);
    function onMessage(e: MessageEvent) {
      const d = (e.data ?? {}) as { type?: string; id?: string; saved?: number; reason?: string | null };
      if (d.type === 'zs-warm-done' && d.id === id) finish({ saved: Number(d.saved) || 0, reason: d.reason ?? null });
    }
    function onAbort() {
      finish(null);
    }
    function finish(v: { saved: number; reason: string | null } | null) {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
      resolve(v);
    }
    navigator.serviceWorker.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort);
  });
}

/** Baja Track entero a este dispositivo (lo que entra en el tamaño elegido). */
export async function downloadTrackOffline(opts: {
  owner: string;
  locale: string;
  onProgress?: (p: TrackOfflineProgress) => void;
  signal?: AbortSignal;
}): Promise<TrackOfflineResult> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return { ok: false, reason: 'no-worker' };
  if (!navigator.onLine) return { ok: false, reason: 'offline' };
  const prefs = readOfflinePrefs();
  if (!prefs.enabled || !prefs.apps.track) return { ok: false, reason: 'disabled' };
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  const worker = navigator.serviceWorker.controller ?? reg?.active ?? null;
  if (!worker) return { ok: false, reason: 'no-worker' };
  const res = await fetch(`/api/track/offline?size=${prefs.size}`, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return { ok: false, reason: 'failed' };
  const manifest = (await res.json()) as { paths: string[]; issues: number; totalIssues: number };
  const urls = manifest.paths.map((p) => `${location.origin}/${opts.locale}${p}`);
  const progress: TrackOfflineProgress = { saved: 0, done: 0, total: urls.length, issues: manifest.issues, totalIssues: manifest.totalIssues };
  opts.onProgress?.({ ...progress });
  const who = whoCookie();
  const batches = offlineBatches(urls, BATCH);
  for (let i = 0; i < batches.length; i++) {
    if (opts.signal?.aborted) return { ok: false, reason: 'aborted' };
    if (!navigator.onLine) return { ok: false, reason: 'offline' };
    const id = `track-${Date.now().toString(36)}-${i}`;
    const wait = waitDone(id, opts.signal);
    // El primer lote trae también los archivos de la app (JS y CSS) que esas vistas necesitan.
    worker.postMessage({ type: 'zs-warm', id, user: opts.owner, who, urls: batches[i], withStatics: true });
    const r = await wait;
    if (!r) return { ok: false, reason: opts.signal?.aborted ? 'aborted' : 'failed' };
    if (r.reason === 'disabled') return { ok: false, reason: 'disabled' };
    if (r.reason) return { ok: false, reason: 'failed' };
    progress.saved += r.saved;
    progress.done += batches[i].length;
    opts.onProgress?.({ ...progress });
  }
  return { ok: true, progress };
}
