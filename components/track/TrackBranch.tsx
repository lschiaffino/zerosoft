'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, usePathname } from '@/i18n/navigation';
import type { TrackProjectRow } from '@/lib/schema/types';
import Icon from '@/components/app/icons';
import PrivateMark from './PrivateMark';
import { useShellBranch } from '@/components/app/useShellBranch';
import TrackIcon, { type TrackIconName } from './TrackIcon';
import { StatusDot } from './glyphs';
import { isTeamPath, projectPath, teamPath } from '@/lib/track-routes';
import { setTopbarLabel } from '@/components/app/AppTopbar';
import { TRACK_ISSUES_CHANGED, TRACK_VIEWS_CHANGED } from './trackEvents';
import { fetchAllTrackTeams } from './fetchAllTeams';
import { applyFavoriteOrder, moveFavorite } from '@/lib/track-favorite-order';

export { TRACK_ISSUES_CHANGED, TRACK_VIEWS_CHANGED };

type ProjectItem = Pick<TrackProjectRow, 'id' | 'name' | 'slug' | 'icon' | 'status' | 'visibility' | 'triage_enabled'> & { triage_count?: number };
type FavoriteView = { id: string; name: string; project_id: string; project_name?: string };
type PersonalView = { id: string; name: string; listKey: string };

/** Página de una vista personal según su lista (Mis issues, Issues o la pestaña de un project). */
function personalViewHref(v: PersonalView): string | null {
  const q = `savedView=${encodeURIComponent(v.id)}`;
  if (v.listKey.startsWith('mine:')) {
    const tab = v.listKey.slice(5);
    return tab === 'assigned' ? `/app/track/my-tasks?${q}` : `/app/track/my-tasks?tab=${encodeURIComponent(tab)}&${q}`;
  }
  if (v.listKey === 'workspace-issues') return `/app/track/issues?${q}`;
  if (v.listKey.startsWith('plan:')) return `${projectPath(v.listKey.slice(5))}?tab=issues&${q}`;
  return null;
}

type BranchPlan = { id: string; name: string; icon: string | null; teams: Array<{ id: string }> };
type FavoriteIssue = { id: string; identifier: string; title: string; status_color: string | null; status_category: string | null };
/** Project, initiative, cycle o label con estrella (lib/track-entity-favorites). */
type FavoriteEntity = { kind: 'plan' | 'initiative' | 'cycle' | 'label'; id: string; name: string; icon: string | null; team_name?: string; color?: string };

/** Una fila de Favoritos (issue, project, initiative, cycle o vista) ya lista para el sidebar. */
type FavItem = { key: string; id: string; href: string; active: boolean; label: string; title?: string; testid: string; icon: ReactNode };

function sortFavorites(items: FavItem[], order: string[]): FavItem[] {
  const byKey = new Map(items.map((f) => [f.key, f]));
  return applyFavoriteOrder(
    items.map((f) => f.key),
    order,
  ).map((k) => byKey.get(k)!);
}

function favoriteHref(f: FavoriteEntity): string {
  if (f.kind === 'plan') return projectPath(f.id);
  if (f.kind === 'label') return `/app/track/labels/${encodeURIComponent(f.id)}`;
  return `/app/track/${f.kind === 'cycle' ? 'cycles' : 'initiatives'}/${encodeURIComponent(f.id)}`;
}


const EXPANDED_KEY = 'zs:track-branch-open';


/**
 * Sidebar de Track como el de Linear: favoritos arriba (issues, projects,
 * initiatives, cycles y vistas, en el orden que la persona elige arrastrando
 * o con Alt+↑/↓) y "Your teams"
 * con cada team desplegable en Issues, Cycles, Projects y Views. Se recarga
 * al navegar y cuando una vista cambia (favorita, renombrada, borrada).
 */
export default function TrackBranch() {
  const t = useTranslations('track.branch');
  const tv = useTranslations('track.ux.views');
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const slot = useShellBranch();
  const [projects, setProjects] = useState<ProjectItem[] | null>(null);
  // El primer pedido de teams falló: "Your teams" lo dice y deja reintentar (antes quedaba vacío).
  const [failed, setFailed] = useState(false);
  const [favorites, setFavorites] = useState<FavoriteView[]>([]);
  const [favoriteIssues, setFavoriteIssues] = useState<FavoriteIssue[]>([]);
  const [favoriteEntities, setFavoriteEntities] = useState<FavoriteEntity[]>([]);
  // Projects activos de cada team: se abren bajo "Projects" y reciben issues arrastrados.
  const [plans, setPlans] = useState<BranchPlan[]>([]);
  const [personalViews, setPersonalViews] = useState<PersonalView[]>([]);
  // Orden de Favoritos elegido arrastrando (claves `<tipo>:<id>`, lib/track-favorite-order).
  const [favOrder, setFavOrder] = useState<string[]>([]);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [favStatus, setFavStatus] = useState('');
  const [tick, setTick] = useState(0);
  // En la página de un issue se marca su team (el issue deja su team en data-track-project-id).
  const [contextTeam, setContextTeam] = useState<string | null>(null);
  const [contextIssue, setContextIssue] = useState<string | null>(null);
  useEffect(() => {
    if (!pathname.startsWith('/app/track/issue')) {
      setContextTeam(null);
      setContextIssue(null);
      return;
    }
    let tries = 0;
    let timer = 0;
    const look = () => {
      const el = document.querySelector<HTMLElement>('.track-detail[data-track-project-id]');
      const id = el?.dataset.trackProjectId ?? null;
      setContextIssue(el?.dataset.trackIssueId ?? null);
      if (id) setContextTeam(id);
      else if (++tries < 30) timer = window.setTimeout(look, 150);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [pathname]);
  // En la vista de un cycle se marca "Cycles" de su team (la página deja el team en data-track-project-id).
  const [cycleTeam, setCycleTeam] = useState<string | null>(null);
  useEffect(() => {
    if (!pathname.startsWith('/app/track/cycles/')) {
      setCycleTeam(null);
      return;
    }
    let tries = 0;
    let timer = 0;
    const look = () => {
      const id = document.querySelector<HTMLElement>('.tp-cycle[data-track-project-id]')?.dataset.trackProjectId ?? null;
      if (id) setCycleTeam(id);
      else if (++tries < 30) timer = window.setTimeout(look, 150);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [pathname]);
  // Teams abiertos o cerrados a mano (el del team actual arranca abierto).
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(EXPANDED_KEY);
      if (raw) setExpanded(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      // Sin storage: todos cerrados salvo el actual.
    }
  }, []);
  const toggle = (id: string, open: boolean) =>
    setExpanded((prev) => {
      const next = { ...prev, [id]: open };
      try {
        window.localStorage.setItem(EXPANDED_KEY, JSON.stringify(next));
      } catch {
        // Solo comodidad.
      }
      return next;
    });

  useEffect(() => {
    const onChange = () => setTick((n) => n + 1);
    window.addEventListener(TRACK_VIEWS_CHANGED, onChange);
    window.addEventListener(TRACK_ISSUES_CHANGED, onChange);
    return () => {
      window.removeEventListener(TRACK_VIEWS_CHANGED, onChange);
      window.removeEventListener(TRACK_ISSUES_CHANGED, onChange);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const active = (rows: ProjectItem[]) => rows.filter((p) => p.status === 'active');
    // Cada página se muestra al llegar: con muchos teams no se espera a la última.
    fetchAllTrackTeams<ProjectItem>(undefined, (soFar) => {
      if (alive) setProjects(active(soFar));
    })
      .then((rows) => {
        if (!alive) return;
        if (rows) {
          setProjects(active(rows));
          setFailed(false);
        } else setFailed(true);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    fetch('/api/track/views/favorites')
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: FavoriteView[] }>) : null))
      .then((d) => {
        if (alive && d) setFavorites(d.rows);
      })
      .catch(() => null);
    fetch('/api/track/list-views?all=1')
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: PersonalView[] }>) : null))
      .then((d) => {
        if (alive && d) setPersonalViews(d.rows);
      })
      .catch(() => null);
    fetch('/api/track/plans?status=planned,in_progress')
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: BranchPlan[] }>) : null))
      .then((d) => {
        if (alive && d) setPlans(d.rows);
      })
      .catch(() => null);
    fetch('/api/track/issues/favorites')
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: FavoriteIssue[] }>) : null))
      .then((d) => {
        if (alive && d) setFavoriteIssues(d.rows);
      })
      .catch(() => null);
    fetch('/api/track/favorites')
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: FavoriteEntity[]; order?: string[] }>) : null))
      .then((d) => {
        if (!alive || !d) return;
        setFavoriteEntities(d.rows);
        setFavOrder(d.order ?? []);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [pathname, tick]);

  // El topbar dice el nombre del team (no "Teams" ni "Issues") en su página y en sus issues.
  const currentTeam = projects?.find((p) => isTeamPath(pathname, p) || contextTeam === p.id) ?? null;
  const currentTeamName = currentTeam?.name ?? null;
  useEffect(() => {
    if (currentTeamName) setTopbarLabel(pathname, currentTeamName);
  }, [pathname, currentTeamName]);

  if (!slot) return null;
  if (!projects) {
    // Cargando o con error: el título "Your teams" del sidebar no queda solo.
    return createPortal(
      <nav className="docs-branch track-branch" aria-label={t('label')} aria-busy={!failed} data-testid="track-branch">
        {failed ? (
          <div className="docs-sidebar-empty track-branch-error" role="alert" data-testid="track-branch-error">
            <p>{t('error')}</p>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setFailed(false);
                setTick((n) => n + 1);
              }}
              data-testid="track-branch-retry"
            >
              {t('retry')}
            </button>
          </div>
        ) : (
          <ul className="docs-tree track-branch-loading" role="list" aria-label={t('loading')} data-testid="track-branch-loading">
            {[0, 1, 2].map((i) => (
              <li key={i} className="docs-tree-row" aria-hidden="true">
                <span className="ui-skeleton ui-skeleton-text track-branch-skeleton" />
              </li>
            ))}
          </ul>
        )}
      </nav>,
      slot,
    );
  }
  const currentView = searchParams.get('savedView');
  const favItems = sortFavorites(
    [
      ...favoriteIssues.map((i): FavItem => {
        const active = contextIssue === i.id;
        return {
          key: `issue:${i.id}`,
          id: i.id,
          href: `/app/track/issues/${i.id}`,
          active,
          label: i.title || i.identifier,
          title: `${i.identifier} ${i.title}`,
          testid: 'track-branch-favorite-issue',
          icon: <StatusDot color={i.status_color} category={i.status_category} />,
        };
      }),
      ...favoriteEntities.map((f): FavItem => {
        const href = favoriteHref(f);
        // Un cycle lleva su team: "Cycle 12" solo no dice de cuál es.
        const name = f.team_name ? `${f.team_name} · ${f.name}` : f.name;
        return {
          key: `${f.kind}:${f.id}`,
          id: f.id,
          href,
          active: pathname === href,
          label: name,
          title: name,
          testid: `track-branch-favorite-${f.kind}`,
          icon: f.kind === 'label' ? (
            <span className="track-label-dot" style={{ background: f.color }} />
          ) : f.icon ? (
            f.icon
          ) : f.kind === 'initiative' ? (
            <Icon name="initiatives" size={13} />
          ) : (
            <TrackIcon name={f.kind === 'cycle' ? 'cycle' : 'plans'} size={13} />
          ),
        };
      }),
      ...personalViews.flatMap((v): FavItem[] => {
        const href = personalViewHref(v);
        if (!href) return [];
        return [
          {
            key: `pview:${v.id}`,
            id: v.id,
            href,
            active: currentView === v.id,
            label: v.name,
            testid: 'track-branch-personal-view',
            icon: <TrackIcon name="views" size={13} />,
          },
        ];
      }),
      ...favorites.map(
        (v): FavItem => ({
          key: `view:${v.id}`,
          id: v.id,
          href: `${teamPath(v.project_id)}?savedView=${v.id}`,
          active: currentView === v.id,
          label: v.name,
          title: v.project_name ? `${v.project_name} · ${v.name}` : v.name,
          testid: 'track-branch-favorite-view',
          icon: <TrackIcon name="star" size={13} />,
        }),
      ),
    ],
    favOrder,
  );
  const moveFav = (key: string, target: string) => {
    const keys = favItems.map((f) => f.key);
    const next = moveFavorite(keys, key, target);
    if (next === keys) return;
    // Optimista: el sidebar cambia ya; el servidor guarda la lista entera.
    setFavOrder((prev) => [...next, ...prev.filter((k) => !next.includes(k))]);
    const moved = favItems.find((f) => f.key === key);
    setFavStatus(t('favoriteMoved', { name: moved?.label ?? '', position: next.indexOf(key) + 1, total: next.length }));
    // Las claves guardadas que no se ven acá (otro workspace) quedan al final, sin perderse.
    const rest = favOrder.filter((k) => !next.includes(k));
    void fetch('/api/track/favorites', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ order: [...next, ...rest].slice(0, 250) }),
    })
      .then((r) => {
        // Si no se guardó, vuelve el orden del servidor.
        if (!r.ok) setTick((n) => n + 1);
      })
      .catch(() => setTick((n) => n + 1));
  };
  return createPortal(
    <nav className="docs-branch track-branch" aria-label={t('label')} data-testid="track-branch">
      {(favorites.length > 0 || favoriteIssues.length > 0 || favoriteEntities.length > 0 || personalViews.length > 0) && (
        <>
          <p className="track-branch-section">{tv('favorites')}</p>
          <ul className="docs-tree" role="list" data-testid="track-branch-favorites" aria-describedby="track-branch-fav-hint">
            {favItems.map((f, index) => (
              <li
                key={f.key}
                className={[
                  'docs-tree-row track-branch-fav',
                  f.active ? 'active' : '',
                  dragKey === f.key ? 'is-dragging' : '',
                  // La línea marca dónde cae: arriba si sube, abajo si baja.
                  overKey === f.key && dragKey && dragKey !== f.key
                    ? favItems.findIndex((x) => x.key === dragKey) > index
                      ? 'is-drop-before'
                      : 'is-drop-after'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                data-fav-key={f.key}
                data-testid="track-branch-fav-row"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', f.label);
                  e.dataTransfer.effectAllowed = 'move';
                  setDragKey(f.key);
                }}
                onDragOver={(e) => {
                  if (!dragKey) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setOverKey(f.key);
                }}
                onDrop={(e) => {
                  if (!dragKey) return;
                  e.preventDefault();
                  moveFav(dragKey, f.key);
                  setDragKey(null);
                  setOverKey(null);
                }}
                onDragEnd={() => {
                  setDragKey(null);
                  setOverKey(null);
                }}
              >
                <span className="docs-tree-chevron-spacer" aria-hidden="true" />
                <Link
                  href={f.href}
                  className="docs-tree-link"
                  draggable={false}
                  aria-current={f.active ? 'page' : undefined}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  title={f.title}
                  data-testid={f.testid}
                  data-id={f.id}
                  onKeyDown={(e) => {
                    // Alt+↑/↓ mueve el favorito (alternativa de teclado al arrastre).
                    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                    e.preventDefault();
                    const i = favItems.findIndex((x) => x.key === f.key);
                    const target = favItems[i + (e.key === 'ArrowUp' ? -1 : 1)];
                    if (!target) return;
                    moveFav(f.key, target.key);
                    // La fila se vuelve a montar en su lugar nuevo: el foco la sigue.
                    window.requestAnimationFrame(() =>
                      document.querySelector<HTMLElement>(`[data-fav-key="${CSS.escape(f.key)}"] .docs-tree-link`)?.focus(),
                    );
                  }}
                >
                  <span className="docs-tree-icon" aria-hidden="true">
                    {f.icon}
                  </span>
                  <span className="docs-tree-title">{f.label}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p id="track-branch-fav-hint" className="sr-only">
            {t('favoritesHint')}
          </p>
          <p className="sr-only" role="status" aria-live="polite" data-testid="track-branch-fav-status">
            {favStatus}
          </p>
        </>
      )}
      {projects.length === 0 ? (
        <p className="docs-sidebar-empty">{t('empty')}</p>
      ) : (
        <ul className="docs-tree" role="list" data-testid="track-branch-teams">
          {projects.map((p) => {
            const href = teamPath(p);
            const onTeamPage = isTeamPath(pathname, p);
            const here = onTeamPage || contextTeam === p.id;
            const team = searchParams.get('team');
            const open = expanded[p.id] ?? (here || cycleTeam === p.id || ((team === p.id || team?.toLowerCase() === p.slug.toLowerCase()) && (pathname.startsWith('/app/track/cycles') || pathname === '/app/track/projects')));
            const tab = searchParams.get('tab');
            const triageCount = p.triage_count ?? 0;
            const children: Array<{ key: string; href: string; active: boolean; icon: TrackIconName; count?: number }> = [
              { key: 'issues', href, active: here && !currentView && searchParams.get('views') !== '1' && !(onTeamPage && tab === 'triage'), icon: 'tasks' },
              ...(p.triage_enabled || triageCount > 0
                ? [{ key: 'triage', href: `${href}?tab=triage`, active: onTeamPage && tab === 'triage', icon: 'inbox' as TrackIconName, count: triageCount }]
                : []),
              {
                key: 'cycles',
                // URL con la clave del team (como Linear); ?team=<id> sigue andando.
                href: `/app/track/cycles?team=${encodeURIComponent(p.slug.toUpperCase())}`,
                active: cycleTeam === p.id || (pathname.startsWith('/app/track/cycles') && (team === p.id || team?.toLowerCase() === p.slug.toLowerCase())),
                icon: 'cycle',
              },
              { key: 'projects', href: `/app/track/projects?team=${encodeURIComponent(p.id)}`, active: pathname === '/app/track/projects' && team === p.id, icon: 'plans' },
              { key: 'views', href: `${href}?views=1`, active: onTeamPage && searchParams.get('views') === '1', icon: 'views' },
            ];
            return (
              <li key={p.id} className="track-branch-team">
                <div
                  className={`docs-tree-row${here && !open ? ' active' : ''}`}
                  data-track-drop={`team:${p.id}`}
                  data-track-drop-name={p.name}
                  data-testid="track-branch-team"
                  data-team-id={p.id}
                >
                  <button
                    type="button"
                    className={`docs-tree-chevron${open ? ' open' : ''}`}
                    onClick={() => toggle(p.id, !open)}
                    aria-label={`${open ? t('collapse') : t('expand')}: ${p.name}`}
                    aria-expanded={open}
                    data-testid="track-branch-team-toggle"
                  >
                    <Icon name="chevronRight" size={12} />
                  </button>
                  <Link
                    href={href}
                    className="docs-tree-link"
                    // El team abierto queda marcado (la fila de Issues se resalta abajo).
                    // El team abierto queda marcado (y abajo, su Issues o Triage).
                    aria-current={here && !currentView ? 'page' : undefined}
                    onClick={() => toggle(p.id, true)}
                  >
                    <span className="docs-tree-icon" aria-hidden="true">
                      {p.icon ? p.icon : <Icon name="lists" size={14} />}
                    </span>
                    <span className="docs-tree-title">{p.name}</span>
                    {p.visibility === 'private' ? <PrivateMark label={t('private')} /> : null}
                  </Link>
                </div>
                {open && (
                  <ul className="docs-tree track-branch-children" role="list">
                    {children.map((c) => (
                      <li key={c.key} className={`docs-tree-row track-branch-child${c.active ? ' active' : ''}`}>
                        <span className="docs-tree-chevron-spacer" aria-hidden="true" />
                        <Link
                          href={c.href}
                          className="docs-tree-link"
                          aria-current={c.active ? 'page' : undefined}
                          data-testid={`track-branch-${c.key}`}
                        >
                          <span className="docs-tree-icon" aria-hidden="true">
                            <TrackIcon name={c.icon} size={13} />
                          </span>
                          <span className="docs-tree-title">{t(c.key)}</span>
                          {c.count ? <span className="track-branch-count data">{c.count}</span> : null}
                        </Link>
                      </li>
                    ))}
                    {plans
                      .filter((pl) => pl.teams.some((tm) => tm.id === p.id))
                      .slice(0, 6)
                      .map((pl) => (
                        <li
                          key={pl.id}
                          className={`docs-tree-row track-branch-child track-branch-plan${pathname === projectPath(pl.id) ? ' active' : ''}`}
                          data-track-drop={`plan:${pl.id}`}
                          data-track-drop-name={pl.name}
                        >
                          <span className="docs-tree-chevron-spacer" aria-hidden="true" />
                          <Link href={projectPath(pl.id)} className="docs-tree-link" data-testid="track-branch-plan">
                            <span className="docs-tree-icon" aria-hidden="true">
                              {pl.icon ? pl.icon : <TrackIcon name="plans" size={13} />}
                            </span>
                            <span className="docs-tree-title">{pl.name}</span>
                          </Link>
                        </li>
                      ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </nav>,
    slot,
  );
}
