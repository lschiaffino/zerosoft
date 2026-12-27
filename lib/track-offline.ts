/**
 * Track entero en el dispositivo (Ajustes › Sin conexión › Track): la lista
 * de vistas que el service worker guarda para leerlas sin red, como la copia
 * local de Linear. Las pantallas generales, cada team (lista y cycles), cada
 * proyecto y los issues: primero los abiertos y después los cerrados, de lo
 * más reciente a lo más viejo, hasta lo que entra en el tamaño elegido en
 * este dispositivo (lib/offline-prefs: vistas guardadas).
 *
 * Solo lo que la persona ve (teams privados e invitados con projectScope).
 * Las rutas van sin locale: la página les pone el suyo.
 */
import { getDb } from './db';
import { projectScope } from './track-data';
import { OFFLINE_LIMITS, type OfflineSize } from './offline-prefs';

export interface TrackOfflineManifest {
  /** Rutas a guardar, en orden (lo general primero, los issues al final). */
  paths: string[];
  /** Issues incluidos y cuántos hay en total (si no entran todos, el tamaño del dispositivo es chico). */
  issues: number;
  totalIssues: number;
}

/** Pantallas generales de Track que se guardan siempre. */
export const TRACK_OFFLINE_SCREENS = ['/app/track', '/app/track/my-tasks', '/app/track/inbox', '/app/track/projects', '/app/track/cycles'] as const;

/** Vistas que entran con este tamaño, dejando lugar para lo que la persona abre a mano en otras apps. */
export function trackOfflineBudget(size: OfflineSize): number {
  return Math.floor(OFFLINE_LIMITS[size].pages * 0.9);
}

/** Arma la lista: pantallas, teams, proyectos e issues hasta `budget` vistas en total. */
export async function trackOfflineManifest(opts: { teamId: string | null; ownerId: string; budget: number }): Promise<TrackOfflineManifest> {
  const db = getDb();
  const scope = await projectScope(opts.teamId, opts.ownerId, 'p');
  const teams = (await db
    .prepare(`SELECT p.id, p.slug FROM track_projects p WHERE ${scope.where} AND COALESCE(p.status, 'active') <> 'archived' ORDER BY p.name COLLATE NOCASE`)
    .all(...scope.args)) as Array<{ id: string; slug: string }>;
  const paths: string[] = [...TRACK_OFFLINE_SCREENS];
  for (const t of teams) paths.push(`/app/track/team/${encodeURIComponent(t.slug)}`, `/app/track/team/${encodeURIComponent(t.slug)}/cycles`);

  // Proyectos (track_plans) que la persona ve, como la lista de proyectos.
  const { listPlans } = await import('./track-plans');
  const plans = await listPlans({ teamId: opts.teamId, ownerId: opts.ownerId }).catch(() => []);
  for (const p of plans.slice(0, 200)) paths.push(`/app/track/projects/${encodeURIComponent(p.id)}`);

  const room = Math.max(0, opts.budget - paths.length);
  if (!teams.length) return { paths: paths.slice(0, Math.max(opts.budget, 0)), issues: 0, totalIssues: 0 };
  const marks = teams.map(() => '?').join(', ');
  const total = (await db
    .prepare(`SELECT COUNT(*) AS n FROM track_issues_live i WHERE i.project_id IN (${marks}) AND i.archived_at IS NULL`)
    .get(...teams.map((t) => t.id))) as { n: number };
  const issues = room
    ? ((await db
        .prepare(
          `SELECT i.identifier FROM track_issues_live i LEFT JOIN track_statuses s ON s.id = i.status_id
           WHERE i.project_id IN (${marks}) AND i.archived_at IS NULL
           ORDER BY CASE WHEN s.category IN ('done', 'cancelled') THEN 1 ELSE 0 END, i.updated_at DESC
           LIMIT ?`,
        )
        .all(...teams.map((t) => t.id), room)) as Array<{ identifier: string }>)
    : [];
  for (const i of issues) paths.push(`/app/track/issue/${encodeURIComponent(i.identifier)}`);
  return { paths: paths.slice(0, Math.max(opts.budget, TRACK_OFFLINE_SCREENS.length)), issues: issues.length, totalIssues: Number(total.n) };
}
