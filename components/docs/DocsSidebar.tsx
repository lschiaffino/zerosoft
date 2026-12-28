'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { useKeyShortcut } from '@/components/app/QuickModal';
import Icon from '@/components/app/icons';
import { useShellBranch } from '@/components/app/useShellBranch';
import { buildPageTree, type DocsPageSummary, type DocsShareRole } from '@/lib/docs-types';
import DocsGlyph from './DocsGlyphs';
import DocsPageSwitcher, { DOCS_SWITCHER_EVENT } from './DocsPageSwitcher';
import DocsPageIcon from './DocsPageIcon';
import { DOCS_PAGE_DRAG_TYPE, encodePageDrag, isPageDrag, parsePageDrag } from '@/lib/docs-drag';
import { DOCS_FAVORITES_EVENT, type DocsFavoriteRow } from './favorites';
import type { DocsTeamspaceWithMe } from '@/lib/docs-access';

interface DocsSidebarProps {
  /** El primer nivel y la rama abierta (lib/docs-sidebar.ts); el resto llega al desplegar. */
  pages: DocsPageSummary[];
  /** Total de páginas que ve (el contador); sin esto, las que llegaron. */
  total?: number;
  /** Las últimas editadas (⌘P sin escribir). */
  recent?: DocsPageSummary[];
  currentId?: string;
  /** En mobile el árbol arranca abierto (landing) o plegado (editor). */
  mobileOpenByDefault?: boolean;
  createAction: (parentId?: string | null, teamspaceId?: string | null) => void;
  /** "Mover a" un teamspace o al workspace (null). */
  moveToTeamspaceAction?: (pageId: string, teamspaceId: string | null) => Promise<boolean>;
  /** Teamspaces que la persona ve (sección propia con sus páginas). */
  teamspaces?: DocsTeamspaceWithMe[];
  /** Id real de quien mira (unirse a un teamspace abierto). */
  meId?: string;
  moveAction: (pageId: string, parentId: string | null) => void | Promise<void>;
  /** Reordenar entre hermanas (soltar arriba/abajo de una fila). */
  reorderAction?: (pageId: string, targetId: string, placement: 'before' | 'after') => void | Promise<void>;
  /** "Subir / Bajar" (menú de la fila y Alt+↑/↓). */
  stepAction?: (pageId: string, dir: -1 | 1) => void | Promise<void>;
  labels: {
    newPage: string;
    newSubpage: string;
    empty: string;
  };
  /** Páginas de otros workspaces compartidas con la persona. */
  shared?: Array<{ id: string; title: string; icon: string | null; role: DocsShareRole; owner_name: string | null; owner_email: string }>;
  /** Favoritos de la persona (en orden). */
  favorites?: DocsFavoriteRow[];
  /** Puede crear páginas de primer nivel en el workspace (un miembro de solo lectura no). */
  canCreateRoot?: boolean;
}

type TreeNode = DocsPageSummary & { children?: TreeNode[] };
type DropZone = 'before' | 'inside' | 'after';

/** Zona de drop según la altura del puntero: borde superior/inferior = reordenar, centro = anidar. */
function zoneFor(e: React.DragEvent<HTMLElement>): DropZone {
  const rect = e.currentTarget.getBoundingClientRect();
  const y = e.clientY - rect.top;
  if (y < rect.height * 0.28) return 'before';
  if (y > rect.height * 0.72) return 'after';
  return 'inside';
}

/** Ramas desplegadas a mano (como Notion, el árbol arranca plegado). */
const EXPANDED_KEY = 'docs.sidebar.expanded';

/**
 * Árbol de páginas de Docs, como el sidebar de Notion. En ≥1024px vive bajo
 * "Páginas" en el sidebar del shell (portal a #side-branch), sin columna
 * propia. Cada fila: flecha para plegar (si tiene subpáginas), el ícono de la
 * página (o un documento genérico), el título y, al pasar, "…" y "+" para
 * crear una subpágina. Cada nivel se sangra 14px, sin líneas que los unan; la
 * página abierta lleva un fondo suave.
 * Nueva página y Papelera ya están en el sidebar del shell: acá no se repiten.
 */
export default function DocsSidebar({
  pages: initialPages,
  total,
  recent,
  currentId,
  mobileOpenByDefault = false,
  createAction,
  moveAction,
  reorderAction,
  stepAction,
  labels,
  shared = [],
  favorites: initialFavorites = [],
  teamspaces = [],
  canCreateRoot = true,
  moveToTeamspaceAction,
  meId,
}: DocsSidebarProps) {
  const t = useTranslations('docs');
  const router = useRouter();
  const [dropZone, setDropZone] = useState<DropZone>('inside');
  const [menuId, setMenuId] = useState<string | null>(null);
  // Hijas que se bajaron al desplegar una rama (se suman a las que vinieron del server).
  const [loaded, setLoaded] = useState<DocsPageSummary[]>([]);
  const [loading, setLoading] = useState<Set<string>>(new Set());
  // Otra navegación o un cambio en el árbol: lo bajado a mano se vuelve a pedir (puede haber cambiado).
  useEffect(() => setLoaded([]), [initialPages]);
  const pages = useMemo(() => {
    if (!loaded.length) return initialPages;
    const seen = new Set(initialPages.map((p) => p.id));
    return [...initialPages, ...loaded.filter((p) => !seen.has(p.id))];
  }, [initialPages, loaded]);
  const tree = useMemo(() => buildPageTree(pages) as TreeNode[], [pages]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [mobileOpen, setMobileOpen] = useState(mobileOpenByDefault);
  const menuRef = useRef<HTMLSpanElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const branch = useShellBranch();

  // Celular y tablet (<1024 px): el árbol es un cajón lateral. Esc o el telón lo
  // cierran, el foco entra al abrir y vuelve al botón al cerrar, el fondo no
  // scrollea y deslizar a la izquierda lo cierra.
  useEffect(() => {
    if (!mobileOpen || typeof window === 'undefined' || !window.matchMedia('(max-width: 1023px)').matches) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setMobileOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const first = drawerRef.current?.querySelector<HTMLElement>('a[href], button:not([disabled])');
    first?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen]);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  // Favoritos: la estrella de la página los cambia al instante (evento), el server los trae al navegar.
  const [favorites, setFavorites] = useState<DocsFavoriteRow[]>(initialFavorites);
  const [favDrag, setFavDrag] = useState<string | null>(null);
  const [favDrop, setFavDrop] = useState<{ id: string; zone: 'before' | 'after' } | null>(null);
  const favKey = initialFavorites.map((f) => `${f.id}:${f.title}:${f.icon ?? ''}`).join('|');
  useEffect(() => {
    setFavorites(initialFavorites);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [favKey]);
  useEffect(() => {
    const on = (e: Event) => {
      const rows = (e as CustomEvent<DocsFavoriteRow[]>).detail;
      if (Array.isArray(rows)) setFavorites(rows);
    };
    window.addEventListener(DOCS_FAVORITES_EVENT, on);
    return () => window.removeEventListener(DOCS_FAVORITES_EVENT, on);
  }, []);

  /** Reordenar favoritos: soltar arriba o abajo de otro (o Alt+↑/↓ en el link). */
  const reorderFavorites = useCallback((ids: string[]) => {
    setFavorites((prev) => ids.map((id) => prev.find((f) => f.id === id)!).filter(Boolean));
    fetch('/api/docs/favorites', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { rows?: DocsFavoriteRow[] } | null) => {
        if (d?.rows) window.dispatchEvent(new CustomEvent(DOCS_FAVORITES_EVENT, { detail: d.rows }));
      })
      .catch(() => {});
  }, []);

  const moveFavorite = (id: string, targetId: string, zone: 'before' | 'after') => {
    const ids = favorites.map((f) => f.id).filter((x) => x !== id);
    const at = ids.indexOf(targetId) + (zone === 'after' ? 1 : 0);
    if (at < 0) return;
    ids.splice(at, 0, id);
    reorderFavorites(ids);
  };

  // Ramas desplegadas: preferencia local del navegador (sus hijas se piden al montar).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(EXPANDED_KEY);
      if (raw) setExpanded(new Set((JSON.parse(raw) as string[]).slice(0, 200)));
    } catch {
      /* storage bloqueado */
    }
  }, []);

  /** Pide las hijas de una rama que todavía no llegaron. */
  const loadChildren = useCallback(
    async (id: string) => {
      setLoading((prev) => new Set(prev).add(id));
      try {
        const res = await fetch(`/api/docs/pages?parent=${encodeURIComponent(id)}`);
        const data = (await res.json().catch(() => ({ rows: [] }))) as { rows?: DocsPageSummary[] };
        if (res.ok && data.rows?.length) setLoaded((prev) => [...prev.filter((p) => p.parent_id !== id), ...data.rows!]);
      } finally {
        setLoading((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [],
  );
  // Una rama desplegada (guardada o recién abierta) cuyas hijas no están: se piden.
  useEffect(() => {
    const present = new Set(pages.map((p) => p.parent_id).filter(Boolean) as string[]);
    for (const p of pages) {
      if (expanded.has(p.id) && (p.child_count ?? 0) > 0 && !present.has(p.id) && !loading.has(p.id)) void loadChildren(p.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, pages]);

  // Menú de fila: el foco entra al primer ítem; clic afuera lo cierra.
  useEffect(() => {
    if (!menuId) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuId(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuId]);

  // La página abierta siempre visible: despliega sus ancestros.
  const ancestorsOfCurrent = useMemo(() => {
    const byId = new Map(pages.map((p) => [p.id, p]));
    const out = new Set<string>();
    let cur = currentId ? byId.get(currentId) : undefined;
    while (cur?.parent_id && !out.has(cur.parent_id)) {
      out.add(cur.parent_id);
      cur = byId.get(cur.parent_id);
    }
    return out;
  }, [pages, currentId]);

  const [forcedClosed, setForcedClosed] = useState<Set<string>>(new Set());
  useEffect(() => setForcedClosed(new Set()), [currentId]);
  const toggle = (id: string, isOpen: boolean) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (isOpen) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]));
      } catch {
        /* storage bloqueado */
      }
      return next;
    });
    // Plegar una rama que está abierta por ser ancestro de la actual: queda plegada hasta otra navegación.
    if (isOpen && (ancestorsOfCurrent.has(id) || id === currentId)) setForcedClosed((prev) => new Set(prev).add(id));
    else if (!isOpen) setForcedClosed((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const create = useCallback(
    (parentId: string | null, teamspaceId: string | null = null) => startTransition(() => createAction(parentId, teamspaceId)),
    [createAction],
  );

  /** Mover una página (con su subárbol) a un teamspace o al workspace. */
  const moveTo = useCallback(
    (pageId: string, teamspaceId: string | null) => {
      setMenuId(null);
      if (!moveToTeamspaceAction) return;
      startTransition(async () => {
        await moveToTeamspaceAction(pageId, teamspaceId);
        router.refresh();
      });
    },
    [moveToTeamspaceAction, router],
  );

  /** Unirse o salir de un teamspace desde su encabezado. */
  const membership = useCallback(
    (ts: DocsTeamspaceWithMe, join: boolean) => {
      if (!meId) return;
      startTransition(async () => {
        if (join) {
          await fetch(`/api/docs/teamspaces/${ts.id}/members`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: meId }),
          });
        } else {
          await fetch(`/api/docs/teamspaces/${ts.id}/members?user=${encodeURIComponent(meId)}`, { method: 'DELETE' });
        }
        router.refresh();
      });
    },
    [router, meId],
  );

  // "C" crea una página nueva desde el listado de Docs. Con una página abierta no: una "c"
  // suelta (bloque seleccionado, imagen enfocada) creaba páginas vacías sin querer.
  useKeyShortcut('c', () => create(null), !isPending && canCreateRoot && !currentId);

  const handleDrop = useCallback(
    (e: React.DragEvent, targetId: string | null, zone: DropZone = 'inside') => {
      e.preventDefault();
      // Una página arrastrada desde el texto de una página (la fila de una subpágina), en esta ventana o en
      // otra, trae su id aparte; una entrada del árbol, como texto.
      const pageId = parsePageDrag(e.dataTransfer.getData(DOCS_PAGE_DRAG_TYPE))?.id ?? e.dataTransfer.getData('text/plain');
      setDragId(null);
      setDropId(null);
      if (!pageId || pageId === targetId) return;
      startTransition(async () => {
        if (targetId && zone !== 'inside' && reorderAction) await reorderAction(pageId, targetId, zone);
        else await moveAction(pageId, targetId);
        router.refresh();
      });
    },
    [moveAction, reorderAction, router],
  );

  const step = useCallback(
    (pageId: string, dir: -1 | 1) => {
      if (!stepAction) return;
      setMenuId(null);
      startTransition(async () => {
        await stepAction(pageId, dir);
        router.refresh();
      });
    },
    [stepAction, router],
  );

  const closeMenu = (id: string) => {
    setMenuId(null);
    document.getElementById(`docs-more-${id}`)?.focus();
  };

  const menuKeys = (e: React.KeyboardEvent<HTMLElement>, id: string) => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu(id);
    } else if (e.key === 'Tab') setMenuId(null);
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const active = node.id === currentId;
    const hasChildren = !!node.children?.length || (node.child_count ?? 0) > 0;
    // Como Notion: plegado salvo lo que se desplegó a mano y la rama de la página abierta.
    const onBranch = ancestorsOfCurrent.has(node.id) || node.id === currentId;
    const open = hasChildren && (expanded.has(node.id) || (onBranch && !forcedClosed.has(node.id)));
    return (
      <li key={node.id} style={{ '--d': depth } as CSSProperties}>
        <div
          className={`docs-tree-row${active ? ' active' : ''}${dropId === node.id ? ` drop drop-${dropZone}` : ''}${dragId === node.id ? ' dragging' : ''}`}
          data-testid="docs-tree-row"
          data-tree-page={node.id}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData('text/plain', node.id);
            // Soltada en una página abierta (en esta ventana o en otra), se muda adentro de esa página.
            e.dataTransfer.setData(DOCS_PAGE_DRAG_TYPE, encodePageDrag({ id: node.id, from: node.parent_id ?? null, title: node.title || t('untitled') }));
            setDragId(node.id);
          }}
          onDragEnd={() => {
            setDragId(null);
            setDropId(null);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            // También una página que viene de otra ventana (la fila de una subpágina): no hay dragId local.
            if ((dragId && dragId !== node.id) || (!dragId && isPageDrag(e.dataTransfer.types))) {
              setDropId(node.id);
              setDropZone(reorderAction ? zoneFor(e) : 'inside');
            }
          }}
          onDragLeave={() => setDropId((d) => (d === node.id ? null : d))}
          onDrop={(e) => handleDrop(e, node.id, reorderAction ? zoneFor(e) : 'inside')}
        >
          {hasChildren ? (
            <button
              type="button"
              className={`docs-tree-chevron${open ? ' open' : ''}`}
              onClick={() => toggle(node.id, open)}
              aria-busy={loading.has(node.id) || undefined}
              aria-label={`${open ? t('sidebar.collapse') : t('sidebar.expand')}: ${node.title || t('untitled')}`}
              aria-expanded={open}
            >
              <Icon name="chevronRight" size={12} />
            </button>
          ) : (
            <span className="docs-tree-chevron-spacer" aria-hidden="true" />
          )}
          <Link
            href={`/app/docs/${node.id}`}
            className="docs-tree-link"
            aria-current={active ? 'page' : undefined}
            onClick={() => setMobileOpen(false)}
            onKeyDown={(e) => {
              if (stepAction && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                e.preventDefault();
                step(node.id, e.key === 'ArrowUp' ? -1 : 1);
              }
            }}
            aria-keyshortcuts={stepAction ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
          >
            <span className="docs-tree-icon" aria-hidden="true">
              <DocsPageIcon icon={node.icon} pageId={node.id} size={16} fallback />
            </span>
            <span className="docs-tree-title">{node.title || t('untitled')}</span>
          </Link>
          <span className="docs-tree-actions">
          {stepAction && (
            <span className="docs-tree-more-wrap" ref={menuId === node.id ? menuRef : undefined}>
              <button
                type="button"
                id={`docs-more-${node.id}`}
                className="docs-tree-btn docs-tree-more"
                onClick={() => setMenuId((m) => (m === node.id ? null : node.id))}
                aria-haspopup="menu"
                aria-expanded={menuId === node.id}
                aria-label={t('sidebar.pageActions')}
                title={t('sidebar.pageActions')}
              >
                <DocsGlyph name="more" size={14} />
              </button>
              {menuId === node.id && (
                <span className="docs-menu docs-tree-menu" role="menu" onKeyDown={(e) => menuKeys(e, node.id)}>
                  <button type="button" role="menuitem" className="docs-menu-item" onClick={() => step(node.id, -1)} disabled={isPending}>
                    <DocsGlyph name="up" size={14} />
                    {t('sidebar.moveUp')}
                  </button>
                  <button type="button" role="menuitem" className="docs-menu-item" onClick={() => step(node.id, 1)} disabled={isPending}>
                    <DocsGlyph name="down" size={14} />
                    {t('sidebar.moveDown')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="docs-menu-item"
                    onClick={() => {
                      setMenuId(null);
                      create(node.id);
                    }}
                    disabled={isPending}
                  >
                    <Icon name="plus" size={14} />
                    {labels.newSubpage}
                  </button>
                  {moveToTeamspaceAction && !node.parent_id && teamspaces.length > 0 && (
                    <>
                      <span className="docs-menu-label" role="presentation">
                        {t('teamspaces.moveTo')}
                      </span>
                      {node.teamspace_id && (
                        <button type="button" role="menuitem" className="docs-menu-item" onClick={() => moveTo(node.id, null)} disabled={isPending}>
                          {t('teamspaces.workspace')}
                        </button>
                      )}
                      {teamspaces
                        .filter((ts) => ts.id !== node.teamspace_id && (ts.my_role || ts.access === 'open'))
                        .map((ts) => (
                          <button key={ts.id} type="button" role="menuitem" className="docs-menu-item" onClick={() => moveTo(node.id, ts.id)} disabled={isPending}>
                            {ts.icon ? `${ts.icon} ` : ''}
                            {ts.name}
                          </button>
                        ))}
                    </>
                  )}
                </span>
              )}
            </span>
          )}
          <button
            type="button"
            className="docs-tree-btn docs-tree-add"
            onClick={() => create(node.id)}
            disabled={isPending}
            title={labels.newSubpage}
            aria-label={`${labels.newSubpage}: ${node.title || t('untitled')}`}
          >
            <Icon name="plus" size={14} />
          </button>
          </span>
        </div>
        {open && <ul>{node.children!.map((c) => renderNode(c, depth + 1))}</ul>}
      </li>
    );
  };

  const count = t('sidebar.count', { count: total ?? pages.length });
  // Páginas de primer nivel por teamspace (las de teamspaces que no ve no llegan del server).
  const tsIds = new Set(teamspaces.map((ts) => ts.id));
  const workspaceRoots = tree.filter((n) => !n.teamspace_id || !tsIds.has(n.teamspace_id));
  const rootsOf = (id: string) => tree.filter((n) => n.teamspace_id === id);

  const teamspaceSection =
    teamspaces.length > 0 ? (
      <div className="docs-teamspaces" role="group" aria-label={t('teamspaces.title')} data-testid="docs-teamspaces">
        <p className="docs-shared-label">{t('teamspaces.title')}</p>
        {teamspaces.map((ts) => {
          const roots = rootsOf(ts.id);
          const canSee = ts.my_role !== null || ts.access === 'open';
          return (
            <div key={ts.id} className="docs-teamspace" data-testid="docs-teamspace">
              <div className="docs-tree-row docs-teamspace-row" style={{ '--d': 0 } as CSSProperties}>
                <span className="docs-teamspace-icon" aria-hidden="true">
                  {ts.icon || ts.name.charAt(0).toUpperCase()}
                </span>
                <span className="docs-tree-title docs-teamspace-name">{ts.name}</span>
                {ts.access !== 'open' && <span className="docs-teamspace-access">{t(`teamspaces.access.${ts.access}`)}</span>}
                <span className="docs-tree-actions">
                  {!ts.my_role && ts.access === 'open' && (
                    <button type="button" className="docs-tree-btn docs-teamspace-join" onClick={() => membership(ts, true)} disabled={isPending}>
                      {t('teamspaces.join')}
                    </button>
                  )}
                  {canSee && (
                    <button
                      type="button"
                      className="docs-tree-btn docs-tree-add"
                      onClick={() => create(null, ts.id)}
                      disabled={isPending}
                      title={t('teamspaces.newPageIn', { name: ts.name })}
                      aria-label={t('teamspaces.newPageIn', { name: ts.name })}
                    >
                      <Icon name="plus" size={14} />
                    </button>
                  )}
                </span>
              </div>
              {canSee ? (
                roots.length > 0 ? (
                  <ul className="docs-tree">{roots.map((n) => renderNode(n, 1))}</ul>
                ) : (
                  <p className="docs-teamspace-empty">{t('teamspaces.empty')}</p>
                )
              ) : (
                <p className="docs-teamspace-empty">{t('teamspaces.closedNotice')}</p>
              )}
            </div>
          );
        })}
      </div>
    ) : null;

  const body = (inShell: boolean) => (
    <>
      {/* Buscar (Cmd+P): títulos y contenido de las páginas. */}
      <button
        type="button"
        className="docs-tree-search"
        onClick={() => window.dispatchEvent(new Event(DOCS_SWITCHER_EVENT))}
        aria-keyshortcuts="Meta+P Control+P"
        data-testid="docs-search-button"
        data-tour="docs-search"
      >
        <DocsGlyph name="search" size={14} />
        <span className="docs-tree-search-label">{t('switcher.open')}</span>
        <kbd className="docs-tree-search-kbd">{t('switcher.shortcut')}</kbd>
      </button>
      {favorites.length > 0 && (
        <div className="docs-favorites" role="group" aria-label={t('favorites.title')} data-testid="docs-favorites">
          <p className="docs-shared-label">{t('favorites.title')}</p>
          <ul className="docs-favorites-list">
            {favorites.map((f, i) => (
              <li key={f.id} style={{ '--d': 0 } as CSSProperties}>
                <div
                  className={`docs-tree-row${f.id === currentId ? ' active' : ''}${favDrop?.id === f.id ? ` drop drop-${favDrop.zone}` : ''}${favDrag === f.id ? ' dragging' : ''}`}
                  data-testid="docs-favorite-row"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/x-docs-favorite', f.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setFavDrag(f.id);
                  }}
                  onDragEnd={() => {
                    setFavDrag(null);
                    setFavDrop(null);
                  }}
                  onDragOver={(e) => {
                    if (!favDrag || favDrag === f.id) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setFavDrop({ id: f.id, zone: e.clientY < r.top + r.height / 2 ? 'before' : 'after' });
                  }}
                  onDragLeave={() => setFavDrop((d) => (d?.id === f.id ? null : d))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData('text/x-docs-favorite');
                    const zone = favDrop?.zone ?? 'before';
                    setFavDrag(null);
                    setFavDrop(null);
                    if (id && id !== f.id) moveFavorite(id, f.id, zone);
                  }}
                >
                  <span className="docs-tree-chevron-spacer" aria-hidden="true" />
                  <Link
                    href={`/app/docs/${f.id}`}
                    className="docs-tree-link"
                    aria-current={f.id === currentId ? 'page' : undefined}
                    aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                    onClick={() => setMobileOpen(false)}
                    onKeyDown={(e) => {
                      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                      e.preventDefault();
                      const j = i + (e.key === 'ArrowUp' ? -1 : 1);
                      if (j < 0 || j >= favorites.length) return;
                      const ids = favorites.map((x) => x.id);
                      [ids[i], ids[j]] = [ids[j], ids[i]];
                      reorderFavorites(ids);
                      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-fav-link="${f.id}"]`)?.focus());
                    }}
                    data-fav-link={f.id}
                  >
                    <span className="docs-tree-icon" aria-hidden="true">
                      <DocsPageIcon icon={f.icon} pageId={f.id} size={16} fallback />
                    </span>
                    <span className="docs-tree-title">{f.title || t('untitled')}</span>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {teamspaceSection}
      {(favorites.length > 0 || teamspaces.length > 0) && workspaceRoots.length > 0 && (
        // Con Favoritos o teamspaces arriba, la lista general lleva su propio encabezado (como en Notion).
        <p className="docs-shared-label docs-tree-label" data-testid="docs-tree-label">
          {t('sidebar.pages')}
        </p>
      )}
      {tree.length === 0 ? (
        <div className="docs-sidebar-empty" data-tour={inShell ? 'docs-pages' : undefined}>
          <p>{labels.empty}</p>
          {canCreateRoot && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => create(null)} disabled={isPending}>
              <Icon name="plus" size={14} />
              {labels.newPage}
            </button>
          )}
        </div>
      ) : inShell ? (
        // Ya está dentro del <nav> del sidebar: una lista, no otro landmark.
        // El tour de Docs resalta solo el árbol: Buscar tiene su propio paso y el marco no pisa la fila "Páginas".
        <ul className="docs-tree" aria-label={t('sidebar.pages')} data-tour="docs-pages">
          {workspaceRoots.map((n) => renderNode(n, 0))}
        </ul>
      ) : (
        <nav aria-label={t('sidebar.pages')}>
          <ul className="docs-tree">{workspaceRoots.map((n) => renderNode(n, 0))}</ul>
        </nav>
      )}

      {dragId && (
        <div
          className="docs-tree-drop-root"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => handleDrop(e, null)}
        >
          {t('sidebar.dropTopLevel')}
        </div>
      )}

      {shared.length > 0 && (
        <div className="docs-shared" role="group" aria-label={t('sidebar.sharedWithMe')}>
          <p className="docs-shared-label">{t('sidebar.sharedWithMe')}</p>
          <ul className="docs-shared-list">
            {shared.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/app/docs/${p.id}`}
                  className={`docs-shared-row${p.id === currentId ? ' active' : ''}`}
                  aria-current={p.id === currentId ? 'page' : undefined}
                  title={t('sidebar.sharedBy', { name: p.owner_name || p.owner_email })}
                >
                  <span className="docs-shared-title">{p.title || t('untitled')}</span>
                  <span className="docs-shared-role">{t(`share.roles.${p.role}`)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );

  // ≥1024px con el sidebar abierto: el árbol cuelga de "Páginas".
  const switcher = <DocsPageSwitcher pages={recent ?? pages} teamspaces={teamspaces} />;

  if (branch) {
    return (
      <>
        {createPortal(<div className="docs-branch">{body(true)}</div>, branch)}
        {switcher}
      </>
    );
  }

  return (
    <div className={`docs-sidebar${mobileOpen ? ' mobile-open' : ''}`}>
      {switcher}
      <div className="docs-sidebar-head">
        <button
          type="button"
          ref={toggleRef}
          className="docs-sidebar-toggle"
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          aria-controls="docs-sidebar-body"
          data-testid="docs-drawer-toggle"
          data-tour="docs-pages"
        >
          {/* Sin páginas propias y con compartidas (un guest), el botón no dice "0 páginas". */}
          <span className="docs-sidebar-title">{pages.length === 0 && shared.length > 0 ? t('sidebar.sharedWithMe') : t('sidebar.pages')}</span>
          <span className="docs-sidebar-count">{pages.length === 0 && shared.length > 0 ? shared.length : count}</span>
          <Icon name="chevronDown" size={14} />
        </button>
        <p className="docs-sidebar-title docs-sidebar-title-desk">
          {t('sidebar.pages')}
          <span className="docs-sidebar-count">{count}</span>
        </p>
        {canCreateRoot && (
          <button
            type="button"
            className="docs-tree-btn docs-sidebar-new"
            onClick={() => create(null)}
            title={`${labels.newPage} (C)`}
            aria-label={labels.newPage}
            aria-keyshortcuts="C"
            disabled={isPending}
            aria-busy={isPending || undefined}
          >
            <Icon name="plus" size={16} />
          </button>
        )}
      </div>

      {mobileOpen && (
        <button
          type="button"
          className="docs-drawer-backdrop"
          aria-label={t('sidebar.closeDrawer')}
          tabIndex={-1}
          onClick={() => setMobileOpen(false)}
        />
      )}
      <div
        className="docs-sidebar-body"
        id="docs-sidebar-body"
        ref={drawerRef}
        data-testid="docs-drawer"
        onTouchStart={(e) => {
          const p = e.touches[0];
          swipe.current = p ? { x: p.clientX, y: p.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const start = swipe.current;
          const p = e.changedTouches[0];
          swipe.current = null;
          if (start && p && start.x - p.clientX > 60 && Math.abs(p.clientY - start.y) < 50) setMobileOpen(false);
        }}
      >
        <div className="docs-drawer-head">
          <span className="docs-sidebar-title">{t('sidebar.pages')}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-icon"
            onClick={() => {
              setMobileOpen(false);
              toggleRef.current?.focus();
            }}
            aria-label={t('sidebar.closeDrawer')}
            title={t('sidebar.closeDrawer')}
            data-testid="docs-drawer-close"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        {body(false)}
      </div>
    </div>
  );
}
