'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import EmptyState from '@/components/ui/EmptyState';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { ContextMenu, type ContextMenuAnchor, type ContextMenuItem } from '@/components/ui/ContextMenu';
import {
  activateTab,
  addTab,
  allTabs,
  closeTab,
  cycleLeaf,
  cycleTab,
  defaultLayout,
  findLeaf,
  focusLeaf,
  leafOfTab,
  leaves,
  moveTab,
  parseLayout,
  setRatio,
  splitWith,
  tab as newTab,
  workspaceActivity,
  type Activity,
  type IdeLayout,
  type IdeTab,
  type TabKind,
} from '@/lib/crew/ide';
import { LIMITS, WS_AGENTS, WS_CLI, WS_LIMITS, isWsCli, type CrewIssuePrefill, type ModelProvider, type RepoOption, type WorkspaceDto, type WsAgent } from '@/lib/crew/types';
import CrewTerminal, { termKey, terminals } from './CrewTerminal';
import IdePanes from './IdePanes';
import { ChangesTab, PrTab } from './WorkspaceReview';
import PreviewTab from './PreviewTab';
import FilesTab from './FilesTab';
import ChatTab from './ChatTab';
import GhIssuePicker, { type GhIssuePick } from './GhIssuePicker';
import { api, CrewDialog, useErrorText } from './ui';

const LAYOUT_KEY = (id: string) => `crew-ide-layout:${id}`;
const LAST_KEY = 'crew-ide-last';
const POLL_MS = 2000;

function loadLayout(ws: WorkspaceDto): IdeLayout {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY(ws.id));
    const parsed = raw ? parseLayout(JSON.parse(raw)) : null;
    if (parsed) return parsed;
  } catch {
    // sin almacenamiento o roto: se arranca de nuevo
  }
  return defaultLayout(ws.agent === 'shell' ? 'terminal' : 'agent');
}

function saveLayout(id: string, l: IdeLayout) {
  try {
    window.localStorage.setItem(LAYOUT_KEY(id), JSON.stringify(l));
  } catch {
    // sin almacenamiento: queda para esta visita
  }
}

function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 720px)');
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/** Atajos del IDE (también con el foco en una terminal). Alt+Shift para no pisar lo que usan los agentes ni el navegador. */
type Shortcut = 'nextTab' | 'prevTab' | 'nextPane' | 'prevPane' | 'nextWs' | 'prevWs' | 'jump' | 'newTerminal' | 'splitRight';
function shortcutOf(e: KeyboardEvent): Shortcut | null {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') return 'jump';
  if (!e.altKey || !e.shiftKey || mod) return null;
  switch (e.code) {
    case 'BracketRight':
      return 'nextTab';
    case 'BracketLeft':
      return 'prevTab';
    case 'ArrowRight':
      return 'nextPane';
    case 'ArrowLeft':
      return 'prevPane';
    case 'ArrowDown':
      return 'nextWs';
    case 'ArrowUp':
      return 'prevWs';
    case 'KeyT':
      return 'newTerminal';
    case 'KeyD':
      return 'splitRight';
    default:
      return null;
  }
}

/**
 * Crew como Orca: a la izquierda los repos con sus workspaces (cada uno una VM con su rama) y su actividad en vivo;
 * en el centro los paneles del workspace abierto, divididos como quieras, con pestañas de agente, terminal, cambios y
 * pull request. Cada workspace guarda su árbol de paneles en este navegador; cambiar de workspace cambia el árbol
 * entero y las terminales de los otros siguen vivas (por eso se ve su actividad en la lista).
 */
export default function CrewIde({
  initialWorkspaces,
  repos,
  connections,
  ready,
  fake,
  ownKeys,
  initialOpen,
  fromIssue = null,
}: {
  initialWorkspaces: WorkspaceDto[];
  repos: RepoOption[];
  connections: number;
  ready: boolean;
  fake: boolean;
  ownKeys: ModelProvider[];
  initialOpen: string;
  /** /app/crew?new=1&issue=<issue de Track>: el diálogo de workspace nuevo sale lleno desde el issue. */
  fromIssue?: CrewIssuePrefill | null;
}) {
  const t = useTranslations('crew.ide');
  const tc = useTranslations('crew');
  const errorText = useErrorText();
  const phone = usePhone();
  const [workspaces, setWorkspaces] = useState(initialWorkspaces);
  // El issue de Track solo llena el primer diálogo (el que abrió el link); después, uno nuevo sale vacío.
  const [issuePrefill, setIssuePrefill] = useState(fromIssue);
  const [current, setCurrent] = useState<string>('');
  const [visited, setVisited] = useState<string[]>([]);
  const [layouts, setLayouts] = useState<Record<string, IdeLayout>>({});
  const [activity, setActivity] = useState<Record<string, Record<string, Activity>>>({});
  const [unread, setUnread] = useState<Set<string>>(new Set());
  const [newOpen, setNewOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [renaming, setRenaming] = useState<WorkspaceDto | null>(null);
  const [deleting, setDeleting] = useState<WorkspaceDto | null>(null);
  const [menu, setMenu] = useState<{ anchor: ContextMenuAnchor; items: ContextMenuItem[] } | null>(null);
  const [error, setError] = useState('');
  const currentRef = useRef(current);
  currentRef.current = current;

  const byId = useMemo(() => new Map(workspaces.map((w) => [w.id, w])), [workspaces]);
  const live = useMemo(() => workspaces.filter((w) => w.status !== 'archived'), [workspaces]);
  const archived = useMemo(() => workspaces.filter((w) => w.status === 'archived'), [workspaces]);
  const groups = useMemo(() => {
    const m = new Map<string, WorkspaceDto[]>();
    for (const w of [...live].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) m.set(w.repo, [...(m.get(w.repo) ?? []), w]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [live]);
  const order = useMemo(() => groups.flatMap(([, list]) => list.map((w) => w.id)), [groups]);

  const open = useCallback((id: string, opts: { url?: boolean } = {}) => {
    setCurrent(id);
    setVisited((v) => (v.includes(id) ? v : [...v, id]));
    setUnread((u) => {
      if (!u.has(id)) return u;
      const n = new Set(u);
      n.delete(id);
      return n;
    });
    setSwitcherOpen(false);
    try {
      window.localStorage.setItem(LAST_KEY, id);
      // Al entrar sin ?w= no se toca la URL (no hace falta y evita un pedido de más al router).
      if (opts.url === false) return;
      const url = new URL(window.location.href);
      url.searchParams.set('w', id);
      url.searchParams.delete('new');
      url.searchParams.delete('issue');
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // sin almacenamiento
    }
  }, []);

  // Al entrar: el de ?w=, si no el último que abriste en este navegador, si no el primero.
  useEffect(() => {
    let last = '';
    try {
      last = window.localStorage.getItem(LAST_KEY) ?? '';
    } catch {
      last = '';
    }
    const wantsNew = new URLSearchParams(window.location.search).get('new') === '1';
    const pick = [initialOpen, last].find((id) => id && initialWorkspaces.some((w) => w.id === id && w.status !== 'archived'));
    const first = initialWorkspaces.find((w) => w.status !== 'archived');
    if (pick || first) open(pick || first!.id, { url: !!initialOpen || wantsNew });
    if (wantsNew && ready && repos.length) setNewOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Los árboles de paneles se leen del navegador la primera vez que se abre cada workspace.
  useEffect(() => {
    setLayouts((cur) => {
      let changed = false;
      const next = { ...cur };
      for (const id of visited) {
        const ws = byId.get(id);
        if (ws && !next[id]) {
          next[id] = loadLayout(ws);
          // Guardado enseguida: recargar vuelve a las mismas pestañas (y a las mismas sesiones de terminal).
          saveLayout(id, next[id]);
          changed = true;
        }
      }
      return changed ? next : cur;
    });
  }, [visited, byId]);

  const updateLayout = useCallback((id: string, fn: (l: IdeLayout) => IdeLayout) => {
    setLayouts((cur) => {
      const l = cur[id];
      if (!l) return cur;
      const next = fn(l);
      if (next === l) return cur;
      saveLayout(id, next);
      return { ...cur, [id]: next };
    });
  }, []);

  // Mientras alguno se crea, la lista se vuelve a pedir (solo lecturas) para ver cuándo queda listo.
  const creating = workspaces.some((w) => w.status === 'creating');
  const refresh = useCallback(async () => {
    const r = await api<{ workspaces: WorkspaceDto[] }>('/api/crew/workspaces');
    if (r.ok) setWorkspaces(r.data.workspaces);
  }, []);
  useEffect(() => {
    if (!creating) return;
    // Cada vez más espaciado (2 s, 3 s, 4,5 s… hasta 15 s) y a los 5 minutos se deja (el cron la termina de armar).
    let wait = POLL_MS;
    let timer = 0;
    const stopAt = Date.now() + 5 * 60_000;
    const tick = () => {
      if (Date.now() > stopAt) return;
      if (document.visibilityState === 'visible') void refresh();
      wait = Math.min(15_000, Math.round(wait * 1.5));
      timer = window.setTimeout(tick, wait);
    };
    timer = window.setTimeout(tick, wait);
    return () => window.clearTimeout(timer);
  }, [creating, refresh]);

  // Actividad de las pestañas de agente, aparte: el aviso fuera de la página sale solo cuando el agente (no una terminal
  // cualquiera) pasa de trabajar a esperarte o termina.
  const agentActivity = useRef<Record<string, Record<string, Activity>>>({});
  const onActivity = useCallback((wsId: string, tabId: string, a: Activity, kind?: IdeTab['kind']) => {
    setActivity((cur) => ({ ...cur, [wsId]: { ...(cur[wsId] ?? {}), [tabId]: a } }));
    // Algo pasó en un workspace que no estás mirando: queda en negrita hasta que lo abras.
    if (wsId !== currentRef.current && (a === 'waiting' || a === 'done')) setUnread((u) => (u.has(wsId) ? u : new Set(u).add(wsId)));
    if (kind !== 'agent') return;
    const before = workspaceActivity(Object.values(agentActivity.current[wsId] ?? {}));
    agentActivity.current[wsId] = { ...(agentActivity.current[wsId] ?? {}), [tabId]: a };
    const after = workspaceActivity(Object.values(agentActivity.current[wsId]));
    // Fuera de la página (otra pestaña u otra app): aviso a la bandeja y push, una vez por cambio. Dentro, alcanza con
    // la negrita y el estado de la lista.
    const away = document.hidden || !document.hasFocus();
    if (away && before === 'working' && (after === 'waiting' || after === 'done')) {
      void api(`/api/crew/workspaces/${wsId}/attention`, { method: 'POST', json: { state: after } });
    }
  }, []);

  const statusOf = useCallback(
    (w: WorkspaceDto): string => {
      if (w.status !== 'ready') return w.status;
      return workspaceActivity(Object.values(activity[w.id] ?? {}));
    },
    [activity],
  );

  const labelOf = useCallback(
    (ws: WorkspaceDto, l: IdeLayout) => (x: IdeTab) => {
      const same = allTabs(l).filter((y) => y.kind === x.kind);
      const n = same.findIndex((y) => y.id === x.id) + 1;
      const base = x.kind === 'agent' ? tc(`agent.${ws.agent === 'shell' ? 'claude-code' : ws.agent}`) : t(`tab.${x.kind}`);
      return same.length > 1 ? `${base} ${n}` : base;
    },
    [t, tc],
  );

  /**
   * Pega un texto en la terminal del agente del workspace (abre una pestaña de agente si no hay) y lo manda. Con
   * `stay` (desde el chat) no cambia de pestaña ni mueve el foco.
   */
  const sendToAgent = useCallback(
    async (wsId: string, text: string, opts: { stay?: boolean } = {}): Promise<boolean> => {
      const l = layouts[wsId];
      if (!l) return false;
      let agentTab = allTabs(l).find((x) => x.kind === 'agent');
      if (!agentTab) {
        agentTab = newTab('agent');
        const added = agentTab;
        updateLayout(wsId, (cur) => addTab(cur, added));
      } else if (!opts.stay) {
        const id = agentTab.id;
        updateLayout(wsId, (cur) => activateTab(cur, id));
      }
      for (let i = 0; i < 100; i += 1) {
        const h = terminals.get(termKey(wsId, agentTab.id));
        if (h) {
          h.paste(text, true, !opts.stay);
          return true;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      setError(t('agentNotReady'));
      return false;
    },
    [layouts, updateLayout, t],
  );

  const runShortcut = useCallback(
    (s: Shortcut): boolean => {
      const id = currentRef.current;
      switch (s) {
        case 'jump':
          setJumpOpen(true);
          return true;
        case 'nextWs':
        case 'prevWs': {
          if (!order.length) return false;
          const i = order.indexOf(id);
          open(order[(i + (s === 'nextWs' ? 1 : -1) + order.length) % order.length]);
          return true;
        }
        default:
          break;
      }
      if (!id || !layouts[id]) return false;
      if (s === 'nextTab' || s === 'prevTab') updateLayout(id, (l) => cycleTab(l, s === 'nextTab' ? 1 : -1));
      else if (s === 'nextPane' || s === 'prevPane') updateLayout(id, (l) => cycleLeaf(l, s === 'nextPane' ? 1 : -1));
      else if (s === 'newTerminal') updateLayout(id, (l) => addTab(l, newTab('terminal')));
      else if (s === 'splitRight' && !phone) updateLayout(id, (l) => splitWith(l, newTab('terminal'), 'row'));
      return true;
    },
    [order, open, layouts, updateLayout, phone],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = shortcutOf(e);
      if (!s) return;
      if (s === 'jump' && (e.target as HTMLElement | null)?.closest('input, textarea, select')) return;
      if (runShortcut(s)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runShortcut]);

  const termShortcut = useCallback(
    (e: KeyboardEvent) => {
      const s = shortcutOf(e);
      if (!s) return false;
      e.preventDefault();
      return runShortcut(s);
    },
    [runShortcut],
  );

  const patch = async (w: WorkspaceDto, body: { name?: string; archived?: boolean }) => {
    setError('');
    const r = await api<{ workspace: WorkspaceDto }>(`/api/crew/workspaces/${w.id}`, { method: 'PATCH', json: body });
    if (!r.ok) return setError(errorText(r.data.error));
    setWorkspaces((cur) => cur.map((x) => (x.id === w.id ? r.data.workspace : x)));
    if (body.archived === true) {
      setVisited((v) => v.filter((x) => x !== w.id));
      if (currentRef.current === w.id) {
        const next = order.find((x) => x !== w.id);
        if (next) open(next);
        else setCurrent('');
      }
    }
    if (body.archived === false) open(w.id);
  };

  const remove = async (w: WorkspaceDto) => {
    setError('');
    const r = await api(`/api/crew/workspaces/${w.id}`, { method: 'DELETE' });
    setDeleting(null);
    if (!r.ok) return setError(errorText(r.data.error));
    setWorkspaces((cur) => cur.filter((x) => x.id !== w.id));
    setVisited((v) => v.filter((x) => x !== w.id));
    try {
      window.localStorage.removeItem(LAYOUT_KEY(w.id));
    } catch {
      // nada
    }
    if (currentRef.current === w.id) {
      const next = order.find((x) => x !== w.id);
      if (next) open(next);
      else setCurrent('');
    }
  };

  const rowMenu = (w: WorkspaceDto, from: HTMLElement, x?: number, y?: number) => {
    const r = from.getBoundingClientRect();
    const items: ContextMenuItem[] = [
      { key: 'rename', label: t('rename'), onSelect: () => setRenaming(w) },
      w.status === 'archived'
        ? { key: 'unarchive', label: t('unarchive'), onSelect: () => void patch(w, { archived: false }) }
        : { key: 'archive', label: t('archive'), onSelect: () => void patch(w, { archived: true }) },
      { key: 'delete', label: t('delete'), danger: true, divider: true, onSelect: () => setDeleting(w) },
    ];
    setMenu({ anchor: { x: x ?? r.left, y: y ?? r.bottom, label: w.name, returnFocus: from }, items });
  };

  const canCreate = ready && repos.length > 0;
  const currentWs = byId.get(current);

  const list = (
    <WorkspaceList
      groups={groups}
      archived={archived}
      current={current}
      unread={unread}
      statusOf={statusOf}
      onOpen={open}
      onMenu={rowMenu}
    />
  );

  return (
    <div className="cw-page cw-ide" data-phone={phone ? 'true' : 'false'} data-testid="crew-ide">
      {!phone && (
        <aside className="cw-side" aria-label={t('workspaces')}>
          <div className="cw-side-head">
            <h1 className="cw-side-title">{t('workspaces')}</h1>
            <div className="cw-side-actions">
              <button type="button" className="cw-icon-btn" aria-label={t('jump')} title={t('jumpHint')} onClick={() => setJumpOpen(true)} disabled={!live.length} data-testid="crew-jump-open">
                <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                  <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" fill="none" />
                  <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
              {canCreate && (
                <button type="button" className="cw-icon-btn" aria-label={t('new')} title={t('new')} onClick={() => setNewOpen(true)} data-testid="crew-ws-new">
                  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                    <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" fill="none" />
                  </svg>
                </button>
              )}
            </div>
          </div>
          {list}
          <div className="cw-side-foot">
            <Link href="/app/crew/tasks" className="cw-side-link" data-testid="crew-tasks-link">
              {t('tasksLink')}
            </Link>
          </div>
        </aside>
      )}
      <section className="cw-main" aria-label={currentWs ? currentWs.name : t('workspaces')}>
        {error && (
          <p className="ui-error cw-main-error" role="alert" data-testid="crew-ide-error">
            {error}
          </p>
        )}
        {!live.length && !archived.length ? (
          <div className="cw-main-empty">
            {canCreate ? (
              <EmptyState
                product="crew"
                title={t('emptyTitle')}
                body={t('emptyBody')}
                action={
                  <button type="button" className="btn btn-primary" onClick={() => setNewOpen(true)} data-testid="crew-ws-new-empty">
                    {t('new')}
                  </button>
                }
              />
            ) : (
              <Setup ready={ready} connections={connections} repos={repos.length} />
            )}
          </div>
        ) : (
          <>
            {phone && (
              <div className="cw-phone-bar">
                <button type="button" className="cw-switcher" aria-haspopup="dialog" onClick={() => setSwitcherOpen(true)} data-testid="crew-ws-switcher">
                  <span className="cw-switcher-name">{currentWs?.name ?? t('pick')}</span>
                  {currentWs && <span className="cw-switcher-meta cw-mono">{currentWs.branch}</span>}
                </button>
                {canCreate && (
                  <button type="button" className="cw-icon-btn" aria-label={t('new')} onClick={() => setNewOpen(true)} data-testid="crew-ws-new">
                    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" fill="none" />
                    </svg>
                  </button>
                )}
                {currentWs && (
                  <button type="button" className="cw-icon-btn" aria-label={t('moreFor', { name: currentWs.name })} aria-haspopup="menu" onClick={(e) => rowMenu(currentWs, e.currentTarget)}>
                    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                      <circle cx="3.5" cy="8" r="1.3" fill="currentColor" />
                      <circle cx="8" cy="8" r="1.3" fill="currentColor" />
                      <circle cx="12.5" cy="8" r="1.3" fill="currentColor" />
                    </svg>
                  </button>
                )}
              </div>
            )}
            {!currentWs && <div className="cw-main-empty"><EmptyState compact body={t('pickBody')} /></div>}
            {visited.map((id) => {
              const ws = byId.get(id);
              const l = layouts[id];
              if (!ws || !l) return null;
              const shown = id === current;
              return (
                <WorkspaceView
                  key={id}
                  ws={ws}
                  layout={l}
                  shown={shown}
                  phone={phone}
                  fake={fake}
                  ownKey={isWsCli(ws.agent) && WS_CLI[ws.agent].provider !== null && ownKeys.includes(WS_CLI[ws.agent].provider as ModelProvider)}
                  activity={activity[id] ?? {}}
                  labelOf={labelOf(ws, l)}
                  update={(fn) => updateLayout(id, fn)}
                  onActivity={(tabId, a, kind) => onActivity(id, tabId, a, kind)}
                  onShortcut={termShortcut}
                  onWorkspace={(w) => setWorkspaces((cur) => cur.map((x) => (x.id === w.id ? w : x)))}
                  sendToAgent={(text, o) => sendToAgent(id, text, o)}
                  onMenu={(from) => rowMenu(ws, from)}
                />
              );
            })}
          </>
        )}
      </section>
      {newOpen && (
        <NewWorkspaceDialog
          repos={repos}
          fromIssue={issuePrefill}
          onClose={() => {
            setNewOpen(false);
            setIssuePrefill(null);
          }}
          onCreated={(w) => {
            setNewOpen(false);
            setIssuePrefill(null);
            setWorkspaces((cur) => [w, ...cur]);
            open(w.id);
          }}
        />
      )}
      {jumpOpen && <JumpDialog workspaces={live} statusOf={statusOf} onClose={() => setJumpOpen(false)} onPick={(id) => {
        setJumpOpen(false);
        open(id);
      }} />}
      {phone && switcherOpen && (
        <CrewDialog open title={t('workspaces')} onClose={() => setSwitcherOpen(false)} testId="crew-ws-switcher-dialog">
          <div className="ui-modal-body cw-switcher-body">{list}</div>
        </CrewDialog>
      )}
      {renaming && (
        <RenameDialog
          ws={renaming}
          onClose={() => setRenaming(null)}
          onSave={async (name) => {
            const w = renaming;
            setRenaming(null);
            await patch(w, { name });
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        title={t('deleteTitle', { name: deleting?.name ?? '' })}
        body={t('deleteBody')}
        confirmLabel={t('delete')}
        cancelLabel={tc('form.cancel')}
        danger
        onConfirm={() => deleting && void remove(deleting)}
        onCancel={() => setDeleting(null)}
      />
      {menu && <ContextMenu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

function WorkspaceList({
  groups,
  archived,
  current,
  unread,
  statusOf,
  onOpen,
  onMenu,
}: {
  groups: Array<[string, WorkspaceDto[]]>;
  archived: WorkspaceDto[];
  current: string;
  unread: Set<string>;
  statusOf: (w: WorkspaceDto) => string;
  onOpen: (id: string) => void;
  onMenu: (w: WorkspaceDto, from: HTMLElement, x?: number, y?: number) => void;
}) {
  const t = useTranslations('crew.ide');
  const row = (w: WorkspaceDto) => {
    const status = statusOf(w);
    return (
      <li
        key={w.id}
        className="cw-ws"
        data-active={w.id === current ? 'true' : 'false'}
        data-unread={unread.has(w.id) ? 'true' : 'false'}
        data-status={status}
        data-testid="crew-ws-row"
        data-ws={w.id}
        onContextMenu={(e) => {
          e.preventDefault();
          onMenu(w, e.currentTarget, e.clientX, e.clientY);
        }}
      >
        <button type="button" className="cw-ws-main" aria-current={w.id === current ? 'true' : undefined} onClick={(e) => (w.status === 'archived' ? onMenu(w, e.currentTarget) : onOpen(w.id))}>
          <span className="cw-ws-name">{w.name}</span>
          <span className="cw-ws-meta">
            <span className="cw-mono">{w.branch.replace(/^crew\//, '')}</span>
          </span>
          <span className="cw-ws-state" data-testid="crew-ws-status" data-status={status}>
            <i className="cw-dot" data-activity={status} aria-hidden="true" />
            {t(`status.${status}`)}
            {status === 'failed' && w.error ? <span className="cw-ws-error"> · {w.error}</span> : null}
          </span>
          {w.status === 'creating' && <span className="cw-progress" role="progressbar" aria-label={t('status.creating')} />}
        </button>
        <button type="button" className="cw-icon-btn cw-ws-more" aria-label={t('moreFor', { name: w.name })} aria-haspopup="menu" onClick={(e) => onMenu(w, e.currentTarget)} data-testid="crew-ws-menu">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <circle cx="3.5" cy="8" r="1.3" fill="currentColor" />
            <circle cx="8" cy="8" r="1.3" fill="currentColor" />
            <circle cx="12.5" cy="8" r="1.3" fill="currentColor" />
          </svg>
        </button>
      </li>
    );
  };
  return (
    <nav className="cw-side-list" aria-label={t('workspaces')}>
      {groups.map(([repo, list]) => (
        <section key={repo} className="cw-repo" data-testid="crew-repo">
          <h2 className="cw-repo-name cw-mono">{repo}</h2>
          <ul className="cw-ws-list">{list.map(row)}</ul>
        </section>
      ))}
      {archived.length > 0 && (
        <details className="cw-archived">
          <summary>{t('archived', { n: archived.length })}</summary>
          <ul className="cw-ws-list">{archived.map(row)}</ul>
        </details>
      )}
    </nav>
  );
}

function WorkspaceView({
  ws,
  layout,
  shown,
  phone,
  fake,
  ownKey,
  activity,
  labelOf,
  update,
  onActivity,
  onShortcut,
  onWorkspace,
  sendToAgent,
  onMenu,
}: {
  ws: WorkspaceDto;
  layout: IdeLayout;
  shown: boolean;
  phone: boolean;
  fake: boolean;
  ownKey: boolean;
  activity: Record<string, Activity>;
  labelOf: (x: IdeTab) => string;
  update: (fn: (l: IdeLayout) => IdeLayout) => void;
  onActivity: (tabId: string, a: Activity, kind: IdeTab['kind']) => void;
  onShortcut: (e: KeyboardEvent) => boolean;
  onWorkspace: (w: WorkspaceDto) => void;
  sendToAgent: (text: string, opts?: { stay?: boolean }) => Promise<boolean>;
  onMenu: (from: HTMLElement) => void;
}) {
  const t = useTranslations('crew.ide');
  const tc = useTranslations('crew');
  const all = leaves(layout.root);
  const focusIdx = Math.max(0, all.findIndex((x) => x.id === layout.focus));
  const ready = ws.status === 'ready';
  // El chat se lee más seguido mientras el agente trabaja.
  const agentWorking = allTabs(layout).some((x) => x.kind === 'agent' && activity[x.id] === 'working');

  const render = (x: IdeTab, visible: boolean) => {
    if (x.kind === 'agent' || x.kind === 'terminal')
      return <CrewTerminal wsId={ws.id} tabId={x.id} kind={x.kind} resume={x.resume} fake={fake} visible={shown && visible} onActivity={(tabId, a) => onActivity(tabId, a, x.kind)} onShortcut={onShortcut} />;
    if (x.kind === 'changes') return <ChangesTab ws={ws} visible={shown && visible} sendToAgent={sendToAgent} />;
    if (x.kind === 'preview') return <PreviewTab ws={ws} visible={shown && visible} />;
    if (x.kind === 'files') return <FilesTab ws={ws} visible={shown && visible} />;
    if (x.kind === 'chat')
      return (
        <ChatTab
          ws={ws}
          visible={shown && visible}
          working={agentWorking}
          sendToAgent={(text) => sendToAgent(text, { stay: true })}
          onResume={(session) => update((l) => addTab(l, { ...newTab('agent'), resume: session }, leafOfTab(l, x.id)?.id ?? l.focus))}
        />
      );
    return <PrTab ws={ws} onWorkspace={onWorkspace} sendToAgent={sendToAgent} />;
  };

  return (
    <section className="cw-wsview" hidden={!shown} data-testid="crew-wsview" data-ws={ws.id} aria-label={ws.name}>
      <header className="cw-wsbar">
        <div className="cw-wsbar-text">
          <h2 className="cw-wsbar-name">{ws.name}</h2>
          <span className="cw-wsbar-meta">
            <span className="cw-mono" data-testid="crew-ws-branch">
              {ws.baseBranch} → {ws.branch}
            </span>
            <span aria-hidden="true"> · </span>
            {ws.agent === 'shell' ? t('agentShell') : tc(`agent.${ws.agent}`)}
            {ws.ghIssue && (
              <>
                <span aria-hidden="true"> · </span>
                <a href={`https://github.com/${ws.repo}/issues/${ws.ghIssue}`} target="_blank" rel="noopener noreferrer" data-testid="crew-ws-issue">
                  #{ws.ghIssue}
                </a>
              </>
            )}
            {ws.prUrl && (
              <>
                <span aria-hidden="true"> · </span>
                <a href={ws.prUrl} target="_blank" rel="noopener noreferrer">
                  {t('pr.number', { n: ws.prNumber ?? 0 })}
                </a>
              </>
            )}
          </span>
        </div>
        {ready && (
          <div className="cw-wsbar-actions">
            {!phone && (
              <>
                <button type="button" className="cw-icon-btn" aria-label={t('splitRight')} title={`${t('splitRight')} (Alt+Shift+D)`} onClick={() => update((l) => splitWith(l, newTab('terminal'), 'row'))} data-testid="crew-split-right">
                  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                    <rect x="2" y="3" width="12" height="10" stroke="currentColor" strokeWidth="1.4" fill="none" />
                    <path d="M8 3v10" stroke="currentColor" strokeWidth="1.4" />
                  </svg>
                </button>
                <button type="button" className="cw-icon-btn" aria-label={t('splitDown')} title={t('splitDown')} onClick={() => update((l) => splitWith(l, newTab('terminal'), 'col'))} data-testid="crew-split-down">
                  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                    <rect x="2" y="3" width="12" height="10" stroke="currentColor" strokeWidth="1.4" fill="none" />
                    <path d="M2 8h12" stroke="currentColor" strokeWidth="1.4" />
                  </svg>
                </button>
              </>
            )}
            <button type="button" className="cw-icon-btn" aria-label={t('moreFor', { name: ws.name })} aria-haspopup="menu" onClick={(e) => onMenu(e.currentTarget)}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <circle cx="3.5" cy="8" r="1.3" fill="currentColor" />
                <circle cx="8" cy="8" r="1.3" fill="currentColor" />
                <circle cx="12.5" cy="8" r="1.3" fill="currentColor" />
              </svg>
            </button>
          </div>
        )}
      </header>
      {ready && !fake && ws.agent !== 'shell' && !ownKey && <p className="ui-help cw-login-hint">{t('loginHint')}</p>}
      {ready && ws.seedPrompt && <SeedBar ws={ws} sendToAgent={sendToAgent} onWorkspace={onWorkspace} />}
      {ws.status === 'creating' ? (
        <div className="cw-main-empty" role="status" data-testid="crew-ws-creating">
          <span className="cw-progress cw-progress-wide" aria-hidden="true" />
          <p>{t('creatingBody')}</p>
        </div>
      ) : ws.status === 'failed' ? (
        <div className="cw-main-empty">
          <p className="ui-error" role="alert">
            {t('failedBody')}
          </p>
        </div>
      ) : (
        <>
          {phone && all.length > 1 && (
            <div className="cw-pane-switch" role="group" aria-label={t('panes')}>
              <button type="button" className="cw-icon-btn" aria-label={t('prevPane')} onClick={() => update((l) => cycleLeaf(l, -1))}>
                ‹
              </button>
              <span className="ui-help" data-testid="crew-pane-count">
                {t('paneOf', { n: focusIdx + 1, total: all.length })}
              </span>
              <button type="button" className="cw-icon-btn" aria-label={t('nextPane')} onClick={() => update((l) => cycleLeaf(l, 1))}>
                ›
              </button>
            </div>
          )}
          <IdePanes
            layout={layout}
            labelOf={labelOf}
            activity={activity}
            render={render}
            only={phone ? layout.focus : undefined}
            canSplit={!phone}
            actions={{
              activate: (id) => update((l) => activateTab(l, id)),
              close: (id) => update((l) => closeTab(l, id)),
              focusLeaf: (id) => update((l) => focusLeaf(l, id)),
              move: (id, leaf, edge) => update((l) => moveTab(l, id, leaf, edge)),
              ratio: (id, r) => update((l) => setRatio(l, id, r)),
              add: (kind: TabKind, leaf) => update((l) => addTab(l, newTab(kind), findLeaf(l, leaf) ? leaf : l.focus)),
            }}
          />
        </>
      )}
    </section>
  );
}

function Setup({ ready, connections, repos }: { ready: boolean; connections: number; repos: number }) {
  const t = useTranslations('crew.ide');
  return (
    <div className="cw-setup" data-testid="crew-ide-setup">
      <h2 className="cw-setup-title">{t('setupTitle')}</h2>
      <p className="cw-setup-lead">{!ready ? t('setupSandbox') : !connections ? t('setupGithub') : !repos ? t('setupRepos') : ''}</p>
      {ready && (
        <Link href="/app/fleet/settings" className="btn">
          {t('setupOpenFleet')}
        </Link>
      )}
    </div>
  );
}

/**
 * El pedido del issue se manda solo: queda en la VM y el agente arranca con él (la base lo vacía al quedar lista). Esta
 * barra queda para los workspaces de antes de eso, con el pedido todavía guardado: mandarlo o descartarlo lo vacía.
 */
function SeedBar({ ws, sendToAgent, onWorkspace }: { ws: WorkspaceDto; sendToAgent: (text: string) => Promise<boolean>; onWorkspace: (w: WorkspaceDto) => void }) {
  const t = useTranslations('crew.ide');
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const done = async () => {
    const r = await api<{ workspace: WorkspaceDto }>(`/api/crew/workspaces/${ws.id}`, { method: 'PATCH', json: { seedSent: true } });
    if (!r.ok) return setError(errorText(r.data.error));
    onWorkspace(r.data.workspace);
  };
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const ok = await sendToAgent(ws.seedPrompt);
    if (ok) await done();
    setBusy(false);
  };
  return (
    <div className="cw-seed" role="region" aria-label={t('seed.label')} data-testid="crew-ws-seed">
      <p className="cw-seed-text">{ws.ghIssue ? t('seed.fromGh', { number: ws.ghIssue }) : t('seed.fromTrack')}</p>
      <div className="cw-seed-actions">
        <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={busy} data-testid="crew-ws-seed-send">
          {t('seed.send')}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void done()} disabled={busy} data-testid="crew-ws-seed-dismiss">
          {t('seed.dismiss')}
        </button>
      </div>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function NewWorkspaceDialog({
  repos,
  fromIssue,
  onClose,
  onCreated,
}: {
  repos: RepoOption[];
  /** Desde un issue de Track (el link del panel Crew del issue): nombre y pedido salen de él. */
  fromIssue: CrewIssuePrefill | null;
  onClose: () => void;
  onCreated: (w: WorkspaceDto) => void;
}) {
  const t = useTranslations('crew.ide');
  const tc = useTranslations('crew');
  const errorText = useErrorText();
  const [repo, setRepo] = useState(repos[0]?.repo ?? '');
  const [name, setName] = useState(fromIssue?.title ?? '');
  // Desde un issue de GitHub del repo elegido: da el nombre, el pedido para el agente, y el PR lo cierra.
  const [ghIssue, setGhIssue] = useState<GhIssuePick | null>(null);
  const [picker, setPicker] = useState(false);
  const openRef = useRef<HTMLButtonElement>(null);
  const pickIssue = (issue: GhIssuePick) => {
    if (!name.trim() || name === ghIssue?.title) setName(issue.title.slice(0, WS_LIMITS.name));
    setGhIssue(issue);
    setPicker(false);
  };
  const unlinkIssue = () => {
    if (ghIssue && name === ghIssue.title.slice(0, WS_LIMITS.name)) setName('');
    setGhIssue(null);
  };
  const [base, setBase] = useState('');
  const [agent, setAgent] = useState<WsAgent>('claude-code');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !repo) return;
    setBusy(true);
    setError('');
    const r = await api<{ workspace: WorkspaceDto }>('/api/crew/workspaces', {
      method: 'POST',
      json: { repo, name: name.trim() || undefined, baseBranch: base.trim() || undefined, agent, trackIssueId: fromIssue?.issueId, githubIssue: ghIssue?.number },
    });
    setBusy(false);
    if (!r.ok) return setError(errorText(r.data.error));
    onCreated(r.data.workspace);
  };

  return (
    <CrewDialog open title={t('newTitle')} onClose={onClose} testId="crew-ws-dialog">
      <form onSubmit={submit}>
        <div className="ui-modal-body ui-fields">
          <label className="ui-field">
            <span className="label">{t('form.name')}</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={WS_LIMITS.name} name="name" placeholder={t('form.namePlaceholder')} autoFocus data-testid="crew-ws-name" />
          </label>
          <label className="ui-field">
            <span className="label">{tc('form.repo')}</span>
            <select
              className="input"
              value={repo}
              onChange={(e) => {
                setRepo(e.target.value);
                // El issue de GitHub es de un repo: cambiar de repo lo suelta.
                unlinkIssue();
                setPicker(false);
              }}
              name="repo"
              data-testid="crew-ws-repo"
            >
              {repos.map((r) => (
                <option key={r.repo} value={r.repo}>
                  {r.repo}
                </option>
              ))}
            </select>
          </label>
          {fromIssue ? (
            <p className="ui-help cw-from-issue" data-testid="crew-ws-from-issue">
              {tc('form.fromIssue', { identifier: fromIssue.identifier })}
            </p>
          ) : ghIssue ? (
            <div className="cw-gh-linked" data-testid="crew-ws-gh-linked" data-number={ghIssue.number}>
              <p className="ui-help">
                <a href={ghIssue.url} target="_blank" rel="noreferrer noopener">
                  {tc('form.fromGhIssue', { number: ghIssue.number })}
                </a>
              </p>
              <button type="button" className="btn btn-ghost cw-icon-btn" onClick={unlinkIssue} aria-label={tc('form.ghIssueRemove')} data-testid="crew-ws-gh-remove">
                <span aria-hidden="true">×</span>
              </button>
            </div>
          ) : picker && repo ? (
            <GhIssuePicker
              key={repo}
              repo={repo}
              onPick={pickIssue}
              onClose={() => {
                setPicker(false);
                requestAnimationFrame(() => openRef.current?.focus());
              }}
            />
          ) : (
            <button type="button" className="btn btn-ghost cw-gh-open" onClick={() => setPicker(true)} disabled={!repo} ref={openRef} data-testid="crew-ws-gh-open">
              {tc('form.ghIssue')}
            </button>
          )}
          <div className="cw-field-row">
            <label className="ui-field">
              <span className="label">{t('form.base')}</span>
              <input className="input cw-mono" value={base} onChange={(e) => setBase(e.target.value)} maxLength={LIMITS.branch} placeholder={tc('form.basePlaceholder')} name="baseBranch" autoComplete="off" spellCheck={false} />
            </label>
            <label className="ui-field">
              <span className="label">{t('form.agent')}</span>
              <select className="input" value={agent} onChange={(e) => setAgent(e.target.value as WsAgent)} name="agent" data-testid="crew-ws-agent">
                {WS_AGENTS.map((a) => (
                  <option key={a} value={a}>
                    {a === 'shell' ? t('agentShell') : tc(`agent.${a}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="ui-help">{t('form.hint')}</p>
          {error && (
            <p className="ui-error" role="alert" data-testid="crew-ws-form-error">
              {error}
            </p>
          )}
        </div>
        <div className="ui-modal-foot cw-dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            {tc('form.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !repo} data-testid="crew-ws-create">
            {busy ? t('form.creating') : t('form.create')}
          </button>
        </div>
      </form>
    </CrewDialog>
  );
}

function RenameDialog({ ws, onClose, onSave }: { ws: WorkspaceDto; onClose: () => void; onSave: (name: string) => void }) {
  const t = useTranslations('crew.ide');
  const tc = useTranslations('crew');
  const [name, setName] = useState(ws.name);
  return (
    <CrewDialog open title={t('rename')} onClose={onClose} testId="crew-ws-rename">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <div className="ui-modal-body ui-fields">
          <label className="ui-field">
            <span className="label">{t('form.name')}</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={WS_LIMITS.name} autoFocus data-testid="crew-ws-rename-input" />
          </label>
        </div>
        <div className="ui-modal-foot cw-dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            {tc('form.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim()} data-testid="crew-ws-rename-save">
            {t('save')}
          </button>
        </div>
      </form>
    </CrewDialog>
  );
}

/** Saltar a un workspace escribiendo parte del nombre, el repo o la rama (Cmd/Ctrl+J). */
function JumpDialog({ workspaces, statusOf, onClose, onPick }: { workspaces: WorkspaceDto[]; statusOf: (w: WorkspaceDto) => string; onClose: () => void; onPick: (id: string) => void }) {
  const t = useTranslations('crew.ide');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return workspaces.filter((w) => !n || `${w.name} ${w.repo} ${w.branch}`.toLowerCase().includes(n)).slice(0, 20);
  }, [q, workspaces]);
  useEffect(() => setSel(0), [q]);
  return (
    <CrewDialog open title={t('jump')} onClose={onClose} testId="crew-jump">
      <div className="ui-modal-body cw-jump">
        <input
          className="input"
          type="search"
          value={q}
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="cw-jump-list"
          aria-activedescendant={shown[sel] ? `cw-jump-${shown[sel].id}` : undefined}
          aria-label={t('jumpPlaceholder')}
          placeholder={t('jumpPlaceholder')}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setSel((s) => Math.min(shown.length - 1, s + 1));
            else if (e.key === 'ArrowUp') setSel((s) => Math.max(0, s - 1));
            else if (e.key === 'Enter' && shown[sel]) onPick(shown[sel].id);
            else return;
            e.preventDefault();
          }}
          data-testid="crew-jump-input"
        />
        <ul id="cw-jump-list" role="listbox" className="cw-jump-list" aria-label={t('workspaces')}>
          {shown.map((w, i) => (
            <li key={w.id} id={`cw-jump-${w.id}`} role="option" aria-selected={i === sel} className="cw-jump-item" onPointerEnter={() => setSel(i)} onClick={() => onPick(w.id)} data-testid="crew-jump-item">
              <span className="cw-ws-name">{w.name}</span>
              <span className="cw-ws-meta cw-mono">
                {w.repo} · {w.branch}
              </span>
              <span className="cw-ws-state">
                <i className="cw-dot" data-activity={statusOf(w)} aria-hidden="true" />
                {t(`status.${statusOf(w)}`)}
              </span>
            </li>
          ))}
          {!shown.length && <li className="ui-help cw-jump-empty">{t('jumpEmpty')}</li>}
        </ul>
      </div>
    </CrewDialog>
  );
}
