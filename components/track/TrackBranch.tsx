'use client';

import { useEffect, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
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
import { isTeamPath, personalViewHref, projectPath, teamPath } from '@/lib/track-routes';
import { setCurrentTrackTeam } from '@/lib/track-current-team';
import { setTopbarLabel } from '@/components/app/AppTopbar';
import { TRACK_FAVORITES_SLOT } from '@/components/app/sidebar-nav';
import { TRACK_ISSUES_CHANGED, TRACK_VIEWS_CHANGED } from './trackEvents';
import { fetchAllTrackTeams } from './fetchAllTeams';
import { FAVORITE_ORDER_MAX } from '@/lib/track-favorite-order';
import {
  createFolder,
  deleteFolder,
  folderKey,
  FOLDER_MAX,
  FOLDER_NAME_MAX,
  isFolderKey,
  layoutFavorites,
  moveToFolder,
  newFolderId,
  placeFavorite,
  renameFolder,
  stepFavorite,
  type FavoriteFolder,
  type FavoriteNode,
  type FavoriteState,
} from '@/lib/track-favorite-folders';
import { ContextMenu, type ContextMenuAnchor, type ContextMenuItem } from '@/components/ui/ContextMenu';
import { isMenuKey } from '@/lib/context-menu';

export { TRACK_ISSUES_CHANGED, TRACK_VIEWS_CHANGED };

type ProjectItem = Pick<TrackProjectRow, 'id' | 'name' | 'slug' | 'icon' | 'status' | 'visibility' | 'triage_enabled'> & { triage_count?: number };
type FavoriteView = { id: string; name: string; project_id: string; project_name?: string };
type PersonalView = { id: string; name: string; listKey: string };

type BranchPlan = { id: string; name: string; icon: string | null; teams: Array<{ id: string }> };
type FavoriteIssue = { id: string; identifier: string; title: string; status_color: string | null; status_category: string | null };
/** Project, initiative, cycle o label con estrella (lib/track-entity-favorites). */
type FavoriteEntity = { kind: 'plan' | 'initiative' | 'cycle' | 'label' | 'doc'; id: string; name: string; icon: string | null; team_name?: string; color?: string };

/** Una fila de Favoritos (issue, project, initiative, cycle o vista) ya lista para el sidebar. */
type FavItem = { key: string; id: string; href: string; active: boolean; label: string; title?: string; testid: string; icon: ReactNode };
type FolderNode = Extract<FavoriteNode, { type: 'folder' }>;

function favoriteHref(f: FavoriteEntity): string {
  if (f.kind === 'plan') return projectPath(f.id);
  if (f.kind === 'label') return `/app/track/labels/${encodeURIComponent(f.id)}`;
  // Un documento es una página de Docs: se abre en Docs, como desde su project.
  if (f.kind === 'doc') return `/app/docs/${encodeURIComponent(f.id)}`;
  return `/app/track/${f.kind === 'cycle' ? 'cycles' : 'initiatives'}/${encodeURIComponent(f.id)}`;
}


const EXPANDED_KEY = 'zs:track-branch-open';
/** Carpetas de Favoritos plegadas (por navegador, como los teams). */
const FOLDERS_CLOSED_KEY = 'zs:track-fav-folders-closed';


/**
 * Sidebar de Track como el de Linear: favoritos arriba (issues, projects,
 * initiatives, cycles y vistas, en el orden que la persona elige arrastrando
 * o con Alt+↑/↓, y en carpetas que se pliegan) y "Your teams"
 * con cada team desplegable en Issues, Cycles, Projects y Views. Se recarga
 * al navegar y cuando una vista cambia (favorita, renombrada, borrada).
 */
export default function TrackBranch() {
  const t = useTranslations('track.branch');
  const tv = useTranslations('track.ux.views');
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const slot = useShellBranch();
  const favSlot = useShellBranch(TRACK_FAVORITES_SLOT);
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
  // Carpetas de Favoritos (lib/track-favorite-folders), plegadas, la que se renombra y el menú abierto.
  const [favFolders, setFavFolders] = useState<FavoriteFolder[]>([]);
  const [closedFolders, setClosedFolders] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [favMenu, setFavMenu] = useState<{ key: string; anchor: ContextMenuAnchor; items: ContextMenuItem[] } | null>(null);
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
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FOLDERS_CLOSED_KEY);
      if (raw) setClosedFolders(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      // Sin storage: todas abiertas.
    }
  }, []);
  const toggleFolder = (id: string, open: boolean) =>
    setClosedFolders((prev) => {
      const next = { ...prev };
      if (open) delete next[id];
      else next[id] = true;
      try {
        window.localStorage.setItem(FOLDERS_CLOSED_KEY, JSON.stringify(next));
      } catch {
        // Solo comodidad.
      }
      return next;
    });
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
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: FavoriteEntity[]; order?: string[]; folders?: FavoriteFolder[] }>) : null))
      .then((d) => {
        if (!alive || !d) return;
        setFavoriteEntities(d.rows);
        setFavOrder(d.order ?? []);
        setFavFolders(d.folders ?? []);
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
  // ⌘K ofrece lo del team abierto ("Borrados hace poco"). Sale de la lista que el servidor le dio a esta
  // persona, así que un team que no ve nunca se publica.
  const currentTeamId = currentTeam?.id ?? null;
  const currentTeamHref = currentTeam ? teamPath(currentTeam) : null;
  useEffect(() => {
    setCurrentTrackTeam(currentTeamId && currentTeamName && currentTeamHref ? { id: currentTeamId, name: currentTeamName, href: currentTeamHref } : null);
  }, [currentTeamId, currentTeamName, currentTeamHref]);
  useEffect(() => () => setCurrentTrackTeam(null), []);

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
  const favItems: FavItem[] = [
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
      // Un documento sin título se llama como en Docs.
      const base = f.kind === 'doc' && !f.name.trim() ? t('untitledDoc') : f.name;
      const name = f.team_name ? `${f.team_name} · ${base}` : base;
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
        ) : f.kind === 'doc' ? (
          <TrackIcon name="doc" size={13} />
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
  ];
  const byKey = new Map(favItems.map((f) => [f.key, f]));
  const visibleKeys = favItems.map((f) => f.key);
  const favState: FavoriteState = { order: favOrder, folders: favFolders };
  const nodes = layoutFavorites(visibleKeys, favState);
  // Filas en el orden en que se ven (las de una carpeta plegada no): para saber si la línea va arriba o abajo.
  const shown = nodes.flatMap((n) => (n.type === 'item' ? [n.key] : [folderKey(n.id), ...(closedFolders[n.id] ? [] : n.keys)]));
  const folderOf = (key: string) => nodes.find((n): n is FolderNode => n.type === 'folder' && n.keys.includes(key)) ?? null;
  const nameOf = (key: string) => (isFolderKey(key) ? (favFolders.find((f) => folderKey(f.id) === key)?.name ?? '') : (byKey.get(key)?.label ?? ''));
  const focusRow = (key: string) =>
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-fav-key="${CSS.escape(key)}"] [data-fav-focus]`)?.focus());

  /** Optimista: el sidebar cambia ya; el servidor guarda el orden y las carpetas enteros. */
  const commit = (next: FavoriteState, status: string) => {
    if (next === favState) return;
    setFavOrder(next.order);
    setFavFolders(next.folders);
    setFavStatus(status);
    void fetch('/api/track/favorites', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ order: next.order.slice(0, FAVORITE_ORDER_MAX), folders: next.folders }),
    })
      .then((r) => {
        // Si no se guardó, vuelve lo del servidor.
        if (!r.ok) setTick((n) => n + 1);
      })
      .catch(() => setTick((n) => n + 1));
  };
  /** Aviso para lectores de pantalla después de mover algo: el lugar entre los de su nivel. */
  const movedStatus = (next: FavoriteState, key: string) => {
    const layout = layoutFavorites(visibleKeys, next);
    const folder = layout.find((n): n is FolderNode => n.type === 'folder' && n.keys.includes(key));
    if (folder) return t('movedToFolder', { name: nameOf(key), folder: folder.name, position: folder.keys.indexOf(key) + 1, total: folder.keys.length });
    const top = layout.map((n) => (n.type === 'item' ? n.key : folderKey(n.id)));
    return t('favoriteMoved', { name: nameOf(key), position: top.indexOf(key) + 1, total: top.length });
  };
  const dropOn = (key: string, target: string) => {
    const next = placeFavorite(visibleKeys, favState, key, target);
    commit(next, movedStatus(next, key));
    // Soltar un favorito sobre una carpeta plegada la abre: se ve adónde fue.
    if (next !== favState && isFolderKey(target) && !isFolderKey(key)) toggleFolder(target.slice('folder:'.length), true);
  };
  const step = (key: string, delta: -1 | 1) => {
    const next = stepFavorite(visibleKeys, favState, key, delta);
    if (next === favState) return;
    commit(next, movedStatus(next, key));
    // La fila se vuelve a montar en su lugar nuevo: el foco la sigue.
    focusRow(key);
  };
  const newFolder = (key?: string) => {
    const id = newFolderId();
    const name = t('folderDefaultName');
    const next = createFolder(visibleKeys, favState, id, name, key);
    if (!next) return;
    commit(next, t('folderCreated', { name }));
    // Como Linear: la carpeta nueva queda con el nombre listo para cambiar.
    setRenaming(id);
  };
  const removeFolder = (f: { id: string; name: string }) => {
    commit(deleteFolder(visibleKeys, favState, f.id), t('folderDeleted', { name: f.name }));
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="track-branch-new-folder"]')?.focus());
  };
  const saveRename = (id: string, value: string) => {
    setRenaming(null);
    const next = renameFolder(favState, id, value);
    const name = next.folders.find((f) => f.id === id)?.name;
    if (name && name !== favFolders.find((f) => f.id === id)?.name) commit(next, t('folderRenamed', { name }));
    focusRow(folderKey(id));
  };

  const itemMenu = (key: string): ContextMenuItem[] => {
    const inside = folderOf(key);
    const targets = favFolders.filter((f) => f.id !== inside?.id);
    const canCreate = favFolders.length < FOLDER_MAX;
    return [
      ...(targets.length > 0 || canCreate
        ? [
            {
              key: 'move',
              label: t('moveToFolder'),
              icon: <Icon name="folder" size={14} />,
              submenu: [
                ...targets.map(
                  (f): ContextMenuItem => ({
                    key: `folder-${f.id}`,
                    label: f.name,
                    onSelect: () => {
                      const next = moveToFolder(visibleKeys, favState, key, f.id);
                      commit(next, movedStatus(next, key));
                      focusRow(key);
                    },
                  }),
                ),
                ...(canCreate
                  ? [{ key: 'new-folder', label: t('newFolder'), icon: <TrackIcon name="plus" size={14} />, divider: targets.length > 0, onSelect: () => newFolder(key) }]
                  : []),
              ],
            },
          ]
        : []),
      ...(inside
        ? [
            {
              key: 'out',
              label: t('removeFromFolder'),
              onSelect: () => {
                commit(moveToFolder(visibleKeys, favState, key, null), t('removedFromFolder', { name: nameOf(key), folder: inside.name }));
                focusRow(key);
              },
            },
          ]
        : []),
    ];
  };
  const folderMenu = (f: { id: string; name: string }): ContextMenuItem[] => [
    { key: 'rename', label: t('renameFolder'), icon: <TrackIcon name="pencil" size={14} />, onSelect: () => setRenaming(f.id) },
    { key: 'delete', label: t('deleteFolder'), icon: <TrackIcon name="close" size={14} />, danger: true, onSelect: () => removeFolder(f) },
  ];
  /** Menú de la fila: el botón ⋯, clic derecho o la tecla de menú (Shift+F10). */
  const openMenu = (key: string, at: { x: number; y: number }, back: HTMLElement | null) => {
    const folder = isFolderKey(key) ? favFolders.find((f) => folderKey(f.id) === key) : null;
    const items = folder ? folderMenu(folder) : itemMenu(key);
    if (items.length === 0) return;
    const label = folder ? t('folderActions', { name: folder.name }) : t('favoriteActions', { name: nameOf(key) });
    setFavMenu({ key, anchor: { ...at, label, returnFocus: back }, items });
  };
  const rowMenuProps = (key: string) => ({
    onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('input')) return;
      e.preventDefault();
      e.stopPropagation();
      openMenu(key, { x: e.clientX, y: e.clientY }, e.currentTarget.querySelector<HTMLElement>('[data-fav-focus]'));
    },
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      if (!isMenuKey(e) || (e.target as HTMLElement).closest('input')) return;
      e.preventDefault();
      e.stopPropagation();
      const r = (e.target as HTMLElement).getBoundingClientRect();
      openMenu(key, { x: r.left + Math.min(24, r.width / 2), y: r.bottom }, e.target as HTMLElement);
    },
  });
  const moreButton = (key: string, label: string, testid: string) => (
    <span className="docs-tree-actions track-branch-fav-actions">
      <button
        type="button"
        className="docs-tree-btn"
        aria-haspopup="menu"
        aria-expanded={favMenu?.key === key}
        // El menú cierra solo (clic afuera, Esc): MenuLayerGuard no tiene que "cerrarlo" apretando el botón al abrir su submenú.
        data-layer-trigger=""
        aria-label={label}
        title={label}
        data-testid={testid}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          openMenu(key, { x: r.left, y: r.bottom + 2 }, e.currentTarget);
        }}
      >
        <TrackIcon name="more" size={14} />
      </button>
    </span>
  );

  // La línea marca dónde cae: arriba si sube, abajo si baja; un favorito sobre una carpeta, el borde (entra).
  const dropClass = (key: string) => {
    if (overKey !== key || !dragKey || dragKey === key) return '';
    if (isFolderKey(key) && !isFolderKey(dragKey)) return 'is-drop-inside';
    // De un nivel a otro (entrar a una carpeta o salir de ella) queda antes del de abajo (placeFavorite).
    if (!isFolderKey(dragKey) && folderOf(dragKey)?.id !== folderOf(key)?.id) return 'is-drop-before';
    return shown.indexOf(dragKey) > shown.indexOf(key) ? 'is-drop-before' : 'is-drop-after';
  };
  const dragProps = (key: string, label: string) => ({
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      e.stopPropagation();
      e.dataTransfer.setData('text/plain', label);
      e.dataTransfer.effectAllowed = 'move';
      setDragKey(key);
    },
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!dragKey) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      setOverKey(key);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (!dragKey) return;
      e.preventDefault();
      e.stopPropagation();
      dropOn(dragKey, key);
      setDragKey(null);
      setOverKey(null);
    },
    onDragEnd: () => {
      setDragKey(null);
      setOverKey(null);
    },
  });

  const renderItem = (key: string, nested: boolean) => {
    const f = byKey.get(key);
    if (!f) return null;
    return (
      <li
        key={f.key}
        className={['docs-tree-row track-branch-fav', nested ? 'track-branch-fav-nested' : '', f.active ? 'active' : '', dragKey === f.key ? 'is-dragging' : '', dropClass(f.key)]
          .filter(Boolean)
          .join(' ')}
        data-fav-key={f.key}
        data-testid="track-branch-fav-row"
        {...dragProps(f.key, f.label)}
        {...rowMenuProps(f.key)}
      >
        <span className="docs-tree-chevron-spacer" aria-hidden="true" />
        <Link
          href={f.href}
          className="docs-tree-link"
          draggable={false}
          aria-current={f.active ? 'page' : undefined}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Shift+F10"
          title={f.title}
          data-testid={f.testid}
          data-id={f.id}
          data-fav-focus=""
          onKeyDown={(e) => {
            // Alt+↑/↓ mueve el favorito (alternativa de teclado al arrastre), dentro de su nivel.
            if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
            e.preventDefault();
            step(f.key, e.key === 'ArrowUp' ? -1 : 1);
          }}
        >
          <span className="docs-tree-icon" aria-hidden="true">
            {f.icon}
          </span>
          <span className="docs-tree-title">{f.label}</span>
        </Link>
        {moreButton(f.key, t('favoriteActions', { name: f.label }), 'track-branch-fav-more')}
      </li>
    );
  };

  const renderFolder = (n: FolderNode) => {
    const key = folderKey(n.id);
    const open = !closedFolders[n.id];
    const childrenId = `track-fav-folder-${n.id}`;
    return (
      <li key={key} className="track-branch-folder" data-fav-key={key} data-folder-id={n.id} data-testid="track-branch-folder">
        <div
          className={['docs-tree-row track-branch-fav track-branch-folder-row', dragKey === key ? 'is-dragging' : '', dropClass(key)].filter(Boolean).join(' ')}
          {...(renaming === n.id ? {} : dragProps(key, n.name))}
          {...rowMenuProps(key)}
        >
          {renaming === n.id ? (
            <input
              className="track-branch-folder-input"
              defaultValue={n.name}
              maxLength={FOLDER_NAME_MAX}
              aria-label={t('folderName')}
              data-testid="track-branch-folder-name-input"
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                // Enter o Esc ya resolvieron: el blur de cuando el campo se va no vuelve a guardar.
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.dataset.done = '1';
                  saveRename(n.id, e.currentTarget.value);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.dataset.done = '1';
                  setRenaming(null);
                  focusRow(key);
                }
              }}
              onBlur={(e) => {
                if (!e.currentTarget.dataset.done) saveRename(n.id, e.currentTarget.value);
              }}
            />
          ) : (
            <>
              <button
                type="button"
                className="docs-tree-link track-branch-folder-toggle"
                aria-expanded={open}
                aria-controls={open ? childrenId : undefined}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Shift+F10"
                data-testid="track-branch-folder-toggle"
                data-fav-focus=""
                onClick={() => toggleFolder(n.id, !open)}
                onKeyDown={(e) => {
                  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                  e.preventDefault();
                  step(key, e.key === 'ArrowUp' ? -1 : 1);
                }}
              >
                <span className={`track-branch-folder-chevron${open ? ' open' : ''}`} aria-hidden="true">
                  <Icon name="chevronRight" size={12} />
                </span>
                <span className="docs-tree-icon" aria-hidden="true">
                  <Icon name="folder" size={13} />
                </span>
                <span className="docs-tree-title" data-testid="track-branch-folder-name">
                  {n.name}
                </span>
                {!open && n.keys.length > 0 ? (
                  <span className="track-branch-count data" data-testid="track-branch-folder-count">
                    {n.keys.length}
                  </span>
                ) : null}
              </button>
              {moreButton(key, t('folderActions', { name: n.name }), 'track-branch-folder-more')}
            </>
          )}
        </div>
        {open && (
          <ul className="docs-tree track-branch-folder-children" role="list" id={childrenId} data-testid="track-branch-folder-children">
            {n.keys.length === 0 ? (
              <li className="track-branch-folder-empty" data-testid="track-branch-folder-empty">
                {t('folderEmpty')}
              </li>
            ) : (
              n.keys.map((k) => renderItem(k, true))
            )}
          </ul>
        )}
      </li>
    );
  };

  // Favoritos: su propia sección antes de "Your teams" (el hueco TRACK_FAVORITES_SLOT), con el
  // mismo título que "Workspace" y "Your teams", como en Linear. Sin ese hueco van arriba de los teams.
  const favBlock =
    nodes.length > 0 ? (
      <div className={favSlot ? 'track-branch-favs is-section' : 'track-branch-favs'} data-testid="track-branch-favs">
          <div className="track-branch-fav-head">
            <p className={favSlot ? 'side-section track-branch-fav-title' : 'track-branch-section track-branch-fav-title'}>{tv('favorites')}</p>
            {favFolders.length < FOLDER_MAX ? (
              <button
                type="button"
                className="docs-tree-btn track-branch-new-folder"
                aria-label={t('newFolder')}
                title={t('newFolder')}
                data-testid="track-branch-new-folder"
                onClick={() => newFolder()}
              >
                <TrackIcon name="plus" size={13} />
              </button>
            ) : null}
          </div>
          <ul className="docs-tree" role="list" data-testid="track-branch-favorites" aria-describedby="track-branch-fav-hint">
            {nodes.map((n) => (n.type === 'item' ? renderItem(n.key, false) : renderFolder(n)))}
          </ul>
          <p id="track-branch-fav-hint" className="sr-only">
            {t('favoritesHint')}
          </p>
          <p className="sr-only" role="status" aria-live="polite" data-testid="track-branch-fav-status">
            {favStatus}
          </p>
          <ContextMenu anchor={favMenu?.anchor ?? null} items={favMenu?.items ?? []} onClose={() => setFavMenu(null)} />
      </div>
    ) : null;

  return (
    <>
      {favSlot && favBlock ? createPortal(<nav className="track-branch track-branch-favs-nav" aria-label={tv('favorites')}>{favBlock}</nav>, favSlot) : null}
      {createPortal(
    <nav className="docs-branch track-branch" aria-label={t('label')} data-testid="track-branch">
      {favSlot ? null : favBlock}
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
      )}
    </>
  );
}
