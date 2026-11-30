'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import type { TrackStatusRow } from '@/lib/db';
import type { ProjectMember, TrackIssueActivityWithAuthor, TrackIssueWithStatus } from '@/lib/track-data';
import type { CommentReaction } from '@/lib/track-ux';
import { formatDay, inversePatch, isCompletedCategory, toIsoDay, type IssuePatch, type IssuePriority } from '@/lib/track-tasks';
import dynamic from 'next/dynamic';
import { PriorityIcon, StatusDot } from './InlineEditors';
import TrackIcon from './TrackIcon';
import { pushUndo } from './trackUndo';
import { buildTrackUiLabels } from './ui-labels';
import { projectCommand, rowTargetId, setPeekIssue, subscribePeek, type PeekState } from './trackCommands';
import IssueSidebar from './IssueSidebar';
import { openCommandMenu, setCommandContext } from '@/lib/cmdk-context';

// El editor, los sub-issues y la actividad se cargan recién al abrir la vista rápida.
const PeekTitle = dynamic(() => import('./PeekEditors').then((m) => m.PeekTitle));
const PeekDescription = dynamic(() => import('./PeekEditors').then((m) => m.PeekDescription));
const PeekSubIssues = dynamic(() => import('./PeekEditors').then((m) => m.PeekSubIssues));
const IssueActivityTimeline = dynamic(() => import('./IssueActivityTimeline'));

function isTypingTarget(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null;
  if (!node || typeof node.closest !== 'function') return false;
  return node.isContentEditable || Boolean(node.closest('input, textarea, select, [contenteditable="true"]'));
}

// Campos que la vista de abajo cambia (optimista y al guardar): la vista rápida los toma de ahí.
const LIVE_FIELDS = [
  'title',
  'status_id',
  'status_name',
  'status_color',
  'status_category',
  'priority',
  'assignee_id',
  'assignee_name',
  'assignee_email',
  'labels',
  'plan_id',
  'plan_name',
  'plan_milestone_id',
  'plan_milestone_name',
  'milestone_id',
  'milestone_name',
  'cycle_id',
  'cycle_name',
  'estimate',
  'due_date',
  'start_date',
  'updated_at',
] as const satisfies ReadonlyArray<keyof TrackIssueWithStatus>;

function withLive(base: TrackIssueWithStatus, live: TrackIssueWithStatus): TrackIssueWithStatus {
  const next = { ...base } as Record<string, unknown>;
  for (const k of LIVE_FIELDS) if (k in live) next[k] = live[k];
  return next as unknown as TrackIssueWithStatus;
}

const PRIORITY_KEYS: IssuePriority[] = ['urgent', 'high', 'medium', 'low', 'none'];
function parseLabels(raw: string): Array<{ id: string; name: string; color: string }> {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Vista rápida de un issue (Espacio sobre una fila), como el "peek" de
 * Linear: título, propiedades, descripción y sub-issues en un panel lateral
 * sin salir de la lista. Espacio o Esc la cierran; Enter abre el issue.
 *
 * Las propiedades se editan acá con los mismos chips y menús que el panel del
 * issue (IssueSidebar + ⌘K anclado), y el cambio lo aplica la vista de abajo
 * (useTrackCommands): la fila cambia al instante, vuelve atrás si falla y
 * entra en ⌘Z. Sin una vista dueña, las propiedades quedan como texto.
 *
 * También se edita todo lo demás sin abrir el issue: el título (clic o R),
 * la descripción con el mismo editor y guardado que la página, los sub-issues
 * (marcar y agregar varios seguidos) y los comentarios (el mismo hilo).
 */
export default function IssuePeek() {
  const t = useTranslations('track');
  const tx = useTranslations('track.ux.peek');
  const tc = useTranslations('track.ux.cmd');
  const ts = useTranslations('track.ux.side');
  const tu = useTranslations('track.ux');
  const tprio = useTranslations('track.priorities');
  const router = useRouter();
  const pathname = usePathname();
  const [issueId, setIssueId] = useState<string | null>(null);
  const [issue, setIssue] = useState<TrackIssueWithStatus | null>(null);
  const [children, setChildren] = useState<TrackIssueWithStatus[]>([]);
  const [activity, setActivity] = useState<TrackIssueActivityWithAuthor[]>([]);
  const [reactions, setReactions] = useState<CommentReaction[]>([]);
  // Estados y personas del team del issue (sub-issues, menciones del editor y comentarios).
  const peekIdRef = useRef<string | null>(null);
  peekIdRef.current = issueId;
  const [titleSignal, setTitleSignal] = useState(0);
  const [team, setTeam] = useState<{ statuses: TrackStatusRow[]; members: ProjectMember[] } | null>(null);
  const locale = useLocale();
  const [error, setError] = useState(false);
  const [hosted, setHosted] = useState<PeekState | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // La vista de abajo que tiene este issue lo edita y nos manda su fila al día.
  useEffect(() => subscribePeek(setHosted), []);
  useEffect(() => {
    setPeekIssue(issueId);
    return () => setPeekIssue(null);
  }, [issueId]);
  const live = hosted && issue && hosted.issue.id === issue.id ? hosted : null;
  const view = useMemo(() => (issue && live ? withLive(issue, live.issue) : issue), [issue, live]);

  const close = useCallback(() => {
    setIssueId(null);
    setIssue(null);
    setChildren([]);
    setActivity([]);
    setReactions([]);
    setTeam(null);
    opener.current?.focus?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || isTypingTarget(e.target)) return;
      // Espacio sobre un botón de la vista rápida lo aprieta (no la cierra).
      if (issueId && (e.target as HTMLElement | null)?.closest?.('[data-track-peek] button, [data-track-peek] a, [data-track-peek] summary')) return;
      if (issueId) {
        e.preventDefault();
        close();
        return;
      }
      if (document.querySelector('[role="dialog"], dialog[open], .cmdk, [role="menu"]')) return;
      const id = rowTargetId();
      if (!id) return;
      e.preventDefault();
      opener.current = document.activeElement as HTMLElement | null;
      setIssueId(id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [issueId, close]);

  // Navegar cierra la vista rápida.
  useEffect(() => {
    setIssueId(null);
  }, [pathname]);

  useEffect(() => {
    if (!issueId) return;
    let alive = true;
    setError(false);
    setIssue(null);
    Promise.all([
      fetch(`/api/track/issues/${issueId}`).then((r) => (r.ok ? (r.json() as Promise<TrackIssueWithStatus>) : null)),
      fetch(`/api/track/issues/${issueId}/children`).then((r) =>
        r.ok ? (r.json() as Promise<{ rows: TrackIssueWithStatus[] }>) : { rows: [] },
      ),
      // Actividad reciente (los comentarios): no frena la vista si falla.
      fetch(`/api/track/issues/${issueId}/activities`)
        .then((r) => (r.ok ? (r.json() as Promise<{ rows: TrackIssueActivityWithAuthor[]; reactions?: CommentReaction[] }>) : { rows: [] }))
        .catch(() => ({ rows: [] as TrackIssueActivityWithAuthor[] })),
    ])
      .then(([i, c, a]) => {
        if (!alive) return;
        if (!i) setError(true);
        setIssue(i);
        setChildren(c.rows);
        setActivity(a.rows);
        setReactions((a as { reactions?: CommentReaction[] }).reactions ?? []);
        if (i) {
          // Estados y miembros del team: no frenan la vista si fallan.
          void Promise.all([
            fetch(`/api/track/projects/${i.project_id}/statuses`).then((r) => (r.ok ? (r.json() as Promise<{ rows: TrackStatusRow[] }>) : { rows: [] })),
            fetch(`/api/track/projects/${i.project_id}/members`).then((r) => (r.ok ? (r.json() as Promise<{ rows: ProjectMember[] }>) : { rows: [] })),
          ])
            .then(([st, mb]) => alive && setTeam({ statuses: st.rows, members: mb.rows.map((m) => ({ ...m, role: m.role ?? 'member' })) }))
            .catch(() => alive && setTeam({ statuses: [], members: [] }));
        }
        window.setTimeout(() => panel.current?.focus(), 0);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [issueId]);

  // La fila de la vista dueña cambió (optimista y otra vez al guardar): la
  // actividad se vuelve a pedir un rato después y trae la entrada nueva.
  const liveRow = live?.issue ?? null;
  const seenRow = useRef<TrackIssueWithStatus | null>(null);
  useEffect(() => {
    if (!issueId || !liveRow) return;
    if (seenRow.current === null) {
      seenRow.current = liveRow;
      return;
    }
    if (seenRow.current === liveRow) return;
    seenRow.current = liveRow;
    let alive = true;
    const timer = window.setTimeout(() => {
      fetch(`/api/track/issues/${issueId}/activities`)
        .then((r) => (r.ok ? (r.json() as Promise<{ rows: TrackIssueActivityWithAuthor[] }>) : null))
        .then((a) => {
          if (alive && a) setActivity(a.rows);
        })
        .catch(() => null);
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [issueId, liveRow]);
  useEffect(() => {
    seenRow.current = null;
  }, [issueId]);

  // Sin vista dueña, ⌘K y ⇧P actúan sobre el issue de la vista rápida (solo Project).
  useEffect(() => {
    if (!issue || live) return;
    const apply = async (patch: { planId?: string | null }) => {
      const res = await fetch(`/api/track/issues/${issue.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }).catch(() => null);
      if (res?.ok) setIssue((await res.json()) as TrackIssueWithStatus);
    };
    return setCommandContext(() => ({
      title: issue.identifier,
      actions: [projectCommand([issue], (p) => void apply(p), (k, v) => tc(k, v))],
    }));
  }, [issue, live, tc]);

  const priorities = useMemo(() => PRIORITY_KEYS.map((value) => ({ value, label: tprio(value) })), [tprio]);
  const ui = useMemo(() => buildTrackUiLabels((k) => t(k)), [t]);
  const activityLabels = useMemo(
    () => ({
      title: t('activity.title'),
      created: t.raw('activity.created') as string,
      statusChange: t.raw('activity.statusChange') as string,
      assigneeChange: t.raw('activity.assigneeChange') as string,
      priorityChange: t.raw('activity.priorityChange') as string,
      cycleChange: t.raw('activity.cycleChange') as string,
      dueDateChange: t.raw('activity.dueDateChange') as string,
      estimateChange: t.raw('activity.estimateChange') as string,
      titleChange: t.raw('activity.titleChange') as string,
      descriptionChange: t.raw('activity.descriptionChange') as string,
      relationAdded: t.raw('activity.relationAdded') as string,
      relationRemoved: t.raw('activity.relationRemoved') as string,
      attachmentAdded: t.raw('activity.attachmentAdded') as string,
      subtaskAdded: t.raw('activity.subtaskAdded') as string,
      closed: t.raw('activity.closed') as string,
      reopened: t.raw('activity.reopened') as string,
      commented: t.raw('activity.commented') as string,
      from: t.raw('activity.from') as string,
      to: t.raw('activity.to') as string,
      unassigned: t.raw('activity.unassigned') as string,
      addComment: t('issues.detail.addComment'),
      submitComment: t('activity.submitComment'),
      empty: t('issues.detail.noComments'),
      editComment: t('activity.editComment'),
      deleteComment: t('activity.deleteComment'),
      deleteCommentConfirm: t('activity.deleteCommentConfirm'),
      saveComment: t('common.save'),
      cancelEdit: t('common.cancel'),
      edited: t('activity.edited'),
    }),
    [t],
  );

  const refreshActivity = useCallback(async () => {
    if (!issueId) return;
    const res = await fetch(`/api/track/issues/${issueId}/activities`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { rows: TrackIssueActivityWithAuthor[]; reactions?: CommentReaction[] };
    if (peekIdRef.current !== issueId) return;
    setActivity(data.rows);
    if (data.reactions) setReactions(data.reactions);
  }, [issueId]);

  const refreshIssue = useCallback(async () => {
    if (!issueId) return;
    const res = await fetch(`/api/track/issues/${issueId}`).catch(() => null);
    if (!res?.ok) return;
    const next = (await res.json()) as TrackIssueWithStatus;
    if (peekIdRef.current === issueId) setIssue(next);
  }, [issueId]);

  // Sin vista dueña: el cambio va directo a la API, con su ⌘Z.
  const patchDirect = useCallback(
    async (target: TrackIssueWithStatus, patch: IssuePatch, undo = true): Promise<boolean> => {
      const res = await fetch(`/api/track/issues/${target.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }).catch(() => null);
      if (!res?.ok) return false;
      const next = (await res.json()) as TrackIssueWithStatus;
      setIssue((cur) => (cur && cur.id === next.id ? next : cur));
      if (undo) {
        const inverse = inversePatch(target, patch);
        pushUndo(
          tu('undo.updatedOne', { id: target.identifier }),
          async () => {
            await patchDirect(next, inverse, false);
          },
          async () => {
            await patchDirect(target, patch, false);
          },
        );
      }
      void refreshActivity();
      return true;
    },
    [tu, refreshActivity],
  );

  const saveTitle = useCallback(
    (title: string) => {
      if (!view) return;
      if (live) {
        // La vista dueña lo cambia en la fila al instante, con ⌘Z y vuelta atrás si falla.
        live.apply({ title });
        const id = view.id;
        window.setTimeout(() => {
          if (peekIdRef.current === id) void refreshActivity();
        }, 600);
      } else void patchDirect(view, { title });
    },
    [view, live, patchDirect, refreshActivity],
  );

  if (!issueId) return null;
  const labels = view ? parseLabels(view.labels) : [];
  const today = toIsoDay(new Date());
  const members = team?.members.length ? team.members : ((live?.data.members ?? []).map((m) => ({ ...m, role: 'member' })) as ProjectMember[]);

  return (
    <div
      ref={panel}
      className="track-peek"
      role="dialog"
      aria-modal="false"
      aria-label={view ? `${view.identifier} ${view.title}` : tx('title')}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          // Escribiendo (descripción, comentario): el primer Esc sale del campo, el segundo cierra.
          if (isTypingTarget(e.target)) {
            (e.target as HTMLElement).blur?.();
            panel.current?.focus();
            return;
          }
          close();
        } else if (e.key.toLowerCase() === 'r' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && issue && !isTypingTarget(e.target)) {
          // R renombra, como en Linear.
          e.preventDefault();
          e.stopPropagation();
          setTitleSignal((n) => n + 1);
        } else if (e.key.toLowerCase() === 'p' && e.shiftKey && !e.metaKey && !e.ctrlKey && issue && !live && !isTypingTarget(e.target)) {
          e.preventDefault();
          openCommandMenu('project');
        } else if (
          e.key === 'Enter' &&
          issue &&
          !isTypingTarget(e.target) &&
          !(e.target as HTMLElement).closest('a, button, summary')
        ) {
          e.preventDefault();
          router.push(`/app/track/issues/${issue.id}`);
        }
      }}
      data-testid="track-peek"
      data-track-peek=""
    >
      <div className="track-peek-head">
        <span className="track-identifier">{view?.identifier ?? '…'}</span>
        <span className="track-peek-hint">{tx('hint')}</span>
        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={close} aria-label={tx('close')}>
          <TrackIcon name="close" size={14} />
        </button>
      </div>
      {error ? (
        <p className="ui-error" role="alert">
          {t('errors.generic')}
        </p>
      ) : !view ? (
        <div className="ui-loading-stack" aria-busy="true">
          <span className="ui-skeleton ui-skeleton-title" />
          <span className="ui-skeleton ui-skeleton-row" />
          <span className="ui-skeleton ui-skeleton-row" />
        </div>
      ) : (
        <div className="track-peek-body">
          {view.parent_identifier && (
            <p className="track-parent-line">
              <TrackIcon name="parent" size={12} />
              <span className="track-identifier">{view.parent_identifier}</span>
              <span className="track-parent-title">{view.parent_title}</span>
            </p>
          )}
          <PeekTitle issue={view} placeholder={t('issues.untitled')} label={t('issues.editTitle')} editSignal={titleSignal} onSave={saveTitle} />
          {live ? (
            <div className="track-peek-edit" data-testid="track-peek-props">
              <IssueSidebar
                issue={view}
                cycles={live.data.cycles}
                milestones={live.data.milestones}
                locale={locale}
                ui={{ priorities }}
                today={today}
                labels={{
                  status: t('issues.status'),
                  priority: t('issues.priority'),
                  assignee: t('issues.assignee'),
                  cycle: t('issues.cycle'),
                  estimate: t('issues.estimate'),
                  dueDate: t('issues.dueDate'),
                  labels: t('issues.labels'),
                  noAssignee: t('issues.noAssignee'),
                  none: t('issues.none'),
                  title: t('issues.detail.properties'),
                }}
                estimateScale={live.data.estimateScale}
              />
            </div>
          ) : (
            <dl className="track-peek-props" data-testid="track-peek-props">
              <div>
                <dt>{t('issues.status')}</dt>
                <dd>
                  <StatusDot color={view.status_color} category={view.status_category} /> {view.status_name ?? '–'}
                </dd>
              </div>
              <div>
                <dt>{t('issues.priority')}</dt>
                <dd>
                  <PriorityIcon priority={view.priority} /> {t(`priorities.${view.priority}`)}
                </dd>
              </div>
              <div>
                <dt>{t('issues.assignee')}</dt>
                <dd>{view.assignee_name ?? view.assignee_email ?? t('issues.noAssignee')}</dd>
              </div>
              {labels.length > 0 && (
                <div>
                  <dt>{t('issues.labels')}</dt>
                  <dd className="track-label-chips">
                    {labels.map((l) => (
                      <span key={l.id} className="track-label-tag">
                        <span className="track-label-tag-dot" style={{ background: l.color }} aria-hidden />
                        {l.name}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
              <div>
                <dt>{ts('plan')}</dt>
                <dd>
                  <button
                    type="button"
                    className={`track-inline-trigger${view.plan_id ? '' : ' is-dim'}`}
                    onClick={() => openCommandMenu('project')}
                    aria-keyshortcuts="Shift+P"
                    data-testid="track-peek-plan"
                  >
                    {view.plan_name ?? tc('noProject')}
                  </button>
                </dd>
              </div>
              {view.cycle_name && (
                <div>
                  <dt>{t('issues.cycle')}</dt>
                  <dd>
                    <TrackIcon name="cycle" size={12} /> {view.cycle_name}
                  </dd>
                </div>
              )}
              {view.estimate != null && (
                <div>
                  <dt>{t('issues.estimate')}</dt>
                  <dd>
                    <TrackIcon name="estimate" size={12} /> {view.estimate}
                  </dd>
                </div>
              )}
              {view.due_date && (
                <div>
                  <dt>{t('issues.dueDate')}</dt>
                  <dd className={view.due_date.slice(0, 10) < today && !isCompletedCategory(view.status_category) ? 'is-overdue' : undefined}>
                    <TrackIcon name="calendar" size={12} /> {formatDay(view.due_date.slice(0, 10), locale, today)}
                  </dd>
                </div>
              )}
            </dl>
          )}
          <PeekDescription
            key={`desc-${view.id}`}
            issue={view}
            label={t('issues.description')}
            placeholder={t('issues.descriptionPlaceholder')}
            members={members}
            saveError={ui.inline.saveError}
            tooLarge={t('attachments.tooLarge')}
            onSaved={() => {
              void refreshIssue();
              void refreshActivity();
            }}
          />
          {team ? (
            <PeekSubIssues key={`sub-${view.id}`} parent={view} initial={children} statuses={team.statuses} members={members} meId={live?.data.meId} />
          ) : (
            <span className="ui-skeleton ui-skeleton-row" aria-hidden />
          )}
          <section className="track-peek-activity" aria-label={tx('activity')} data-testid="track-peek-activity">
            <h3 className="track-peek-section-title">{tx('activity')}</h3>
            <IssueActivityTimeline
              issueId={view.id}
              locale={locale}
              userId={live?.data.meId}
              activities={activity}
              reactions={reactions}
              onReactions={setReactions}
              members={members}
              labels={activityLabels}
              markdownLabels={ui.markdown}
              onChange={() => void refreshActivity()}
            />
          </section>
          <Link href={`/app/track/issues/${view.id}`} className="btn btn-sm track-peek-open">
            {tx('open')} <kbd className="kbd track-kbd">↵</kbd>
          </Link>
        </div>
      )}
    </div>
  );
}
