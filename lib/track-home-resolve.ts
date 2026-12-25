/**
 * Adónde lleva /app/track para la vista de inicio que la persona eligió (lib/track-home.ts). Las que llevan
 * destino se resuelven acá, con lo que la persona ve ahora: si el team ya no está a su alcance (otro workspace,
 * privado, archivado) o la vista dejó de ser favorita o se borró, devuelve null y Track abre en el resumen.
 * Nunca arma una dirección con datos de algo que la persona no puede ver.
 */
import type { SessionUser } from './session';
import { realUserId } from './session';
import { canAccessTrackProject, getProject, listCycles } from './track-data';
import { trackHomePath, type TrackHome } from './track-home';
import { listAllListViews } from './track-list-views';
import { personalViewHref, teamPath } from './track-routes';
import { activeCycle } from './track-tasks';
import { listFavoriteViews } from './track-ux';

export async function resolveTrackHomePath(home: TrackHome, user: SessionUser, today = new Date().toISOString().slice(0, 10)): Promise<string | null> {
  if (home.view !== 'current-cycle' && home.view !== 'favorite') return trackHomePath(home.view);
  if (!home.target) return null;
  const teamId = user.team?.id ?? null;
  if (home.view === 'current-cycle') {
    const team = await getProject(home.target);
    if (!team || team.status !== 'active' || !(await canAccessTrackProject(team, teamId, user.id))) return null;
    // Como /track/team/KEY/cycles/current: un cycle cerrado a mano ya no está en curso; sin ninguno, la lista de cycles.
    const open = (await listCycles(team.id)).filter((c) => !c.completed_at);
    const current = activeCycle(open, today);
    return current ? `/app/track/cycles/${encodeURIComponent(current.id)}` : `/app/track/cycles?team=${encodeURIComponent(team.slug.toUpperCase())}`;
  }
  const at = home.target.indexOf(':');
  const kind = home.target.slice(0, at);
  const id = home.target.slice(at + 1);
  const me = realUserId(user);
  if (kind === 'view') {
    // Las vistas de team con estrella que la persona ve ahora (su team, compartida o propia).
    const view = (await listFavoriteViews(teamId, user.id, me)).find((v) => v.id === id);
    return view ? `${teamPath(view.project_id)}?savedView=${encodeURIComponent(view.id)}` : null;
  }
  if (kind === 'pview') {
    const view = (await listAllListViews(me, teamId ?? '')).find((v) => v.id === id);
    return view ? personalViewHref(view) : null;
  }
  return null;
}
