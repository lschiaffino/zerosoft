'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, useRouter } from '@/i18n/navigation';
import dynamic from 'next/dynamic';
import type { TrackCycleRow, TrackIssueTemplateRow, TrackStatusRow } from '@/lib/db';
import type { TrackIssueWithStatus, TrackProjectMeta } from '@/lib/track-data';
import type { TrackSavedView } from '@/lib/track-ux';
import { EMPTY_FILTERS, normalizeFilter } from '@/lib/track-filter';
import { formatDay, inversePatch, parseQuickTitle, type IssuePatch } from '@/lib/track-tasks';
import {
  BOARD_GROUPS,
  BOARD_ROW_GROUPS,
  BOARD_ONLY_GROUPS,
  ISSUE_SORTS,
  STATUS_NAME_KEY,
  TEAM_SCOPES,
  mergeGroupOrder,
  scopeStatusIds,
  type BoardGroupBy,
  type GroupPreset,
  type IssueGroupBy,
  type TeamScope,
} from '@/lib/track-views';
import {
  canonicalStatuses,
  countsByStatusName,
  expandStatusFilter,
  filterCompleted,
  listQuery,
  readListPrefs,
  remapToCanonical,
  stateFromParams,
  stateToParams,
  statusForTeam,
  viewPayload,
  viewSignature,
  viewToState,
  writeListPrefs,
  type ListLayout,
  type ListPrefs,
  type ListScope,
  type ViewState,
} from '@/lib/track-issue-list';
import EmptyState from '@/components/ui/EmptyState';
import IssueFilters from './IssueFilters';
import IssueDisplayOptions, { type CompletedWindow, type DisplayProp } from './IssueDisplayOptions';
import IssuesTable, { type OptionalColumn } from './IssuesTable';
import GroupedIssuesTable from './GroupedIssuesTable';
import { ROW_PROPS } from './IssueRowProps';
import SavedViewsMenu from './SavedViewsMenu';
import TrackIcon from './TrackIcon';
import { BulkBar, useIssueSelection } from './BulkEdit';
import { TrackToast, useToday } from './InlineEditors';
import { isPendingIssue, useCreateShortcut, useIssueStore, type IssueDraft, type ProjectMap } from './useIssueStore';
import { labelsForTeam, useWorkspaceLabels } from './LabelPicker';
import { rowTargetId, useTrackCommands } from './trackCommands';
import { pendingDeleteIds, pushNotice, pushUndo, scheduleDelete } from './trackUndo';
import { requestRename } from './InlineTitleEdit';
import { revealIssue } from './revealIssue';
import { requestMarkDuplicate, undoMarkDuplicate } from './duplicateApi';
import { requestConvertToProject } from './convertToProjectApi';
import { projectPath } from '@/lib/track-routes';
import { TRACK_ISSUES_CHANGED } from './trackEvents';
import { useTrackLive } from './useTrackLive';
import { releaseLabel, useReleases } from './useReleases';
import { ISSUES_PAGE_SIZE, useIssuePages } from './useIssuePages';
import { fetchViewIssues, viewCsv, viewCsvFilename, viewExportOrder, VIEW_EXPORT_MAX } from '@/lib/track-view-export';
import { downloadFile } from './planning/shared';
import { useListViews, useViewChannels, useViewSubscriptions, type ListViewsSource } from './useListViews';
import { buildTrackUiLabels } from './ui-labels';
import type { QuickIssueDefaults } from './QuickIssueModal';
import { issueCopyDefaults } from './issueCopy';

const IssuesBoard = dynamic(() => import('./IssuesBoard'));
const BoardLanes = dynamic(() => import('./BoardLanes'));
const IssuesCalendar = dynamic(() => import('./IssuesCalendar'));
const IssuesGantt = dynamic(() => import('./IssuesGantt'));
const QuickIssueModal = dynamic(() => import('./QuickIssueModal'));
const SaveViewDialog = dynamic(() => import('./SaveViewDialog'));

const ALL_PROPS: DisplayProp[] = ['id', 'priority', 'status', 'labels', 'cycle', 'milestone', 'release', 'due', 'assignee', 'project', 'estimate', 'links', 'status_time', 'created', 'updated'];
const SUBGROUP_SEP = '\u0001';
const DEFAULT_LAYOUTS: readonly ListLayout[] = ['list', 'board'];

/** Lo que la vista deja ver de una lista de issues (el cycle o el label de la página y los terminados). */
function inViewScope(list: TrackIssueWithStatus[], scope: Pick<ListScope, 'cycleId' | 'labelIds'>, completed: ListPrefs['completed'], today: string): TrackIssueWithStatus[] {
  // En la vista de un cycle, un issue que se pasó a otro cycle sale de la lista en el momento (el server ya no lo traería).
  let inScope = scope.cycleId ? list.filter((i) => i.cycle_id === scope.cycleId) : list;
  // En la página de un label, lo mismo con un issue al que le sacan el label.
  if (scope.labelIds?.length) {
    const want = new Set(scope.labelIds);
    inScope = inScope.filter((i) => labelIdsOf(i.labels).some((id) => want.has(id)));
  }
  return filterCompleted(inScope, completed, today);
}

/** Lo que la lista de un team suma a la lista común (Linear: la vista de un team). */
export interface TrackListTeam {
  projectId: string;
  /** URL de la página del team (/app/track/team/WEB): la vista se refleja en la URL. */
  href: string;
  cycles: Array<{ id: string; name: string; start_at: string; end_at: string }>;
  milestones: Array<{ id: string; name: string }>;
  templates: TrackIssueTemplateRow[];
  /** Vistas del team (las mías y las de equipo), del server. */
  views: TrackSavedView[];
  estimateScale?: string;
  /** Sub-teams del team (todos los niveles, los que ve quien mira): sus issues suben a la lista. */
  subTeamIds?: string[];
}

export interface TrackIssueListProps {
  /** De dónde salen los issues: project (planId), Mis issues (mine) o un team (projectId); vacío = todo el workspace. */
  scope: ListScope;
  /** Clave de la vista para recordar filtros y display por persona (localStorage) y sus vistas guardadas. */
  viewKey: string;
  userId: string;
  /** Agrupados que ofrece la lista. */
  groups: readonly IssueGroupBy[];
  defaults: Partial<ListPrefs> & { group: IssueGroupBy };
  /** Teams con status y miembros; si falta se piden a la API. */
  initialProjects?: TrackProjectMeta[];
  /** Teams donde se crea por defecto (p. ej. los del project); el primero es el elegido. */
  createTeamIds?: string[];
  /** Valores que lleva todo lo creado acá (project, asignado). */
  createDefaults?: { planId?: string; planName?: string; assigneeId?: string; cycleId?: string; labels?: Array<{ id: string; name: string; color: string }> };
  /** Milestones del project: agrupar y filtrar por milestone. */
  milestones?: Array<{ id: string; name: string }>;
  /** Pestañas de la página, a la izquierda de Filter y Display (cabecera compacta de Linear). */
  tabs?: ReactNode;
  /** action: un link en lugar de "Nuevo issue" (null, ninguno), para listas donde crear un issue no tiene sentido. */
  empty: { title: string; body?: string; action?: { label: string; href: string; testId?: string } | null };
  /** Cantidad de issues (contadores de pestañas). */
  onCount?: (n: number) => void;
  testId?: string;
  /** Diseños que ofrece Display (por defecto lista y tablero). */
  layouts?: readonly ListLayout[];
  /** Borrar en masa y con ⌘⌫ (owner/admin). */
  canDelete?: boolean;
  /** Vista de un team: pestañas All / Active / Backlog, vistas del team, calendario, cronograma y la URL. */
  team?: TrackListTeam;
  /** Vistas guardadas personales (listas que no son de un team). */
  personalViews?: boolean;
  /** Algo que reemplaza la lista (p. ej. Triage del team), con las pestañas a la vista. */
  override?: ReactNode;
  /** Pestañas al final de las del team (Triage). */
  tabsEnd?: ReactNode;
  /** Se eligió una pestaña de la lista (sale de lo que muestre `override`). */
  onListTab?: () => void;
  /** Params propios de la página que se mantienen en la URL (tab=triage). */
  extraParams?: Record<string, string>;
  /** Cambios de otros (en vivo): la página recarga lo suyo. */
  onLiveChange?: () => void;
  /**
   * Cycles de un team cuando la lista no es la de ese team (la vista de un cycle): el composer muestra el cycle,
   * y ⇧C, el menú de la fila y la barra de selección dejan pasar issues a otro cycle.
   */
  teamCycles?: { projectId: string; cycles: Array<{ id: string; name: string; start_at: string; end_at: string }> };
  /** Los issues cargados cambiaron (alta, edición, carga): para resúmenes de la página que salen de la lista. */
  onIssuesChange?: (issues: TrackIssueWithStatus[]) => void;
  /** C abre el composer (no con un panel encima). */
  createEnabled?: boolean;
}

/** El alta en línea lleva también los labels de la página (la de un label): no desaparece al crearlo. */
function withDefaultLabels(draft: IssueDraft, labels: Array<{ id: string }> | undefined): IssueDraft {
  if (!labels?.length) return draft;
  const have = draft.labels ?? [];
  const missing = labels.filter((l) => !have.some((h) => h.id === l.id)).map((l) => ({ id: l.id }));
  return missing.length ? { ...draft, labels: [...have, ...missing] } : draft;
}

/** Ids de los labels de un issue (la copia JSON de track_issues.labels). */
function labelIdsOf(raw: string | null | undefined): string[] {
  try {
    const list = JSON.parse(raw || '[]') as Array<{ id?: unknown }>;
    return Array.isArray(list) ? list.map((l) => (typeof l?.id === 'string' ? l.id : '')).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/**
 * Lista de issues compartida (como las de Linear), la misma en un team, un
 * project, My issues e Issues: Filter (F) y Display en la misma fila que las
 * pestañas; lista, tablero, calendario o cronograma; agrupar y sub-agrupar
 * con el total real de cada grupo (del server) y "Load more" sin tope;
 * ordenar (Manual para arrastrar); completados; vistas guardadas; selección
 * múltiple (X, Shift o ⌘ clic, en la lista y el tablero) con la barra de
 * abajo; atajos de una tecla y ⌘K; deshacer; cambios en vivo.
 *
 * Las filas, cards y grupos llevan los data-* de TrackIssueDnd (arrastrar a
 * grupos, columnas y al sidebar, reordenar con orden Manual) y la lista se
 * recarga con TRACK_ISSUES_CHANGED.
 */
export default function TrackIssueList({
  scope,
  viewKey,
  userId,
  groups,
  defaults,
  initialProjects,
  createTeamIds,
  createDefaults,
  milestones,
  tabs,
  empty,
  onCount,
  testId = 'track-issue-list',
  layouts = DEFAULT_LAYOUTS,
  canDelete = false,
  team,
  personalViews = true,
  override,
  tabsEnd,
  onListTab,
  extraParams,
  onLiveChange,
  onIssuesChange,
  teamCycles,
  createEnabled = true,
}: TrackIssueListProps) {
  const t = useTranslations('track');
  const tx = useTranslations('track.ux');
  const tc = useTranslations('track.ux.cmd');
  const tt = useTranslations('track.ux.team');
  const tl = useTranslations('track.list');
  const tn = useTranslations('trackList');
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialParams = useRef(searchParams);
  const today = useToday();
  const ui = useMemo(() => buildTrackUiLabels((k) => t(k)), [t]);
  const [notice, setNotice] = useState<string | null>(null);

  // ---------- Preferencias (filtros y display) y vista guardada activa ----------

  // Lo que se recuerda y se guarda en una vista: los agrupados de la lista y los que solo tiene el tablero.
  const savedGroups = useMemo<readonly IssueGroupBy[]>(() => [...groups, ...BOARD_ONLY_GROUPS.filter((g) => !groups.includes(g))], [groups]);

  const fallback: ListPrefs = useMemo(
    () => ({
      filters: EMPTY_FILTERS,
      group: defaults.group,
      subGroup: defaults.subGroup ?? 'none',
      sort: defaults.sort ?? 'manual',
      layout: defaults.layout ?? 'list',
      showSub: defaults.showSub ?? true,
      completed: defaults.completed ?? 'all',
      emptyGroups: defaults.emptyGroups ?? false,
      groupTotal: 'count',
      props: defaults.props ?? ['id', 'priority', 'labels', 'cycle', 'due', 'assignee', 'project'],
    }),
    [defaults.group, defaults.subGroup, defaults.sort, defaults.layout, defaults.showSub, defaults.completed, defaults.emptyGroups, defaults.props],
  );
  const [prefs, setPrefsState] = useState<ListPrefs>(fallback);
  const [prefsReady, setPrefsReady] = useState(false);
  const [teamScope, setTeamScope] = useState<TeamScope>('all');
  const [activeViewId, setActiveViewId] = useState<string | undefined>();
  const setPrefs = useCallback(
    (patch: Partial<ListPrefs>) => {
      setPrefsState((cur) => {
        const next = { ...cur, ...patch };
        writeListPrefs(viewKey, next);
        return next;
      });
    },
    [viewKey],
  );

  const viewsSource: ListViewsSource | null = team ? { kind: 'team', projectId: team.projectId } : personalViews ? { kind: 'personal', key: viewKey } : null;
  const lv = useListViews(viewsSource, userId, team?.views, {
    saved: tx('views.saved'),
    sharedOn: team ? tx('views.sharedOn') : tx('views.workspace.sharedOn'),
    sharedOff: tx('views.sharedOff'),
  });
  // Seguir una vista: aviso en el Inbox cuando un issue entra (lib/track-view-subscriptions).
  const viewSubs = useViewSubscriptions(viewsSource ? (team ? 'team' : 'list') : null, {
    on: (name) => tx('views.subscribedOn', { name }),
    off: (name) => tx('views.subscribedOff', { name }),
    error: tx('views.subscribeError'),
    slackOn: (name) => tx('views.slackOnDone', { name }),
    slackOff: (name) => tx('views.slackOffDone', { name }),
    slackSetup: tx('views.slackSetup'),
  });
  // Canal de Slack de una vista: publica ahí los issues nuevos (lib/track-view-slack-channels).
  const viewChannels = useViewChannels(viewsSource ? (team ? 'team' : 'list') : null, locale, {
    set: (view, channel) => tx('views.channelSetDone', { view, channel }),
    removed: (view) => tx('views.channelRemoved', { view }),
    error: tx('views.channelError'),
    privateTeam: tx('views.channelPrivate'),
  });

  const stateOf = (p: ListPrefs): ViewState => ({
    layout: p.layout,
    filters: p.filters,
    group: p.group,
    subGroup: p.subGroup ?? 'none',
    sort: p.sort,
    showSub: p.showSub,
    completed: p.completed,
    groupOrder: p.groupOrder ?? {},
  });
  const applyView = useCallback(
    (base: ListPrefs, view: TrackSavedView): ListPrefs => {
      const s = viewToState(view, savedGroups, fallback.group);
      return { ...base, ...s, layout: layouts.includes(s.layout) ? s.layout : 'list' };
    },
    [savedGroups, fallback.group, layouts],
  );

  // Al abrir: ?savedView= (link compartido o favorita) › estado en la URL (team) › vista por defecto (team) › lo recordado.
  useEffect(() => {
    if (prefsReady) return;
    const sp = initialParams.current;
    const linked = sp.get('savedView');
    if ((linked || team) && !lv.ready) return;
    let next = readListPrefs(viewKey, fallback, savedGroups);
    if (!layouts.includes(next.layout)) next = { ...next, layout: 'list' };
    let nextScope: TeamScope = 'all';
    let active: string | undefined;
    const linkedView = linked ? lv.views.find((v) => v.id === linked) : undefined;
    const fromUrl = team ? stateFromParams(sp, savedGroups) : null;
    if (linkedView) {
      next = applyView(next, linkedView);
      active = linkedView.id;
    } else if (fromUrl) {
      const { scope: s, ...rest } = fromUrl;
      next = { ...next, ...rest };
      if (rest.layout && !layouts.includes(rest.layout)) next.layout = 'list';
      nextScope = s ?? 'all';
    } else if (team) {
      const def = lv.views.find((v) => v.is_default);
      if (def) {
        next = applyView(next, def);
        active = def.id;
      }
    }
    setPrefsState(next);
    setTeamScope(nextScope);
    setActiveViewId(active);
    setPrefsReady(true);
  }, [prefsReady, lv.ready, lv.views, viewKey, fallback, savedGroups, layouts, team, applyView]);

  const activeView = lv.views.find((v) => v.id === activeViewId);
  const viewDirty = activeView ? viewSignature(stateOf(prefs)) !== viewSignature(stateOf(applyView(prefs, activeView))) : false;

  const selectView = (view: TrackSavedView) => {
    onListTab?.();
    setTeamScope('all');
    setPrefs(applyView(prefs, view));
    setActiveViewId(view.id);
  };

  // Una vista abierta desde el sidebar (favoritas) con la página ya cargada.
  const linkedView = searchParams.get('savedView');
  useEffect(() => {
    if (!prefsReady || !linkedView || linkedView === activeViewId) return;
    const found = lv.views.find((v) => v.id === linkedView);
    if (found) selectView(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedView, lv.views, prefsReady]);

  // ---------- Teams, miembros y labels ----------

  const [projects, setProjects] = useState<TrackProjectMeta[] | null>(initialProjects ?? null);
  useEffect(() => {
    if (initialProjects) return setProjects(initialProjects);
    let alive = true;
    void fetch('/api/track/projects?meta=1')
      .then((r) => (r.ok ? r.json() : { rows: [] }))
      .then((d: { rows: TrackProjectMeta[] }) => alive && setProjects(d.rows))
      .catch(() => alive && setProjects([]));
    return () => {
      alive = false;
    };
  }, [initialProjects]);

  const [labelsList] = useWorkspaceLabels(Boolean(team));
  const projectMap = useMemo<ProjectMap>(
    () =>
      Object.fromEntries(
        (projects ?? []).map((p) => [
          p.id,
          {
            ...p,
            labels: labelsList,
            ...(team && p.id === team.projectId
              ? { cycles: team.cycles, milestones: team.milestones, templates: team.templates }
              : teamCycles && p.id === teamCycles.projectId
                ? { cycles: teamCycles.cycles }
                : {}),
          },
        ]),
      ),
    [projects, labelsList, team, teamCycles],
  );
  const updatedLabel = useCallback(
    (what: string, count: number) => (count === 1 ? tx('undo.updatedOne', { id: what }) : tx('undo.updatedMany', { count })),
    [tx],
  );
  const store = useIssueStore([], projectMap, {
    saveError: ui.inline.saveError,
    createError: ui.inline.createError,
    noDoneStatus: ui.inline.noDoneStatus,
    updated: updatedLabel,
  });
  const { setIssues } = store;
  const allStatuses = useMemo(() => (projects ?? []).flatMap((p) => p.statuses), [projects]);

  // ---------- Agrupado y consulta ----------

  const listGroup: IssueGroupBy = groups.includes(prefs.group) ? prefs.group : groups[0];
  const boardGroups = savedGroups.filter((g) => (BOARD_GROUPS as readonly string[]).includes(g)) as BoardGroupBy[];
  const boardGroup: BoardGroupBy = (boardGroups as readonly string[]).includes(prefs.group) ? (prefs.group as BoardGroupBy) : 'status';
  // Tablero por padre: trae los sub-issues aunque Display los oculte (son lo que llena cada columna).
  const withSub = prefs.showSub || (prefs.layout === 'board' && boardGroup === 'parent');
  const subGroup: IssueGroupBy =
    prefs.layout === 'list' && listGroup !== 'none' && prefs.subGroup && prefs.subGroup !== listGroup && groups.includes(prefs.subGroup) ? prefs.subGroup : 'none';
  // Filas del tablero (swimlanes): el sub-agrupado de la vista, cuando es un campo de un solo valor por issue.
  const boardRowOptions = (BOARD_ROW_GROUPS as readonly IssueGroupBy[]).filter((g) => g !== boardGroup && (groups as readonly IssueGroupBy[]).includes(g));
  const boardRows: IssueGroupBy = prefs.layout === 'board' && prefs.subGroup && boardRowOptions.includes(prefs.subGroup) ? prefs.subGroup : 'none';
  const countGroup: IssueGroupBy = prefs.layout === 'list' ? listGroup : prefs.layout === 'board' ? boardGroup : 'none';

  // Orden propio de grupos y columnas (arrastrar el asa o el menú del encabezado), recordado por
  // vista y persona y guardado con la vista; ⌘Z lo vuelve atrás.
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  // ⌘Z solo vuelve atrás en la misma vista: con otra vista abierta (o la lista desmontada) no toca nada.
  const viewNow = useRef({ viewKey, activeViewId, mounted: true });
  viewNow.current = { viewKey, activeViewId, mounted: true };
  useEffect(() => {
    const ref = viewNow;
    return () => {
      ref.current.mounted = false;
    };
  }, []);
  const setGroupOrder = useCallback(
    (field: IssueGroupBy, keys: string[] | null) => {
      const before = prefsRef.current.groupOrder ?? {};
      const next = { ...before };
      if (keys) next[field] = mergeGroupOrder(keys, before[field]);
      else delete next[field];
      setPrefs({ groupOrder: next });
      const at = { viewKey: viewNow.current.viewKey, activeViewId: viewNow.current.activeViewId };
      const same = () => viewNow.current.mounted && viewNow.current.viewKey === at.viewKey && viewNow.current.activeViewId === at.activeViewId;
      pushUndo(
        tx('display.groupsReordered'),
        () => {
          if (same()) setPrefs({ groupOrder: before });
        },
        () => {
          if (same()) setPrefs({ groupOrder: next });
        },
      );
    },
    [setPrefs, tx],
  );

  // Team padre (como Linear): sus issues y los de sus sub-teams, salvo que Display lo apague.
  const hasSubTeams = Boolean(team?.subTeamIds?.length);
  const withSubTeams = hasSubTeams && prefs.subTeams !== false;
  const listScope = useMemo<ListScope>(() => (withSubTeams ? { ...scope, subTeams: true } : scope), [scope, withSubTeams]);
  const teamStatuses = team
    ? [team.projectId, ...(withSubTeams ? (team.subTeamIds ?? []) : [])].flatMap((id) => projectMap[id]?.statuses ?? [])
    : [];
  const scopeIds = team ? scopeStatusIds(teamStatuses, teamScope, true) : null;
  const scopeKey = scopeIds?.join(',') ?? '';
  const query = useMemo(
    () =>
      listQuery(listScope, { ...prefs.filters, rules: expandStatusFilter(prefs.filters.rules, allStatuses) }, prefs.sort, today, {
        statusIds: scopeKey ? scopeKey.split(',') : null,
        topLevel: !withSub,
        groupBy: countGroup,
        // Tablero con filas: el total real de cada fila sale del mismo conteo que el sub-agrupado de la lista.
        subGroupBy: boardRows !== 'none' ? boardRows : subGroup,
        completed: prefs.completed,
        // Created/updated se comparan en el día local: el offset va solo cuando hace falta (la query es la clave de la caché).
        tzOffset: prefs.filters.rules.some((r) => r.field === 'created' || r.field === 'updated') ? -new Date().getTimezoneOffset() : undefined,
      }),
    [listScope, prefs.filters, prefs.sort, withSub, prefs.completed, allStatuses, today, scopeKey, countGroup, subGroup, boardRows],
  );
  const issuesRef = useRef(store.issues);
  issuesRef.current = store.issues;
  const issuesChangeRef = useRef(onIssuesChange);
  issuesChangeRef.current = onIssuesChange;
  useEffect(() => {
    issuesChangeRef.current?.(store.issues);
  }, [store.issues]);
  const pages = useIssuePages(query, setIssues, { enabled: prefsReady && projects !== null, loaded: () => issuesRef.current.length });
  const { reload } = pages;

  // Cambios de otros (en vivo) y de esta pestaña (arrastres, ⌘K, composer global).
  const liveRef = useRef(onLiveChange);
  liveRef.current = onLiveChange;
  useTrackLive(
    // Con sub-teams los cambios pueden venir de cualquiera de ellos: se escucha el workspace.
    scope.projectId && !withSubTeams ? { projectId: scope.projectId } : { workspace: true },
    () => {
      void reload();
      liveRef.current?.();
    },
    { enabled: prefsReady },
  );
  useEffect(() => {
    const onChanged = () => void reload();
    window.addEventListener(TRACK_ISSUES_CHANGED, onChanged);
    return () => window.removeEventListener(TRACK_ISSUES_CHANGED, onChanged);
  }, [reload]);

  const visible = useMemo(
    () => inViewScope(store.issues, { cycleId: scope.cycleId, labelIds: scope.labelIds }, prefs.completed, today),
    [store.issues, prefs.completed, today, scope.cycleId, scope.labelIds],
  );
  const shownTotal = pages.hasMore ? pages.total : visible.length;
  useEffect(() => {
    onCount?.(shownTotal);
  }, [shownTotal, onCount]);

  // Un solo team en la lista: status por id (grupos vacíos, arrastrar entre status). Varios: por nombre.
  const teamIds = useMemo(() => {
    const ids = new Set(store.issues.map((i) => i.project_id));
    for (const id of createTeamIds ?? []) ids.add(id);
    if (scope.projectId) ids.add(scope.projectId);
    return [...ids];
  }, [store.issues, createTeamIds, scope.projectId]);
  const singleTeam = teamIds.length === 1 ? (projects ?? []).find((p) => p.id === teamIds[0]) : undefined;
  const scopeProjects = useMemo(() => {
    const list = (projects ?? []).filter((p) => teamIds.includes(p.id));
    return list.length ? list : (projects ?? []);
  }, [projects, teamIds]);
  const statusOptions = useMemo(() => (singleTeam ? singleTeam.statuses : canonicalStatuses(scopeProjects.flatMap((p) => p.statuses))), [singleTeam, scopeProjects]);
  const members = useMemo(() => {
    const seen = new Map<string, TrackProjectMeta['members'][number]>();
    (projects ?? []).forEach((p) => p.members.forEach((m) => seen.set(m.id, m)));
    return [...seen.values()];
  }, [projects]);
  const cycles = useMemo(() => {
    if (team) return team.cycles as unknown as TrackCycleRow[];
    if (teamCycles) return teamCycles.cycles as unknown as TrackCycleRow[];
    const seen = new Map<string, TrackCycleRow>();
    for (const i of store.issues) if (i.cycle_id && i.cycle_name) seen.set(i.cycle_id, { id: i.cycle_id, name: i.cycle_name } as TrackCycleRow);
    return [...seen.values()];
  }, [store.issues, team, teamCycles]);
  // Projects del workspace para el filtro (no solo los de los issues cargados); en la pestaña de un project no hace falta.
  const [workspacePlans, setWorkspacePlans] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (scope.planId) return;
    let alive = true;
    fetch('/api/track/plans')
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: Array<{ id: string; name: string }> }>) : null))
      .then((d) => {
        if (alive && d) setWorkspacePlans(d.rows.map((p) => ({ id: p.id, name: p.name })));
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [scope.planId]);
  const plans = useMemo(() => {
    const seen = new Map<string, { id: string; name: string }>();
    for (const p of workspacePlans) seen.set(p.id, p);
    for (const i of store.issues) if (i.plan_id && i.plan_name) seen.set(i.plan_id, { id: i.plan_id, name: i.plan_name });
    return [...seen.values()];
  }, [store.issues, workspacePlans]);
  const projectNames = useMemo(() => Object.fromEntries((projects ?? []).map((p) => [p.id, p.name])), [projects]);
  const cmdLabels = useMemo(() => (team ? labelsForTeam(labelsList, team.projectId) : labelsList), [labelsList, team]);
  const filterMilestones = milestones ?? team?.milestones;
  // Releases (lib/track-releases): los de este team, o de los teams que ve la persona en las listas de varios.
  const allReleases = useReleases();
  const releases = useMemo(
    () => (scope.projectId ? allReleases.filter((r) => r.project_id === scope.projectId) : allReleases),
    [allReleases, scope.projectId],
  );
  // Agrupado por release: los releases de los teams que se ven en la vista (el de la página, o los de los
  // issues cargados en las de varios teams) son grupos aunque estén vacíos, para soltarles issues.
  const viewTeams = useMemo(() => new Set(store.issues.map((i) => i.project_id)), [store.issues]);
  // Con issues de varios teams, el grupo lleva el team (dos teams pueden tener un "2.0").
  const groupReleases = useMemo(() => {
    if (scope.projectId) return releases;
    const several = viewTeams.size > 1;
    return releases.filter((r) => viewTeams.has(r.project_id)).map((r) => ({ ...r, team: several ? r.team_name : undefined }));
  }, [releases, scope.projectId, viewTeams]);
  // Con varios teams, el team al lado (dos teams pueden tener un "2.0").
  const filterReleases = useMemo(
    () => releases.map((r) => ({ id: r.id, name: scope.projectId ? releaseLabel(r) : `${releaseLabel(r)} · ${r.team_name}` })),
    [releases, scope.projectId],
  );

  // Totales del server con las claves de los grupos (status de varios teams: por nombre).
  const byName = !singleTeam;
  const keyFor = useCallback(
    (field: IssueGroupBy, raw: string) => {
      if (field !== 'status' || !byName) return raw;
      const name = allStatuses.find((s) => s.id === raw)?.name;
      return name !== undefined ? `${STATUS_NAME_KEY}${name.toLowerCase()}` : raw;
    },
    [byName, allStatuses],
  );
  // Totales del server (issues o suma de estimaciones) con las claves de los grupos que se ven.
  const groupTotalsOf = useCallback(
    (raw: Record<string, number> | undefined) => {
      if (!pages.hasMore || !raw) return undefined;
      if (countGroup === 'status' && byName) return countsByStatusName(raw, allStatuses, STATUS_NAME_KEY);
      return raw;
    },
    [pages.hasMore, countGroup, byName, allStatuses],
  );
  const subTotalsOf = useCallback(
    (raw: Record<string, number> | undefined) => {
      if (!pages.hasMore || !raw || subGroup === 'none') return undefined;
      const out: Record<string, number> = {};
      for (const [k, n] of Object.entries(raw)) {
        const [g, s] = k.split(SUBGROUP_SEP);
        const key = `${keyFor(listGroup, g)}${SUBGROUP_SEP}${keyFor(subGroup, s ?? '')}`;
        out[key] = (out[key] ?? 0) + n;
      }
      return out;
    },
    [pages.hasMore, subGroup, listGroup, keyFor],
  );
  const groupCounts = useMemo(() => groupTotalsOf(pages.counts.groupCounts), [groupTotalsOf, pages.counts.groupCounts]);
  const subCounts = useMemo(() => subTotalsOf(pages.counts.subGroupCounts), [subTotalsOf, pages.counts.subGroupCounts]);
  const byEstimate = prefs.groupTotal === 'estimate';
  const groupEstimates = useMemo(
    () => (byEstimate ? { counts: groupTotalsOf(pages.counts.groupEstimates), subCounts: subTotalsOf(pages.counts.subGroupEstimates) } : undefined),
    [byEstimate, groupTotalsOf, subTotalsOf, pages.counts.groupEstimates, pages.counts.subGroupEstimates],
  );

  // ---------- Selección, borrar y edición masiva ----------

  const orderedIds = useMemo(() => visible.map((i) => i.id), [visible]);
  const selection = useIssueSelection(orderedIds);
  // Como "Add to release…" de ⌘K: los seleccionados son de un mismo team que tiene releases.
  const canRelease = useMemo(() => {
    if (!selection.selected.size) return false;
    const teams = new Set(store.issues.filter((i) => selection.selected.has(i.id)).map((i) => i.project_id));
    const only = teams.size === 1 ? [...teams][0] : null;
    return Boolean(only && releases.some((r) => r.project_id === only));
  }, [selection.selected, store.issues, releases]);

  // Borrar con ventana para deshacer (barra, ⌘K o ⌘⌫): salen de la lista al
  // instante y el DELETE se manda cuando vence el toast.
  const deleteIssues = (ids: string[]) => {
    if (ids.length === 0) return;
    const snapshot = store.issues;
    const gone = new Set(ids);
    setIssues((list) => list.filter((i) => !gone.has(i.id)));
    pages.adjustTotal(-ids.length);
    selection.clear();
    const first = snapshot.find((i) => i.id === ids[0]);
    scheduleDelete({
      ids,
      label: ids.length === 1 ? tx('undo.deleted', { id: first?.identifier ?? '' }) : tx('undo.deletedMany', { count: ids.length }),
      commit: async (keepalive) => {
        const res = await fetch('/api/track/issues/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', issueIds: ids }),
          keepalive,
        }).catch(() => null);
        if (!res?.ok) setNotice(t('bulk.error'));
      },
      restore: () => {
        setIssues(snapshot);
        pages.adjustTotal(ids.length);
      },
    });
  };

  // ---------- Alta ----------

  // En el team de la vista (o el primero del project), con el alcance de la vista.
  const defaultTeam = (createTeamIds ?? []).find((id) => projectMap[id]) ?? scope.projectId ?? (projects ?? [])[0]?.id ?? '';
  const quickTeams = useMemo(() => {
    const ids = createTeamIds?.length ? createTeamIds : scope.projectId ? [scope.projectId] : (projects ?? []).map((p) => p.id);
    return (projects ?? []).filter((p) => ids.includes(p.id)).map((p) => ({ id: p.id, name: p.name }));
  }, [createTeamIds, scope.projectId, projects]);
  const create = (projectId: string, draft: IssueDraft) =>
    store.create(projectId, { planId: createDefaults?.planId, assigneeId: createDefaults?.assigneeId, cycleId: createDefaults?.cycleId, ...draft }, prefs.sort).then((created) => {
      if (created) {
        pages.adjustTotal(1);
        // Queda donde lo pone el orden de la vista (Manual: abajo de su grupo); se lo trae a la vista y se marca.
        if (!isPendingIssue(created)) revealIssue(created.id, () => pushNotice(tx('created.offscreen', { id: created.identifier })));
        // Copia con sub-issues: los creó el servidor debajo de la copia; la lista se vuelve a pedir para mostrarlos.
        if (draft.copySubIssuesOf && !isPendingIssue(created)) void reload();
      }
      return created;
    });
  const fromPreset = (preset: GroupPreset, projectId: string): Partial<IssueDraft> => {
    const { statusName, ...rest } = preset;
    const out: Partial<IssueDraft> = { ...rest };
    if (statusName) {
      const category = allStatuses.find((s) => s.name.toLowerCase() === statusName.toLowerCase())?.category;
      out.statusId = statusForTeam(projectMap[projectId]?.statuses ?? [], statusName, category) ?? undefined;
    }
    return out;
  };
  const quickCreate = (raw: string, preset: GroupPreset, projectId: string) => {
    const parsed = parseQuickTitle(raw, today);
    const teamId = projectId || defaultTeam;
    if (!parsed.title || !teamId) return;
    const extra = fromPreset(preset, teamId);
    void create(teamId, withDefaultLabels({ ...extra, title: parsed.title, priority: parsed.priority ?? extra.priority, dueDate: parsed.dueDate }, createDefaults?.labels));
  };

  const [composer, setComposer] = useState<QuickIssueDefaults | null>(null);
  const openComposer = (preset: GroupPreset = {}, more: Partial<QuickIssueDefaults> = {}) => {
    const teamId = more.projectId ?? defaultTeam;
    const extra = fromPreset(preset, teamId);
    setComposer({
      projectId: teamId || undefined,
      statusId: extra.statusId ?? undefined,
      priority: extra.priority,
      assigneeId: extra.assigneeId ?? createDefaults?.assigneeId,
      planId: extra.planId ?? createDefaults?.planId,
      planName: createDefaults?.planName,
      planMilestoneId: extra.planMilestoneId ?? null,
      cycleId: extra.cycleId ?? createDefaults?.cycleId,
      labels: createDefaults?.labels,
      ...more,
    });
  };
  useCreateShortcut(() => openComposer(), Boolean(projects?.length) && !composer && createEnabled && !override);

  const editing = {
    projects: projectMap,
    onUpdate: (issueId: string, patch: IssuePatch) => void store.update(issueId, patch),
    onToggleDone: (issue: TrackIssueWithStatus) => void store.toggleDone(issue),
    ui,
    today,
  };

  // ⌘K › Export view as CSV (como Linear): toda la consulta de la vista, no solo lo cargado, en el orden en que
  // se ve (grupos en su orden propio). Mismas columnas que el export del workspace.
  const exportViewCsv = async () => {
    let res: { rows: TrackIssueWithStatus[]; total: number };
    try {
      res = await fetchViewIssues(async (page) => {
        const r = await fetch(`/api/track/issues?${query}&page=${page}&pageSize=${ISSUES_PAGE_SIZE}`);
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as { rows: TrackIssueWithStatus[]; total: number };
      }, ISSUES_PAGE_SIZE);
    } catch {
      pushNotice(tx('views.exportError'));
      return;
    }
    const hidden = pendingDeleteIds();
    const rows = inViewScope(res.rows.filter((i) => !hidden.has(i.id)), { cycleId: scope.cycleId, labelIds: scope.labelIds }, prefs.completed, today);
    if (!rows.length) {
      pushNotice(tx('views.exportEmpty'));
      return;
    }
    const onBoard = prefs.layout === 'board';
    const groupBy: IssueGroupBy = onBoard ? boardGroup : prefs.layout === 'list' ? listGroup : 'none';
    // El tablero de varios teams junta los status por nombre en columnas canónicas: se ordena igual que él.
    const canonical = onBoard && !singleTeam;
    const grouped = canonical ? remapToCanonical(rows, board.statuses) : rows;
    const byId = new Map(rows.map((i) => [i.id, i]));
    const ordered = viewExportOrder(grouped, {
      groupBy,
      subGroupBy: onBoard ? boardRows : subGroup,
      groupOrder: groupBy === 'none' ? undefined : prefs.groupOrder?.[groupBy],
      ctx: {
        statuses: (onBoard ? board.statuses : singleTeam?.statuses) as TrackStatusRow[] | undefined,
        statusByName: !onBoard && !singleTeam,
        activeFirst: !onBoard,
        projectNames,
        milestones,
        releases: groupReleases,
        today,
      },
    }).map((i) => byId.get(i.id) ?? i);
    const name = activeView?.name ?? (team ? projectNames[team.projectId] : '') ?? '';
    downloadFile(viewCsvFilename(name, today), `\uFEFF${viewCsv(ordered, (id) => projectNames[id] ?? '')}`, 'text/csv;charset=utf-8');
    pushNotice(
      res.total > VIEW_EXPORT_MAX
        ? tx('views.exportCapped', { count: ordered.length, total: res.total })
        : tx('views.exportDone', { count: ordered.length }),
    );
  };

  // ---------- ⌘K y atajos de una tecla (selección › fila activa › bajo el mouse) ----------

  useTrackCommands({
    enabled: prefsReady && !override,
    lookup: (id) => store.issues.find((i) => i.id === id),
    getTargets: () => {
      if (selection.selected.size > 0) return store.issues.filter((i) => selection.selected.has(i.id));
      const id = rowTargetId();
      const row = id ? store.issues.find((i) => i.id === id) : null;
      return row ? [row] : [];
    },
    data: {
      statuses: allStatuses,
      members,
      labels: cmdLabels,
      cycles: team ? team.cycles : (teamCycles?.cycles ?? []),
      milestones: team ? team.milestones : [],
      releases,
      priorities: ui.priorities,
      meId: userId,
      today,
      estimateScale: team?.estimateScale,
    },
    handlers: {
      apply: (targets, patch) => void store.updateMany(targets.map((i) => i.id), patch),
      // ⌘⇧O sobre una fila: el composer con el padre, encima de la lista (sin navegar), como Linear.
      createSubIssue: (parent) =>
        openComposer({}, { projectId: parent.project_id, parentId: parent.id, parentLabel: parent.identifier, priority: parent.priority }),
      // "Make a copy…": el composer con lo del issue, encima de la lista; se crea al confirmar.
      makeCopy: (issue) => openComposer({}, issueCopyDefaults(issue)),
      // R: el título se edita en la fila (o la tarjeta), sin abrir el issue.
      // Con la vista rápida abierta, su R renombra ahí (la fila de atrás queda tapada).
      rename: (issue) => {
        if (!document.querySelector('[data-track-peek]')) requestRename(issue.id);
      },
      remove: canDelete ? (targets) => deleteIssues(targets.map((i) => i.id)) : undefined,
      open: (issue) => router.push(`/app/track/issues/${issue.id}`),
      // Mover de team y archivar sacan los issues de esta lista (como en Linear).
      moveToTeam: (targets, teamId) =>
        void (async () => {
          let last: { identifier: string } | null = null;
          for (const target of targets) {
            const res = await fetch(`/api/track/issues/${target.id}/move`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ teamId }),
            }).catch(() => null);
            if (res?.ok) last = (await res.json()) as { identifier: string };
          }
          selection.clear();
          await reload();
          if (last) pushNotice(tx('side.moved', { team: last.identifier.replace(/-\d+$/, ''), id: last.identifier }));
          else setNotice(tx('side.moveError'));
        })(),
      archive: (targets) =>
        void (async () => {
          const ids = targets.map((i) => i.id);
          const res = await fetch('/api/track/archive', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ issueIds: ids, archive: true }),
          }).catch(() => null);
          if (!res?.ok) {
            setNotice(t('errors.generic'));
            return;
          }
          selection.clear();
          await reload();
          pushUndo(tx('side.archivedNotice', { id: targets.length === 1 ? targets[0].identifier : String(targets.length) }), async () => {
            await fetch('/api/track/archive', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ issueIds: ids }),
            }).catch(() => null);
            await reload();
          });
        })(),
      // Como Linear: estado Duplicate, relación y suscriptos al original; ⌘Z lo deshace.
      markDuplicate: (target, canonical) =>
        void (async () => {
          const res = await requestMarkDuplicate(target.id, canonical.id);
          if (!res.ok) {
            setNotice(tx('dup.error'));
            return;
          }
          await reload();
          const previous = res.previousOriginalId;
          pushUndo(
            tc('markedDuplicate', { id: target.identifier, of: canonical.identifier }),
            async () => {
              if (!(await undoMarkDuplicate(target.id, previous)).ok) setNotice(tx('dup.error'));
              await reload();
            },
            async () => {
              await requestMarkDuplicate(target.id, canonical.id);
              await reload();
            },
          );
        })(),
      // "Convert to project" (Linear): crea el project con lo del issue y abre su página.
      convertToProject: (target) =>
        void (async () => {
          const res = await requestConvertToProject(target.id);
          if (!res.ok) {
            setNotice(tx('convertError'));
            return;
          }
          router.push(projectPath(res.plan.id));
        })(),
    },
    t: (k, v) => tc(k, v),
    formatDay: (iso) => formatDay(iso, locale, today),
    // ⌘K en la vista: exportarla a CSV y, si es una vista guardada, seguirla (Linear: "Subscribe to view").
    viewContext: () => {
      if (pages.state !== 'ok') return null;
      const exportAction = {
        id: 'view-export-csv',
        label: tx('views.exportCsv'),
        keywords: 'export csv download spreadsheet excel view exportar descargar planilla vista exportar baixar planilha',
        icon: { kind: 'glyph' as const, name: 'open' as const },
        run: () => void exportViewCsv(),
      };
      // Fuera de una vista guardada aparece al tipear ("export", "csv"): la paleta vacía sigue siendo la de siempre.
      if (!activeView) return { title: tx('views.thisView'), actions: [{ ...exportAction, searchOnly: true }] };
      const on = viewSubs.isSubscribed(activeView.id);
      return {
        title: activeView.name,
        actions: [
          {
            id: 'view-subscription',
            label: on ? tx('views.unsubscribe') : tx('views.subscribe'),
            keywords: 'subscribe unsubscribe follow notify view vista suscribirse seguir',
            icon: { kind: 'glyph', name: 'bell' },
            run: () => void viewSubs.toggle(activeView.id, !on, activeView.name),
          },
          exportAction,
        ],
      };
    },
  });

  // ⌘B alterna lista y tablero, como en Linear.
  useEffect(() => {
    if (!layouts.includes('board')) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'b') return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      e.preventDefault();
      setPrefsState((cur) => {
        const next = { ...cur, layout: (cur.layout === 'board' ? 'list' : 'board') as ListLayout };
        writeListPrefs(viewKey, next);
        return next;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [layouts, viewKey]);

  // ---------- URL del team ----------

  const extraKey = JSON.stringify(extraParams ?? {});
  useEffect(() => {
    if (!team || !prefsReady) return;
    const sp = stateToParams({ ...stateOf(prefs), scope: teamScope }, { group: fallback.group, sort: fallback.sort });
    // El link de la vista solo mientras no se cambió nada (si no, mandan los filtros).
    if (activeViewId && !viewDirty) sp.set('savedView', activeViewId);
    for (const [k, v] of Object.entries(JSON.parse(extraKey) as Record<string, string>)) sp.set(k, v);
    // Pedidos de una sola vez que lee otro componente (?newIssue=1 lo toma TrackShortcuts, que hidrata
    // después dentro de un Suspense): no se pisan al escribir el estado de la lista.
    const current = new URLSearchParams(window.location.search);
    for (const k of ['newIssue']) {
      const v = current.get(k);
      if (v !== null) sp.set(k, v);
    }
    const qs = sp.toString();
    if (window.location.search.replace(/^\?/, '') === qs) return;
    router.replace(`${team.href}?${qs}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team?.href, prefsReady, prefs, teamScope, activeViewId, viewDirty, extraKey]);

  // ---------- Vistas guardadas ----------

  const [saveOpen, setSaveOpen] = useState(false);
  const viewAction = (fn: () => Promise<unknown>) => {
    fn().catch(() => setNotice(t('errors.generic')));
  };
  const viewHref = team?.href ?? (typeof window === 'undefined' ? '' : window.location.pathname.replace(/^\/(en|es|pt)(?=\/)/, ''));
  const savedViewsMenu = viewsSource ? (
    <SavedViewsMenu
      views={lv.views}
      activeViewId={activeViewId}
      userId={userId}
      dirty={viewDirty}
      personal={!team}
      shareable={lv.shareable}
      onSelect={selectView}
      onSetDefault={(id) =>
        viewAction(async () => {
          await lv.setDefault(id);
          setActiveViewId(id);
        })
      }
      onRename={(id, name) => viewAction(() => lv.rename(id, name))}
      onDelete={(id) =>
        viewAction(async () => {
          await lv.remove(id);
          if (activeViewId === id) setActiveViewId(undefined);
        })
      }
      onToggleShared={(id, shared) => viewAction(() => lv.setShared(id, shared))}
      onToggleFavorite={(id, favorite) => viewAction(() => lv.setFavorite(id, favorite))}
      onUpdate={(id) => viewAction(() => lv.update(id, viewPayload(stateOf(prefs))))}
      isSubscribed={viewSubs.isSubscribed}
      onToggleSubscribed={(view, on) => void viewSubs.toggle(view.id, on, view.name)}
      isSlack={viewSubs.isSlack}
      onToggleSlack={(view, on) => void viewSubs.toggleSlack(view.id, on, view.name)}
      channels={viewChannels}
      onExport={pages.state === 'ok' ? () => void exportViewCsv() : undefined}
      onCopyLink={(id) => {
        const url = new URL(`${viewHref}?savedView=${id}`, window.location.origin).toString();
        void navigator.clipboard?.writeText(url).catch(() => undefined);
        pushNotice(tx('views.linkCopied'));
      }}
      defaultOpen={initialParams.current.get('views') === '1'}
      labels={{
        title: t('savedViews.title'),
        empty: t('savedViews.empty'),
        default: t('savedViews.default'),
        rename: t('savedViews.rename'),
        delete: t('savedViews.delete'),
      }}
    />
  ) : null;

  // ---------- Tablero, calendario y cronograma ----------

  const tableLabels = {
    identifier: t('issues.identifier'),
    title: t('issues.title'),
    status: t('issues.status'),
    priority: t('issues.priority'),
    assignee: t('issues.assignee'),
    cycle: t('issues.cycle'),
    created: t('issues.created'),
    dueDate: t('issues.dueDate'),
    labels: t('issues.labels'),
    noAssignee: t('issues.noAssignee'),
    empty: prefs.filters.rules.length || prefs.filters.q ? t('project.noMatches') : empty.title,
    hasSubtasks: t('subtasks.hasSubtasks'),
    project: t('quick.project'),
    properties: tx('display.properties'),
  };
  // Las que arrancan ocultas (created y las compactas) se muestran solo si están en Display.
  const shown = prefs.props.filter((p): p is OptionalColumn => p !== 'status');
  // La columna Team solo tiene sentido en un team con sus sub-teams a la vista.
  const availableProps = team ? ALL_PROPS.filter((p) => (p !== 'project' || withSubTeams) && p !== 'status') : ALL_PROPS;
  const hidden: OptionalColumn[] = (['id', 'priority', 'labels', 'cycle', 'due', 'assignee', 'project', 'created', ...ROW_PROPS] as const).filter(
    (p) => !prefs.props.includes(p),
  );
  if (singleTeam && !hidden.includes('project')) hidden.push('project');
  // Un team sin cycles no muestra la columna (salvo que se filtre por cycle).
  if (team && team.cycles.length === 0 && !prefs.filters.rules.some((r) => r.field === 'cycle') && !hidden.includes('cycle')) hidden.push('cycle');

  // Tablero con varios teams: una columna por nombre de status (el status de cada team se mapea al primero con ese nombre).
  const board = useMemo(() => {
    if (singleTeam) return { issues: visible, statuses: singleTeam.statuses };
    const statuses = canonicalStatuses(scopeProjects.flatMap((p) => p.statuses));
    return { issues: remapToCanonical(visible, statuses), statuses };
  }, [singleTeam, visible, scopeProjects]);
  const boardTotalsOf = useCallback(
    (raw: Record<string, number> | undefined) => {
      if (!pages.hasMore || !raw) return undefined;
      if (boardGroup !== 'status' || singleTeam) return raw;
      const named = countsByStatusName(raw, allStatuses, STATUS_NAME_KEY);
      return Object.fromEntries(board.statuses.map((s) => [s.id, named[`${STATUS_NAME_KEY}${s.name.toLowerCase()}`] ?? 0]));
    },
    [pages.hasMore, boardGroup, singleTeam, allStatuses, board.statuses],
  );
  // Filas del tablero: el total real de cada fila (suma de sus celdas), aunque falte cargar páginas.
  const laneTotalsOf = useCallback(
    (raw: Record<string, number> | undefined) => {
      if (!pages.hasMore || !raw || boardRows === 'none') return undefined;
      // Filas por estado con varios teams: los estados se juntan por nombre, como las columnas.
      const laneKey = (id: string) => {
        if (boardRows !== 'status' || singleTeam) return id;
        const name = allStatuses.find((x) => x.id === id)?.name.toLowerCase();
        return board.statuses.find((x) => x.name.toLowerCase() === name)?.id ?? id;
      };
      const out: Record<string, number> = {};
      for (const [k, n] of Object.entries(raw)) {
        const key = laneKey(k.split(SUBGROUP_SEP)[1] ?? '');
        out[key] = (out[key] ?? 0) + n;
      }
      return out;
    },
    [pages.hasMore, boardRows, singleTeam, allStatuses, board.statuses],
  );
  const boardCounts = useMemo(() => boardTotalsOf(pages.counts.groupCounts), [boardTotalsOf, pages.counts.groupCounts]);
  const laneCounts = useMemo(() => laneTotalsOf(pages.counts.subGroupCounts), [laneTotalsOf, pages.counts.subGroupCounts]);
  const boardEstimates = useMemo(
    () => (byEstimate ? { counts: boardTotalsOf(pages.counts.groupEstimates) } : undefined),
    [byEstimate, boardTotalsOf, pages.counts.groupEstimates],
  );
  const laneEstimates = useMemo(
    () => (byEstimate ? laneTotalsOf(pages.counts.subGroupEstimates) : undefined),
    [byEstimate, laneTotalsOf, pages.counts.subGroupEstimates],
  );
  /** Soltar en una columna de status de varios teams: el status con ese nombre en el team de cada issue. */
  const boardPatchFor = (issue: TrackIssueWithStatus, patch: IssuePatch): IssuePatch | null => {
    if (!patch.statusId) return patch;
    const target = allStatuses.find((s) => s.id === patch.statusId);
    const own = statusForTeam(projectMap[issue.project_id]?.statuses ?? [], target?.name ?? '', target?.category);
    return own ? { ...patch, statusId: own } : null;
  };
  const onBoardMoveMany = (ids: string[], patch: IssuePatch) => {
    const ok = ids.filter((id) => {
      const issue = store.issues.find((i) => i.id === id);
      return issue && boardPatchFor(issue, patch);
    });
    if (ok.length) void store.updateMany(ok, (issue) => boardPatchFor(issue, patch) ?? {});
  };

  const handleDatesChange = async (issueId: string, startDate: string, dueDate: string) => {
    const before = store.issues.find((i) => i.id === issueId);
    // Optimista: la barra se queda donde se soltó.
    setIssues((prev) => prev.map((i) => (i.id === issueId ? { ...i, start_date: startDate, due_date: dueDate } : i)));
    const res = await fetch(`/api/track/issues/${issueId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate, dueDate }),
    }).catch(() => null);
    if (!res?.ok) {
      if (before) setIssues((prev) => prev.map((i) => (i.id === issueId ? before : i)));
      throw new Error('dates');
    }
    if (before) {
      const inverse = inversePatch(before, { startDate, dueDate });
      pushUndo(tx('undo.updatedOne', { id: before.identifier }), async () => {
        await fetch(`/api/track/issues/${issueId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inverse) }).catch(() => null);
        await reload();
      }, undefined, { silent: true });
    }
  };

  const filtersActive = prefs.filters.rules.length > 0 || Boolean(prefs.filters.q) || teamScope !== 'all' || prefs.completed !== 'all';
  const display = (
    <IssueDisplayOptions
      layout={{ value: prefs.layout, options: layouts, onChange: (v) => setPrefs({ layout: layouts.includes(v as ListLayout) ? (v as ListLayout) : 'list' }) }}
      group={prefs.layout === 'board' ? boardGroup : listGroup}
      groups={prefs.layout === 'board' ? boardGroups : groups}
      subGroup={
        prefs.layout === 'list' && listGroup !== 'none'
          ? {
              value: subGroup,
              options: ['none', ...groups.filter((g) => g !== 'none' && g !== listGroup)] as IssueGroupBy[],
              onChange: (g) => setPrefs({ subGroup: g }),
              label: tn('subGrouping'),
            }
          : prefs.layout === 'board' && boardRowOptions.length
            ? {
                value: boardRows,
                options: ['none', ...boardRowOptions] as IssueGroupBy[],
                onChange: (g) => setPrefs({ subGroup: g }),
                label: tn('boardRows'),
              }
            : undefined
      }
      sort={prefs.sort}
      onGroupChange={(g) => setPrefs({ group: g, ...(g === prefs.subGroup ? { subGroup: 'none' as IssueGroupBy } : {}) })}
      onSortChange={(s) => setPrefs({ sort: (ISSUE_SORTS as readonly string[]).includes(s) ? s : 'manual' })}
      labels={ui.display}
      subIssues={{ show: prefs.showSub, onChange: (v) => setPrefs({ showSub: v }), label: tx('sub.show') }}
      subTeams={hasSubTeams ? { show: withSubTeams, onChange: (v) => setPrefs({ subTeams: v }), label: tt('subTeamIssues') } : undefined}
      completedWindow={{ value: prefs.completed, onChange: (v: CompletedWindow) => setPrefs({ completed: v }) }}
      emptyGroups={prefs.layout === 'list' ? { show: prefs.emptyGroups, onChange: (v) => setPrefs({ emptyGroups: v }) } : undefined}
      groupTotal={
        prefs.layout === 'board' || (prefs.layout === 'list' && listGroup !== 'none')
          ? { value: prefs.groupTotal ?? 'count', onChange: (v) => setPrefs({ groupTotal: v }) }
          : undefined
      }
      properties={prefs.layout === 'list' || prefs.layout === 'board' ? { visible: prefs.props, available: availableProps, onChange: (p) => setPrefs({ props: p }) } : undefined}
      onReset={() => {
        setPrefs({ ...fallback, filters: prefs.filters, layout: prefs.layout });
      }}
    />
  );

  const loadMore = { onLoad: () => void pages.loadMore(), label: t('project.loadMore'), busy: pages.loadingMore };

  const body = () => {
    if (pages.state === 'loading' || projects === null || !prefsReady) {
      return (
        <div className="track-list-loading" aria-busy="true" aria-label={t('common.loading')}>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="ui-skeleton ui-skeleton-row" />
          ))}
        </div>
      );
    }
    if (pages.state === 'error') {
      return (
        <EmptyState
          quiet
          title={tl('loadError')}
          action={
            <button type="button" className="btn btn-primary" onClick={() => void pages.load()}>
              {tl('retry')}
            </button>
          }
        />
      );
    }
    if (visible.length === 0 && !filtersActive && !prefs.emptyGroups && prefs.layout !== 'calendar' && prefs.layout !== 'gantt') {
      return (
        <EmptyState
          quiet
          title={empty.title}
          body={empty.body}
          action={
            empty.action ? (
              <Link href={empty.action.href} className="btn btn-sm" data-testid={empty.action.testId}>
                {empty.action.label}
              </Link>
            ) : empty.action === undefined && projects.length ? (
              <button type="button" className="btn btn-sm" onClick={() => openComposer()} data-testid="track-list-new">
                {t('project.newIssue')}
              </button>
            ) : undefined
          }
        />
      );
    }
    if (prefs.layout === 'calendar') {
      return (
        <IssuesCalendar
          issues={visible}
          locale={locale}
          labels={{
            prev: t('calendar.prev'),
            next: t('calendar.next'),
            today: t('calendar.today'),
            unscheduled: t('calendar.unscheduled'),
            noAssignee: t('issues.noAssignee'),
          }}
        />
      );
    }
    if (prefs.layout === 'gantt') {
      return (
        <IssuesGantt
          issues={visible}
          statuses={statusOptions as TrackStatusRow[]}
          locale={locale}
          onDatesChange={handleDatesChange}
          labels={{
            prev: t('gantt.prev'),
            next: t('gantt.next'),
            today: t('gantt.today'),
            unscheduled: t('gantt.unscheduled'),
            noAssignee: t('issues.noAssignee'),
            updateError: t('gantt.updateError'),
          }}
        />
      );
    }
    if (prefs.layout === 'board') {
      const plain = (
        <IssuesBoard
          issues={board.issues}
          statuses={board.statuses}
          locale={locale}
          onMove={(id, patch) => onBoardMoveMany([id], patch)}
          onMoveMany={onBoardMoveMany}
          groupBy={boardGroup}
          projectNames={projectNames}
          milestones={milestones}
          releases={groupReleases}
          statusByName={!singleTeam}
          selection={{ ...selection, label: t('bulk.select') }}
          counts={boardCounts}
          estimates={boardEstimates}
          onLoadMore={() => void pages.loadMore()}
          labels={{
            noAssignee: t('issues.noAssignee'),
            empty: empty.title,
            noCycle: ui.display.noCycle,
            noLabel: ui.display.noLabel,
            noMilestone: tl('noMilestone'),
            noProject: tl('noProject'),
            noRelease: ui.display.noRelease,
            noParent: ui.display.noParent,
            loadMore: t('project.loadMore'),
          }}
          editing={{ ...editing, members }}
          onQuickCreate={(title, preset) => quickCreate(title, preset as GroupPreset, defaultTeam)}
          show={prefs.props}
          groupOrder={prefs.groupOrder?.[boardGroup]}
          onReorderGroups={(keys) => setGroupOrder(boardGroup, keys)}
          onResetGroupOrder={() => setGroupOrder(boardGroup, null)}
        />
      );
      if (boardRows === 'none') return plain;
      // Con filas (swimlanes): el mismo tablero, una vez por fila, con los encabezados arriba.
      return (
        <BoardLanes
          {...(plain.props as ComponentProps<typeof IssuesBoard>)}
          rowsBy={boardRows}
          laneName={(key: string, name: string) =>
            boardRows === 'priority'
              ? (ui.priorities.find((p) => p.value === key)?.label ?? key)
              : key
                ? name || projectNames[key] || key
                : boardRows === 'assignee'
                  ? t('issues.noAssignee')
                  : boardRows === 'cycle'
                    ? ui.display.noCycle
                    : boardRows === 'plan'
                      ? tl('noProject')
                      : name
          }
          toggleLabel={(name: string) => tn('boardRowToggle', { name })}
          laneCounts={laneCounts}
          laneEstimates={laneEstimates}
        />
      );
    }
    if (listGroup === 'none') {
      return (
        <IssuesTable
          issues={visible}
          locale={locale}
          labels={tableLabels}
          editing={editing}
          hideColumns={hidden}
          showColumns={shown}
          nested={prefs.showSub}
          selection={{ ...selection, label: t('bulk.select'), allLabel: t('bulk.selectAll') }}
          quickAdd={quickTeams.length ? { onCreate: (text, pid) => quickCreate(text, {}, pid), projects: quickTeams.length > 1 ? quickTeams : undefined, defaultProjectId: defaultTeam } : undefined}
        />
      );
    }
    return (
      <GroupedIssuesTable
        issues={visible}
        groupBy={listGroup as Exclude<IssueGroupBy, 'none'>}
        subGroupBy={subGroup}
        statuses={singleTeam ? (singleTeam.statuses as TrackStatusRow[]) : undefined}
        statusByName={!singleTeam}
        projectNames={projectNames}
        locale={locale}
        labels={tableLabels}
        groupLabels={{ ...ui.display, noMilestone: tl('noMilestone'), noProject: tl('noProject') }}
        today={today}
        priorities={ui.priorities}
        editing={editing}
        hideColumns={hidden}
        showColumns={shown}
        nested={prefs.showSub}
        milestones={milestones}
        releases={groupReleases}
        showEmpty={prefs.emptyGroups}
        quickAddProjects={quickTeams.length > 1 ? quickTeams : undefined}
        onQuickCreate={(text, preset, pid) => quickCreate(text, preset, pid)}
        onAddInGroup={(preset) => openComposer(preset)}
        selection={{ ...selection, label: t('bulk.select'), allLabel: t('bulk.selectAll') }}
        counts={groupCounts}
        subCounts={subCounts}
        estimates={groupEstimates}
        loadMore={loadMore}
        groupOrder={prefs.groupOrder?.[listGroup]}
        onReorderGroups={(keys) => setGroupOrder(listGroup, keys)}
        onResetGroupOrder={() => setGroupOrder(listGroup, null)}
      />
    );
  };

  // Scroll infinito: al acercarse al final de la lista se trae la página siguiente.
  const sentinel = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(pages.loadMore);
  loadMoreRef.current = pages.loadMore;
  const infinite = pages.hasMore && !override && (prefs.layout === 'list' || prefs.layout === 'calendar' || prefs.layout === 'gantt');
  useEffect(() => {
    const el = sentinel.current;
    if (!infinite || !el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void loadMoreRef.current();
    }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [infinite, store.issues.length]);

  const teamTabs = team ? (
    <div className="track-team-tabs track-list-pagetabs" role="tablist" aria-label={tt('tabs')}>
      {TEAM_SCOPES.map((sc) => {
        const on = !override && !activeViewId && teamScope === sc;
        return (
          <button
            key={sc}
            type="button"
            role="tab"
            aria-selected={on}
            className={`track-team-tab${on ? ' is-on' : ''}`}
            onClick={() => {
              onListTab?.();
              setActiveViewId(undefined);
              setTeamScope(sc);
            }}
            data-testid={`track-scope-${sc}`}
          >
            {tt(sc)}
            {on && pages.state === 'ok' && <span className="track-team-tab-count">{pages.total}</span>}
          </button>
        );
      })}
      {lv.views
        .filter((v) => v.favorite || v.id === activeViewId)
        .map((v) => {
          const on = !override && v.id === activeViewId;
          return (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={on}
              className={`track-team-tab${on ? ' is-on' : ''}`}
              onClick={() => selectView(v)}
              data-testid="track-team-view-tab"
            >
              <TrackIcon name="views" size={12} />
              {v.name}
              {on && viewDirty && <span className="track-view-dirty" title={tx('views.unsaved')} aria-label={tx('views.unsaved')} />}
            </button>
          );
        })}
      {tabsEnd}
    </div>
  ) : null;

  return (
    <div className="track-issue-list" data-testid={testId}>
      <div className={`track-list-head${team ? ' is-team' : ''}`}>
        {(tabs || teamTabs) && (
          <div className="track-list-tabs">
            {tabs}
            {teamTabs}
          </div>
        )}
        {!override && (
          <div className="track-list-tools">
            <IssueFilters
              filters={prefs.filters}
              onChange={(f) => setPrefs({ filters: normalizeFilter(f) })}
              onSaveView={() => setSaveOpen(true)}
              viewClean={Boolean(activeView) && !viewDirty}
              updateView={
                activeView && viewDirty && activeView.user_id === userId
                  ? {
                      onUpdate: () => viewAction(() => lv.update(activeView.id, viewPayload(stateOf(prefs)))),
                      updateLabel: tx('views.updateView'),
                      saveAsNewLabel: tx('views.saveAsNew'),
                    }
                  : undefined
              }
              statuses={statusOptions as TrackStatusRow[]}
              priorities={ui.priorities}
              members={members}
              cycles={cycles}
              milestones={filterMilestones}
              releases={filterReleases}
              teams={scope.projectId ? [] : (projects ?? []).map((p) => ({ id: p.id, name: p.name }))}
              plans={scope.planId ? [] : plans}
              issueLabels={cmdLabels}
              labels={{
                status: t('filters.status'),
                priority: t('filters.priority'),
                assignee: t('filters.assignee'),
                cycle: t('filters.cycle'),
                labels: t('filters.labels'),
                dueDate: t('filters.dueDate'),
                search: t('filters.search'),
                clear: t('filters.clear'),
                saveView: t('savedViews.save'),
                filter: t('filters.button'),
                done: t('filters.done'),
              }}
              trailing={
                <>
                  {savedViewsMenu}
                  {display}
                </>
              }
            />
          </div>
        )}
      </div>
      {override ?? (
        <>
          <div className="track-view" data-track-sort={prefs.sort} aria-busy={pages.pending || undefined} data-testid={`${testId}-view`}>
            {body()}
          </div>
          {pages.state === 'ok' && pages.hasMore && (
            <div className="track-pagination track-list-more" ref={sentinel}>
              <p className="track-pagination-count" role="status">
                {t('project.showing', { shown: store.issues.length, total: pages.total })}
              </p>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void pages.loadMore()}
                aria-busy={pages.loadingMore || undefined}
                disabled={pages.loadingMore}
                data-testid="track-list-load-more"
              >
                {t('project.loadMore')}
              </button>
            </div>
          )}
        </>
      )}
      {!override && (prefs.layout === 'list' || prefs.layout === 'board') && (
        <BulkBar
          count={selection.selected.size}
          statuses={allStatuses}
          members={members}
          cycles={team ? team.cycles : (teamCycles?.cycles ?? [])}
          labels={cmdLabels}
          priorities={ui.priorities}
          canDelete={canDelete}
          canRelease={canRelease}
          onApply={async () => undefined}
          onDelete={async () => deleteIssues([...selection.selected])}
          onClear={selection.clear}
        />
      )}
      {composer && projects && (
        <QuickIssueModal
          open
          onClose={() => setComposer(null)}
          projects={scopeProjects.length ? scopeProjects.map((p) => projectMap[p.id] ?? { ...p }) : []}
          defaults={composer}
          onCreate={create}
          meId={userId}
          labels={ui}
          today={today}
        />
      )}
      <SaveViewDialog
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        onSave={async (name, shared) => {
          const created = await lv.create(name, shared, viewPayload(stateOf(prefs)));
          setSaveOpen(false);
          setActiveViewId(created.id);
        }}
        viewType={prefs.layout}
        filters={prefs.filters}
        labels={{
          title: t('savedViews.saveAs'),
          name: t('savedViews.name'),
          namePlaceholder: t('savedViews.namePlaceholder'),
          save: t('common.save'),
          cancel: t('common.cancel'),
          error: t('errors.generic'),
          ...(team
            ? { shared: tx('views.shareOnSave'), sharedHelp: tx('views.shareHelp') }
            : lv.shareable
              ? { shared: tx('views.workspace.shareOnSave'), sharedHelp: tx('views.workspace.shareHelp') }
              : {}),
        }}
      />
      <TrackToast message={store.error} onDismiss={store.clearError} dismissLabel={ui.inline.dismiss} />
      <TrackToast message={store.error ? null : notice} onDismiss={() => setNotice(null)} dismissLabel={ui.inline.dismiss} />
    </div>
  );
}
