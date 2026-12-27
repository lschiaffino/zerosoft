/**
 * Preferencias de Track de la persona en el navegador (lib/track-user-prefs.ts):
 * se piden una vez y se guardan acá para el composer y para copiar la rama.
 * Ajustes › Preferencias las cambia y actualiza esta copia.
 */
import type { TrackUserPrefs } from '@/lib/track-user-prefs';
import type { TrackHomeView } from '@/lib/track-home';
import { TRACK_ISSUES_CHANGED, TRACK_ISSUE_SERVER_CHANGED } from './trackEvents';

export type TrackPrefsState = { prefs: TrackUserPrefs; meId: string; homeView?: TrackHomeView; homeTarget?: string | null };

let cached: Promise<TrackPrefsState | null> | null = null;

export function loadTrackPrefs(): Promise<TrackPrefsState | null> {
  cached ??= fetch('/api/track/preferences')
    .then((r) => (r.ok ? (r.json() as Promise<TrackPrefsState>) : null))
    .catch(() => null)
    .then((v) => {
      // Un error no queda guardado: la próxima vez se pide de nuevo.
      if (!v) cached = null;
      return v;
    });
  return cached;
}

export function setCachedTrackPrefs(state: TrackPrefsState): void {
  cached = Promise.resolve(state);
}

/**
 * La persona copió la rama de git de un issue: si sus preferencias lo piden,
 * el servidor lo pasa a en curso y se lo asigna (como Linear). Devuelve true
 * si el issue cambió (las listas ya se avisaron).
 */
export async function branchCopied(issueId: string): Promise<boolean> {
  const state = await loadTrackPrefs();
  if (!state || (!state.prefs.branchCopyStart && !state.prefs.branchCopyAssign)) return false;
  const res = await fetch('/api/track/issues/branch-copy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ issueId }),
  }).catch(() => null);
  if (!res?.ok) return false;
  const data = (await res.json().catch(() => null)) as { issue: unknown } | null;
  if (!data?.issue) return false;
  window.dispatchEvent(new CustomEvent(TRACK_ISSUES_CHANGED));
  window.dispatchEvent(new CustomEvent(TRACK_ISSUE_SERVER_CHANGED, { detail: { id: issueId } }));
  return true;
}
