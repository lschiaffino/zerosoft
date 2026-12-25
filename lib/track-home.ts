/**
 * En qué vista abre Track para cada persona, como "Default home view" de las preferencias de Linear: el
 * resumen de teams (como siempre), My issues, el Inbox, todos los issues, el cycle en curso de un team o una
 * vista favorita. Es de la persona real, no del workspace. Sin imports de servidor acá arriba: las rutas y
 * los nombres los usa también el cliente.
 *
 * Las dos últimas llevan un destino (`target`): el id del team, o la clave del favorito (`view:<id>` para una
 * vista de un team con estrella, `pview:<id>` para una vista personal), las mismas claves del sidebar
 * (lib/track-favorite-order.ts). Adónde llevan se resuelve al entrar (lib/track-home-resolve.ts): si el team
 * o la vista ya no están a la vista de la persona, Track abre en el resumen.
 */
export const TRACK_HOME_VIEWS = ['overview', 'my-issues', 'inbox', 'issues', 'current-cycle', 'favorite'] as const;
export type TrackHomeView = (typeof TRACK_HOME_VIEWS)[number];
/** Las que no necesitan destino. */
export type TrackFixedHomeView = Exclude<TrackHomeView, 'current-cycle' | 'favorite'>;

export const DEFAULT_TRACK_HOME_VIEW: TrackHomeView = 'overview';

export interface TrackHome {
  view: TrackHomeView;
  /** Team (current-cycle) o clave del favorito (favorite); null en las demás. */
  target: string | null;
}

export const DEFAULT_TRACK_HOME: TrackHome = { view: DEFAULT_TRACK_HOME_VIEW, target: null };

/** El resumen de teams tiene su propia dirección, así se llega aunque Track abra en otra vista. */
export const TRACK_OVERVIEW_PATH = '/app/track/overview';

const PATHS: Record<Exclude<TrackFixedHomeView, 'overview'>, string> = {
  'my-issues': '/app/track/my-tasks',
  inbox: '/app/track/inbox',
  issues: '/app/track/issues',
};

const TEAM_TARGET_RE = /^[\w-]{1,64}$/;
/** Solo vistas: un issue, un project o un label con estrella no son una vista de inicio. */
export const HOME_FAVORITE_KEY_RE = /^(view|pview):[\w.:-]{1,120}$/;

export function parseTrackHomeView(value: unknown): TrackHomeView {
  return (TRACK_HOME_VIEWS as readonly unknown[]).includes(value) ? (value as TrackHomeView) : DEFAULT_TRACK_HOME_VIEW;
}

/** ¿Es un destino válido para esa vista? Las fijas no llevan ninguno. */
export function isTrackHomeTarget(view: TrackHomeView, target: unknown): boolean {
  if (view === 'current-cycle') return typeof target === 'string' && TEAM_TARGET_RE.test(target);
  if (view === 'favorite') return typeof target === 'string' && HOME_FAVORITE_KEY_RE.test(target);
  return target === null || target === undefined || target === '';
}

/** Lo guardado, saneado: una vista con destino sin un destino válido vuelve al resumen. */
export function parseTrackHome(view: unknown, target: unknown): TrackHome {
  const v = parseTrackHomeView(view);
  if (v !== 'current-cycle' && v !== 'favorite') return { view: v, target: null };
  return isTrackHomeTarget(v, target) ? { view: v, target: target as string } : { ...DEFAULT_TRACK_HOME };
}

/** Adónde lleva /app/track para una vista fija; null = el resumen, o una que se resuelve en el servidor. */
export function trackHomePath(view: TrackHomeView): string | null {
  return view === 'overview' || view === 'current-cycle' || view === 'favorite' ? null : PATHS[view];
}

/** El valor de una opción del selector de Ajustes: la vista sola, o "vista|destino". */
export function trackHomeValue(home: TrackHome): string {
  return home.target ? `${home.view}|${home.target}` : home.view;
}

export function parseTrackHomeValue(value: string): TrackHome {
  const at = value.indexOf('|');
  return at < 0 ? parseTrackHome(value, null) : parseTrackHome(value.slice(0, at), value.slice(at + 1));
}
