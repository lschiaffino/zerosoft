/**
 * En qué vista abre Track para cada persona, como "Default home view" de las preferencias de Linear: el
 * resumen de teams (como siempre), My issues, el Inbox o todos los issues. Es de la persona real, no del
 * workspace. Sin imports de servidor acá arriba: las rutas y los nombres los usa también el cliente.
 */
export const TRACK_HOME_VIEWS = ['overview', 'my-issues', 'inbox', 'issues'] as const;
export type TrackHomeView = (typeof TRACK_HOME_VIEWS)[number];

export const DEFAULT_TRACK_HOME_VIEW: TrackHomeView = 'overview';

/** El resumen de teams tiene su propia dirección, así se llega aunque Track abra en otra vista. */
export const TRACK_OVERVIEW_PATH = '/app/track/overview';

const PATHS: Record<Exclude<TrackHomeView, 'overview'>, string> = {
  'my-issues': '/app/track/my-tasks',
  inbox: '/app/track/inbox',
  issues: '/app/track/issues',
};

export function parseTrackHomeView(value: unknown): TrackHomeView {
  return (TRACK_HOME_VIEWS as readonly unknown[]).includes(value) ? (value as TrackHomeView) : DEFAULT_TRACK_HOME_VIEW;
}

/** Adónde lleva /app/track para esa preferencia; null = se queda en el resumen. */
export function trackHomePath(view: TrackHomeView): string | null {
  return view === 'overview' ? null : PATHS[view];
}
