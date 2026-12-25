/**
 * En qué vista abre Track para cada persona, como "Default home view" de las preferencias de Linear: el
 * resumen de teams (como siempre), My issues, el Inbox, todos los issues o el cycle en curso. Es de la persona real, no del
 * workspace. Sin imports de servidor acá arriba: las rutas y los nombres los usa también el cliente.
 */
export const TRACK_HOME_VIEWS = ['overview', 'my-issues', 'inbox', 'issues', 'cycle'] as const;
export type TrackHomeView = (typeof TRACK_HOME_VIEWS)[number];

export const DEFAULT_TRACK_HOME_VIEW: TrackHomeView = 'overview';

/** El resumen de teams tiene su propia dirección, así se llega aunque Track abra en otra vista. */
export const TRACK_OVERVIEW_PATH = '/app/track/overview';

const PATHS: Record<Exclude<TrackHomeView, 'overview'>, string> = {
  'my-issues': '/app/track/my-tasks',
  inbox: '/app/track/inbox',
  issues: '/app/track/issues',
  // Sin un cycle en curso en ningún team, la lista de cycles.
  cycle: '/app/track/cycles',
};

/** El cycle en curso que abre la vista "cycle": el primero de la lista de teams (por nombre) que tenga uno. */
export function currentCyclePath(teams: Array<{ cycle_id: string | null }>): string {
  const id = teams.find((p) => p.cycle_id)?.cycle_id;
  return id ? `/app/track/cycles/${encodeURIComponent(id)}` : PATHS.cycle;
}

export function parseTrackHomeView(value: unknown): TrackHomeView {
  return (TRACK_HOME_VIEWS as readonly unknown[]).includes(value) ? (value as TrackHomeView) : DEFAULT_TRACK_HOME_VIEW;
}

/** Adónde lleva /app/track para esa preferencia; null = se queda en el resumen. */
export function trackHomePath(view: TrackHomeView): string | null {
  return view === 'overview' ? null : PATHS[view];
}
