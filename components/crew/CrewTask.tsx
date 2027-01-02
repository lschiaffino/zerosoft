'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import LocalText from '@/components/ui/LocalText';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { canFollowUp, canPushPr, cleanNotes, clip, isActive, LIMITS, titleFromPrompt, type CrewModel, type DiffNote, type PrFeedback as Feedback, type TaskCost, type TaskDto, type TurnDto } from '@/lib/crew/types';
import { api, StatusMark, useAgo, useErrorText, useUsd } from './ui';
import { ModelField, useModelName } from './ModelField';
import DiffView from './DiffView';
import { viewedKey } from '@/lib/crew/diff-viewed';
import { sourceLines, type ContextSource } from '@/lib/crew/diff-context';
import type { LastRound } from '@/lib/crew/last-round';
import { followDraftKey, readFollowDraft, writeFollowDraft } from '@/lib/crew/follow-draft';
import { FIX_HREF, failureHelp } from '@/lib/crew/failure';
import PrFeedback from './PrFeedback';
import PrDialog, { type PrSubmit } from './PrDialog';
import TaskGroup from './TaskGroup';
import PatchExport from './PatchExport';
import { newTaskKey, newTasksAfter, readTaskNav, readTaskNavDone, taskNavKey, taskNeighbors } from '@/lib/crew/task-nav';
import { markTaskSeen, markTaskUnread, readSeen, unreadKey } from '@/lib/crew/task-seen';

type Tab = 'terminal' | 'changes';
type Diff = { patch: string; truncated: boolean; files: Array<{ path: string; status: string }>; lastRound?: LastRound | null };
type FullTask = TaskDto & { log: string; turns: TurnDto[]; cost?: TaskCost };

/**
 * Una tarea: la terminal (la salida del agente en vivo mientras corre, la cola guardada cuando terminó), los cambios
 * (diff contra la rama base) y las acciones de quien la creó: abrir el PR, cancelar, compartir, renombrar y borrar.
 * Cuando termina, quien la creó le manda un pedido de seguimiento: retoma en la misma rama con los cambios que ya hizo,
 * y las rondas anteriores quedan arriba, con su pedido y su salida. En los cambios deja notas en líneas del diff que
 * salen con ese seguimiento (mientras tanto son un borrador en este navegador). Con el PR abierto, trae sus checks en rojo
 * y sus comentarios y elige cuáles salen con el seguimiento. Quien la ve compartida la lee, nada más.
 */
/** El issue de Track del que salió la tarea, si quien mira lo ve en Track (lo resuelve la página). */
export interface CrewTrackIssue {
  id: string;
  identifier: string;
}

export default function CrewTask({ initial, trackIssue = null, prText = false }: { initial: FullTask; trackIssue?: CrewTrackIssue | null; prText?: boolean }) {
  const t = useTranslations('crew');
  const usd = useUsd();
  const router = useRouter();
  const errorText = useErrorText();
  const ago = useAgo();
  const [task, setTask] = useState(initial);
  const [log, setLog] = useState(initial.log);
  const [live, setLive] = useState(false);
  const [tab, setTab] = useState<Tab>('terminal');
  const [diff, setDiff] = useState<Diff | null>(null);
  const [diffError, setDiffError] = useState('');
  // Cambios: todo lo de la tarea, o solo lo que cambió la última ronda (lib/crew/last-round). Arranca en todo.
  const [scope, setScope] = useState<'all' | 'last'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(initial.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [turns, setTurns] = useState<TurnDto[]>(initial.turns);
  const [followUp, setFollowUp] = useState('');
  // El modelo del próximo seguimiento: arranca en el de la ronda actual.
  const [followModel, setFollowModel] = useState<CrewModel>(initial.model);
  const modelName = useModelName();
  const [notes, setNotes] = useState<DiffNote[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [prOpen, setPrOpen] = useState(false);
  const [prError, setPrError] = useState('');
  const followRef = useRef<HTMLTextAreaElement>(null);
  const termRef = useRef<HTMLPreElement>(null);
  const stick = useRef(true);

  const reload = useCallback(async () => {
    const r = await api<{ task: FullTask }>(`/api/crew/tasks/${initial.id}`);
    if (r.ok) {
      setTask(r.data.task);
      setTurns(r.data.task.turns);
      if (!isActive(r.data.task.status)) setLog(r.data.task.log);
    }
    return r.ok ? r.data.task : null;
  }, [initial.id]);

  // Salida en vivo: un EventSource mientras la tarea está activa. Cada conexión manda la salida desde el principio.
  const active = isActive(task.status);
  useEffect(() => {
    if (!active) return;
    const es = new EventSource(`/api/crew/stream?id=${encodeURIComponent(initial.id)}`);
    es.addEventListener('reset', () => {
      setLog('');
      setLive(true);
    });
    es.addEventListener('out', (e) => {
      const { text } = JSON.parse((e as MessageEvent).data) as { text: string };
      setLog((cur) => (cur + text).slice(-LIMITS.logTail));
    });
    es.addEventListener('task', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { status?: string; done?: boolean };
      if (data.status) setTask((cur) => (data.status === cur.status ? cur : { ...cur, status: data.status as TaskDto['status'] }));
      if (data.done) {
        es.close();
        setLive(false);
        void reload();
      }
    });
    es.onerror = () => setLive(false);
    return () => es.close();
  }, [active, initial.id, reload]);

  // Las notas del diff son un borrador de este navegador hasta que salen con un seguimiento (nada en la base).
  // Van atadas a la ronda: un seguimiento cambia el diff y las notas viejas ya no apuntan a nada.
  const notesKey = `crew-notes:${initial.id}:${task.round}`;
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(notesKey);
      setNotes(raw ? cleanNotes(JSON.parse(raw) as DiffNote[]) : []);
    } catch {
      setNotes([]);
    }
  }, [notesKey]);
  // Lo escrito en el seguimiento también queda acá hasta que sale (lib/crew/follow-draft), con la misma ronda.
  const followKey = followDraftKey(initial.id, task.round);
  useEffect(() => {
    setFollowUp(readFollowDraft(followKey));
  }, [followKey]);
  const changeFollowUp = (text: string) => {
    setFollowUp(text);
    writeFollowDraft(followKey, text);
  };
  const changeNotes = (next: DiffNote[]) => {
    const clean = cleanNotes(next);
    setNotes(clean);
    try {
      if (clean.length) window.localStorage.setItem(notesKey, JSON.stringify(clean));
      else window.localStorage.removeItem(notesKey);
    } catch {
      // Sin almacenamiento (ventana privada): las notas viven mientras la página está abierta.
    }
  };

  // La terminal sigue el final mientras quien mira no subió.
  useEffect(() => {
    const el = termRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [log]);

  useEffect(() => {
    if (tab !== 'changes' || active || diff) return;
    void api<Diff>(`/api/crew/tasks/${initial.id}/diff`).then((r) => {
      if (r.ok) setDiff(r.data);
      else setDiffError(errorText(r.data.error));
    });
  }, [tab, active, diff, initial.id, errorText]);

  const act = async (key: string, url: string, init: RequestInit & { json?: unknown }) => {
    setBusy(key);
    setError('');
    const r = await api<{ task?: TaskDto }>(url, init);
    setBusy(null);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return null;
    }
    if (r.data.task) setTask((cur) => ({ ...cur, ...r.data.task }));
    return r;
  };

  const saveName = async () => {
    const next = name.trim();
    setRenaming(false);
    if (!next || next === task.title) {
      setName(task.title);
      return;
    }
    await act('rename', `/api/crew/tasks/${task.id}`, { method: 'PATCH', json: { title: next } });
    router.refresh();
  };

  // Otra corrida con el mismo pedido, repo, rama base y agente: una tarea nueva con su propia rama.
  const rerun = async () => {
    const r = await act('rerun', '/api/crew/tasks', {
      method: 'POST',
      json: { repo: task.repo, baseBranch: task.baseBranch, agent: task.agent, model: task.model || undefined, title: task.title, prompt: task.prompt, trackIssueId: trackIssue?.id, githubIssue: task.ghIssue ?? undefined },
    });
    const next = (r?.data as { task?: TaskDto } | undefined)?.task;
    if (next) router.push(`/app/crew/t/${next.id}`);
  };

  // Lo que dice el PR: se lee de GitHub solo cuando se pide. Arranca con todo elegido (para eso se trajo).
  const loadFeedback = async () => {
    const r = await act('feedback', `/api/crew/tasks/${task.id}/pr-feedback`, { method: 'GET' });
    const fb = (r?.data as { feedback?: Feedback } | undefined)?.feedback;
    if (!fb) return;
    setFeedback(fb);
    setPicked(new Set([...fb.checks.map((c) => c.id), ...fb.comments.map((c) => c.id)]));
  };
  const pick = (id: string, on: boolean) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  // Seguimiento: la tarea vuelve a la cola en la misma rama; la terminal arranca de cero y el diff se vuelve a pedir.
  const sendFollowUp = async () => {
    const prompt = followUp.trim();
    const fromPr = [...picked];
    if ((!prompt && !notes.length && !fromPr.length) || busy !== null) return;
    const sentKey = followKey;
    const r = await act('followUp', `/api/crew/tasks/${task.id}/follow-up`, { method: 'POST', json: { prompt, notes, feedback: fromPr, model: followModel } });
    const next = (r?.data as { task?: FullTask } | undefined)?.task;
    if (!next) return;
    writeFollowDraft(sentKey, '');
    changeNotes([]);
    setFeedback(null);
    setPicked(new Set());
    setTurns(next.turns);
    setLog('');
    setDiff(null);
    setDiffError('');
    setScope('all');
    setTab('terminal');
    setFollowUp('');
    setFollowModel(next.model);
    stick.current = true;
  };

  // Volver a intentar una ronda que falló: el mismo pedido (ya trae las notas y lo del PR que salieron con él) y el mismo
  // modelo, en la misma rama y desde lo que dejaron las rondas anteriores. Es un seguimiento más (cuenta para el tope).
  // Lo que estaba escrito para el seguimiento siguiente (texto y notas) pasa a la ronda nueva en vez de perderse.
  const retryRound = async () => {
    if (busy !== null || !task.currentPrompt) return;
    const nextRound = task.round + 1;
    writeFollowDraft(followDraftKey(initial.id, nextRound), followUp);
    try {
      if (notes.length) window.localStorage.setItem(`crew-notes:${initial.id}:${nextRound}`, JSON.stringify(notes));
    } catch {
      // Sin almacenamiento: quedan en la página mientras siga abierta.
    }
    const r = await act('retry', `/api/crew/tasks/${task.id}/follow-up`, { method: 'POST', json: { prompt: task.currentPrompt, model: task.model } });
    const next = (r?.data as { task?: FullTask } | undefined)?.task;
    if (!next) {
      // No arrancó: lo copiado a la ronda nueva se borra (si no, aparecería en el próximo seguimiento).
      writeFollowDraft(followDraftKey(initial.id, nextRound), '');
      try {
        window.localStorage.removeItem(`crew-notes:${initial.id}:${nextRound}`);
      } catch {
        // Nada que borrar.
      }
      return;
    }
    writeFollowDraft(followKey, '');
    try {
      window.localStorage.removeItem(notesKey);
    } catch {
      // Nada que borrar.
    }
    setTurns(next.turns);
    setLog('');
    setDiff(null);
    setDiffError('');
    setScope('all');
    setTab('terminal');
    setFollowModel(next.model);
    stick.current = true;
  };
  const failure = task.error ? failureHelp(task.error) : null;
  const canRetry = Boolean(failure?.retry) && task.status === 'failed' && canFollowUp(task);
  const fixHref = failure?.fix ? FIX_HREF[failure.fix] : undefined;

  // Abrir el PR o subirle los cambios: primero el diálogo con el título y la descripción (o el mensaje del commit).
  const openPrDialog = () => {
    setPrError('');
    setError('');
    setPrOpen(true);
  };
  const submitPr = async (input: PrSubmit) => {
    setBusy('pr');
    setPrError('');
    const r = await api<{ task?: TaskDto }>(`/api/crew/tasks/${task.id}/pr`, { method: 'POST', json: input });
    setBusy(null);
    if (!r.ok) {
      setPrError(errorText(r.data.error));
      return;
    }
    if (r.data.task) setTask((cur) => ({ ...cur, ...r.data.task }));
    setPrOpen(false);
  };

  // Abrirla (o verla terminar acá) la deja vista: en la lista ya no sale como nueva (lib/crew/task-seen).
  // "Marcar como no leída" (botón o Shift+U, como Gmail): vuelve a la lista con la marca puesta. `leaving` evita que un
  // refresco de la tarea mientras se va la vuelva a dar por vista.
  const leaving = useRef(false);
  useEffect(() => {
    if (!leaving.current && task.mine && task.finishedAt && !isActive(task.status)) markTaskSeen(task);
  }, [task]);
  const canMarkUnread = task.mine && Boolean(task.finishedAt) && !isActive(task.status);
  const markUnread = useCallback(() => {
    leaving.current = true;
    markTaskUnread(task);
    router.push('/app/crew/tasks');
  }, [task, router]);
  useEffect(() => {
    if (!canMarkUnread) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open], .modal-overlay') || !unreadKey(e)) return;
      e.preventDefault();
      markUnread();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canMarkUnread, markUnread]);

  // Anterior / siguiente: la lista de tareas guarda lo que mostraba (lib/crew/task-nav). Sin lista (link directo, ⌘K a
  // una tarea que no estaba en ella) no aparece nada. La página va con key={task.id}: al pasar de tarea arranca de cero.
  const [navIds, setNavIds] = useState<string[]>([]);
  useEffect(() => setNavIds(readTaskNav()), []);
  const nav = taskNeighbors(navIds, initial.id);
  const taskHref = (id: string | null) => (id ? `/app/crew/t/${id}` : null);
  const prevHref = taskHref(nav.prev);
  const nextHref = taskHref(nav.next);
  useEffect(() => {
    if (!prevHref && !nextHref) return;
    const onKey = (e: KeyboardEvent) => {
      // Con un diálogo abierto (PR, borrar), las teclas son de él.
      if (document.querySelector('dialog[open], .modal-overlay')) return;
      const dir = taskNavKey(e);
      const href = dir === 'prev' ? prevHref : dir === 'next' ? nextHref : null;
      if (!href) return;
      e.preventDefault();
      router.push(href);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prevHref, nextHref, router]);
  const navButton = (dir: 'prev' | 'next', href: string | null) => {
    const label = dir === 'prev' ? t('task.nav.prev') : t('task.nav.next');
    const props = {
      className: 'btn btn-ghost btn-icon',
      'aria-label': label,
      title: `${label} (${dir === 'prev' ? 'K' : 'J'})`,
      'aria-keyshortcuts': dir === 'prev' ? 'K' : 'J',
      'data-testid': `crew-task-nav-${dir}`,
    };
    const icon = (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d={dir === 'prev' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
      </svg>
    );
    return href ? (
      <Link href={href} {...props}>
        {icon}
      </Link>
    ) : (
      <button type="button" {...props} disabled>
        {icon}
      </button>
    );
  };
  // Siguiente nueva (N): de lo que la lista guardó, las tuyas terminadas que siguen sin abrir, después de esta. Se lee
  // después de marcar esta como vista (el efecto de arriba corre antes) y otra vez cuando la tarea cambia.
  const [newIds, setNewIds] = useState<string[]>([]);
  useEffect(() => {
    setNewIds(newTasksAfter(readTaskNav(), readTaskNavDone(), initial.id, readSeen()));
  }, [task, initial.id]);
  const nextNewHref = taskHref(newIds[0] ?? null);
  useEffect(() => {
    if (!nextNewHref) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open], .modal-overlay') || !newTaskKey(e)) return;
      e.preventDefault();
      router.push(nextNewHref);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nextNewHref, router]);
  const nextNew = nextNewHref ? (
    <Link href={nextNewHref} className="btn btn-ghost cw-next-new" title={`${t('task.nav.nextNew', { n: newIds.length })} (N)`} aria-keyshortcuts="N" data-testid="crew-next-new">
      <span className="cw-new-dot" aria-hidden="true" />
      {t('task.nav.nextNew', { n: newIds.length })}
    </Link>
  ) : null;
  const navGroup =
    (nav.index >= 0 && nav.total > 1) || nextNew ? (
      <div className="cw-task-nav" role="group" aria-label={t('task.nav.label')} data-testid="crew-task-nav">
        {nav.index >= 0 && nav.total > 1 && (
          <>
            {navButton('prev', prevHref)}
            <span className="cw-task-nav-pos" data-testid="crew-task-nav-pos">
              {t('task.nav.position', { n: nav.index + 1, total: nav.total })}
            </span>
            {navButton('next', nextHref)}
          </>
        )}
        {nextNew}
      </div>
    ) : null;

  const notesOn = canFollowUp(task);
  /** Un archivo del diff como estaba en el commit base, para las líneas sin cambios entre bloques (solo la dueña). */
  const loadBaseFile = async (f: { oldPath: string }): Promise<ContextSource> => {
    const r = await api<{ file: { text: string } }>(`/api/crew/tasks/${task.id}/diff?path=${encodeURIComponent(f.oldPath)}`);
    if (!r.ok) throw new Error(r.data.error ?? 'error');
    return { side: 'old', lines: sourceLines(r.data.file.text) };
  };
  const canPr = task.mine && task.status === 'done' && task.filesChanged > 0 && !task.prUrl;
  const canPush = canPushPr(task);
  const actions = task.mine ? (
    <div className="cw-actions">
      {canPush && (
        <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={openPrDialog} aria-haspopup="dialog" data-testid="crew-push-pr">
          {t('task.pushPr')}
        </button>
      )}
      {task.prUrl ? (
        <a className={canPush ? 'btn' : 'btn btn-primary'} href={task.prUrl} target="_blank" rel="noopener noreferrer" data-testid="crew-pr-link">
          {t('task.viewPr', { n: task.prNumber ?? 0 })}
        </a>
      ) : canPr ? (
        <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={openPrDialog} aria-haspopup="dialog" data-testid="crew-open-pr">
          {t('task.openPr')}
        </button>
      ) : null}
      {active && (
        <button type="button" className="btn" disabled={busy !== null} onClick={() => void act('cancel', `/api/crew/tasks/${task.id}/cancel`, { method: 'POST' })} data-testid="crew-cancel">
          {t('task.cancel')}
        </button>
      )}
      {!active && (
        <button type="button" className="btn" disabled={busy !== null} onClick={() => void rerun()} data-testid="crew-rerun">
          {busy === 'rerun' ? t('task.rerunning') : t('task.rerun')}
        </button>
      )}
      {!active && (
        <button
          type="button"
          className="btn"
          disabled={busy !== null}
          onClick={() => void act('archive', `/api/crew/tasks/${task.id}`, { method: 'PATCH', json: { archived: !task.archivedAt } }).then(() => router.refresh())}
          data-testid="crew-archive"
        >
          {task.archivedAt ? t('task.unarchive') : t('task.archive')}
        </button>
      )}
      {canMarkUnread && (
        <button type="button" className="btn" onClick={markUnread} title={`${t('task.markUnread')} (Shift+U)`} aria-keyshortcuts="Shift+U" data-testid="crew-mark-unread">
          {t('task.markUnread')}
        </button>
      )}
      <button type="button" className="btn" onClick={() => setRenaming(true)} data-testid="crew-rename">
        {t('task.rename')}
      </button>
      <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)} data-testid="crew-delete">
        {t('task.delete')}
      </button>
    </div>
  ) : (
    task.prUrl ? (
      <a className="btn" href={task.prUrl} target="_blank" rel="noopener noreferrer">
        {t('task.viewPr', { n: task.prNumber ?? 0 })}
      </a>
    ) : null
  );

  const title = renaming ? (
    <input
      className="input cw-rename"
      value={name}
      autoFocus
      maxLength={LIMITS.title}
      aria-label={t('task.rename')}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => void saveName()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setName(task.title);
          setRenaming(false);
        }
      }}
      data-testid="crew-rename-input"
    />
  ) : (
    <span data-testid="crew-title">{task.title}</span>
  );

  return (
    <div className="app-page ui-page cw-page">
      <PageHeader
        title={title}
        back={{ href: '/app/crew/tasks', label: t('nav.tasks') }}
        actions={
          navGroup || actions ? (
            <>
              {navGroup}
              {actions}
            </>
          ) : null
        }
      />
      {error && (
        <p className="ui-error" role="alert" data-testid="crew-error">
          {error}
        </p>
      )}
      <dl className="cw-facts">
        <div>
          <dt>{t('task.state')}</dt>
          <dd>
            <StatusMark status={task.status} />
            {task.archivedAt ? (
              <span className="ui-help" data-testid="crew-task-archived">
                {' · '}
                {t('task.archived')}
              </span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>{t('task.repo')}</dt>
          <dd className="cw-mono">{task.repo}</dd>
        </div>
        <div>
          <dt>{t('task.branch')}</dt>
          <dd className="cw-mono" data-testid="crew-branch">
            {task.baseBranch} → {task.branch}
          </dd>
        </div>
        <div>
          <dt>{t('task.agent')}</dt>
          <dd data-testid="crew-task-agent" data-agent={task.agent}>
            {t(`agent.${task.agent}`)}
            {task.model ? (
              <span data-testid="crew-task-model" data-model={task.model}>
                {' · '}
                {modelName(task.agent, task.model)}
              </span>
            ) : null}
            {task.keySource === 'workspace' ? (
              <span className="ui-help" data-testid="crew-task-key-source">
                {' · '}
                {t('task.workspaceKey')}
              </span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>{t('task.created')}</dt>
          <dd>
            <LocalText>{ago(task.createdAt)}</LocalText>
            {!task.mine && task.ownerName ? ` · ${t('task.sharedBy', { name: task.ownerName })}` : ''}
          </dd>
        </div>
        {trackIssue && (
          <div>
            <dt>{t('task.trackIssue')}</dt>
            <dd>
              <Link href={`/app/track/issues/${encodeURIComponent(trackIssue.identifier)}`} className="cw-mono" data-testid="crew-track-issue">
                {trackIssue.identifier}
              </Link>
            </dd>
          </div>
        )}
        {task.ghIssue ? (
          <div>
            <dt>{t('task.ghIssue')}</dt>
            <dd>
              <a href={`https://github.com/${task.repo}/issues/${task.ghIssue}`} target="_blank" rel="noreferrer noopener" className="cw-mono" data-testid="crew-gh-issue-link">
                #{task.ghIssue}
              </a>
            </dd>
          </div>
        ) : null}
        {task.cost && task.cost.usd > 0 ? (
          <div>
            <dt>{t('task.cost')}</dt>
            <dd className="num" data-testid="crew-task-cost">
              {usd(task.cost.usd)}
              {task.cost.estimated ? <span className="ui-help">{` · ${t('spend.estimated')}`}</span> : null}
            </dd>
          </div>
        ) : null}
        {task.filesChanged > 0 && (
          <div>
            <dt>{t('task.changes')}</dt>
            <dd className="num">{t('task.stats', { files: task.filesChanged, add: task.additions, del: task.deletions })}</dd>
          </div>
        )}
      </dl>
      {task.group && <TaskGroup group={task.group} currentId={task.id} currentStatus={task.status} />}
      {task.error && (
        <div className="cw-failure" role="status" data-testid="crew-failure" data-code={task.error}>
          <p data-testid="crew-task-error">{errorText(task.error)}</p>
          {task.mine && (canRetry || failure?.fix) ? (
            <div className="cw-failure-actions">
              {fixHref ? (
                <Link href={fixHref} className="btn" data-testid="crew-failure-fix">
                  {t(`task.failure.fix.${failure!.fix}`)}
                </Link>
              ) : failure?.fix === 'terminal' || failure?.fix === 'changes' ? (
                <button type="button" className="btn" onClick={() => setTab(failure.fix as Tab)} data-testid="crew-failure-fix">
                  {t(`task.failure.fix.${failure.fix}`)}
                </button>
              ) : null}
              {canRetry && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy !== null}
                  onClick={() => void retryRound()}
                  aria-describedby="cw-failure-hint"
                  data-testid="crew-failure-retry"
                >
                  {busy === 'retry' ? t('task.rerunning') : t('task.failure.retry')}
                </button>
              )}
            </div>
          ) : null}
          {/* Qué hace "Volver a intentar", a la vista (un title= no se ve en el teléfono ni con el teclado). */}
          {task.mine && canRetry && (
            <p className="cw-failure-hint" id="cw-failure-hint" data-testid="crew-failure-hint">
              {t('task.failure.retryHint')}
            </p>
          )}
        </div>
      )}
      {task.mine && (
        <label className="ui-check cw-share">
          <input
            type="checkbox"
            checked={task.shared}
            disabled={busy !== null}
            onChange={(e) => {
              // Al instante en la casilla; si el servidor no lo guarda, vuelve atrás.
              const shared = e.target.checked;
              setTask((cur) => ({ ...cur, shared }));
              void act('share', `/api/crew/tasks/${task.id}`, { method: 'PATCH', json: { shared } }).then((r) => {
                if (!r) setTask((cur) => ({ ...cur, shared: !shared }));
              });
            }}
            data-testid="crew-share"
          />
          <span>
            {t('task.share')}
            <span className="ui-help cw-block">{t('task.shareHint')}</span>
          </span>
        </label>
      )}
      {turns.length === 0 ? (
        <details className="cw-prompt-box">
          <summary>{t('task.prompt')}</summary>
          <p className="cw-prompt-text">{task.prompt}</p>
        </details>
      ) : (
        <details className="cw-prompt-box" data-testid="crew-history">
          <summary>{t('task.prompts', { n: turns.length + 1 })}</summary>
          <ol className="cw-turns">
            {turns.map((turn, i) => (
              <li key={i} className="cw-turn" data-testid="crew-turn" data-status={turn.status}>
                <div className="cw-turn-head">
                  <span className="cw-turn-name">{i === 0 ? t('task.original') : t('task.followUpN', { n: i })}</span>
                  <StatusMark status={turn.status} />
                  {turn.model ? (
                    <span className="ui-help" data-testid="crew-turn-model" data-model={turn.model}>
                      {modelName(task.agent, turn.model)}
                    </span>
                  ) : null}
                  {turn.costUsd ? (
                    <span className="ui-help num" data-testid="crew-turn-cost">
                      {usd(turn.costUsd)}
                    </span>
                  ) : null}
                </div>
                <p className="cw-prompt-text">{turn.prompt}</p>
                {turn.error && <p className="cw-turn-error">{errorText(turn.error)}</p>}
                <details className="cw-turn-log">
                  <summary>{t('task.roundOutput')}</summary>
                  <pre className="cw-term cw-term-small" tabIndex={0} aria-label={t('task.roundOutput')}>
                    {turn.log || t('task.noLog')}
                  </pre>
                </details>
              </li>
            ))}
            <li className="cw-turn is-current" data-testid="crew-turn-current">
              <div className="cw-turn-head">
                <span className="cw-turn-name">{t('task.followUpN', { n: turns.length })}</span>
                <span className="cw-turn-now">{t('task.current')}</span>
              </div>
              <p className="cw-prompt-text">{task.currentPrompt}</p>
            </li>
          </ol>
        </details>
      )}
      <div className="ui-tabs cw-tabs" role="tablist" aria-label={task.title}>
        {(['terminal', 'changes'] as const).map((k) => (
          <button key={k} type="button" role="tab" className="ui-tab" aria-selected={tab === k} aria-controls={`cw-panel-${k}`} onClick={() => setTab(k)} data-testid={`crew-tab-${k}`}>
            {t(`task.${k}`)}
          </button>
        ))}
      </div>
      {tab === 'terminal' ? (
        <div id="cw-panel-terminal" role="tabpanel" className="cw-term-wrap">
          <div className="cw-term-bar">
            <span className="cw-mono">
              {task.branch}
              {task.round > 0 ? ` · ${t('task.followUpN', { n: task.round })}` : ''}
            </span>
            {live && <span className="cw-live">{t('task.live')}</span>}
          </div>
          <pre
            ref={termRef}
            className="cw-term"
            tabIndex={0}
            aria-label={t('task.terminal')}
            data-testid="crew-terminal"
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            }}
          >
            {log || (active ? (task.status === 'running' ? t('task.noOutput') : t('task.waiting')) : t('task.noLog'))}
          </pre>
        </div>
      ) : (
        <div id="cw-panel-changes" role="tabpanel" className="cw-changes">
          {active ? (
            <EmptyState compact body={t('task.changesLater')} />
          ) : diffError ? (
            <p className="ui-error" role="alert">
              {diffError}
            </p>
          ) : !diff ? (
            <p className="ui-help" role="status">
              {t('task.loadingDiff')}
            </p>
          ) : diff.patch ? (
            <>
              {diff.lastRound && (
                <div className="cw-diff-scope" data-testid="crew-diff-scope">
                  <div className="cw-seg" role="group" aria-label={t('scope.label')}>
                    <button type="button" className="btn" aria-pressed={scope === 'all'} onClick={() => setScope('all')} data-testid="crew-diff-scope-all">
                      {t('scope.all', { n: diff.files.length })}
                    </button>
                    <button type="button" className="btn" aria-pressed={scope === 'last'} title={t('scope.lastHint')} onClick={() => setScope('last')} data-testid="crew-diff-scope-last">
                      {t('scope.last', { n: diff.lastRound.changed.length })}
                    </button>
                  </div>
                  {scope === 'last' && diff.lastRound.reverted.length > 0 && (
                    <p className="ui-help cw-diff-reverted" data-testid="crew-diff-reverted">
                      {t('scope.reverted', { n: diff.lastRound.reverted.length })}{' '}
                      {diff.lastRound.reverted.map((p, i) => (
                        <Fragment key={p}>
                          {i > 0 && ', '}
                          <span className="cw-mono">{p}</span>
                        </Fragment>
                      ))}
                    </p>
                  )}
                </div>
              )}
              <PatchExport patch={diff.patch} truncated={diff.truncated} branch={task.branch} baseBranch={task.baseBranch} pushed={!!task.prUrl} behind={!!task.prUrl && task.round > task.prRound} />
              {notesOn && (
                <div className="cw-notes-bar" role="status" data-testid="crew-notes-bar">
                  <span className="ui-help">{notes.length ? t('notes.pending', { n: notes.length }) : t('notes.hint')}</span>
                  {notes.length > 0 && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        followRef.current?.scrollIntoView({ block: 'center' });
                        followRef.current?.focus({ preventScroll: true });
                      }}
                      data-testid="crew-notes-write"
                    >
                      {t('notes.write')}
                    </button>
                  )}
                </div>
              )}
              {scope === 'last' && diff.lastRound && !diff.lastRound.changed.length ? (
                <EmptyState compact body={t('scope.none')} />
              ) : (
                <DiffView
                  patch={diff.patch}
                  truncated={diff.truncated}
                  notes={notesOn ? notes : []}
                  onNotes={notesOn ? changeNotes : undefined}
                  viewedKey={viewedKey('task', initial.id)}
                  only={scope === 'last' && diff.lastRound ? diff.lastRound.changed : undefined}
                  loadFile={task.mine ? loadBaseFile : undefined}
                />
              )}
            </>
          ) : (
            <EmptyState compact body={t('task.noChanges')} />
          )}
        </div>
      )}
      {task.mine && !active && (canFollowUp(task) ? (
        <form
          className="cw-follow"
          data-testid="crew-follow-up"
          onSubmit={(e) => {
            e.preventDefault();
            void sendFollowUp();
          }}
        >
          <label className="ui-field">
            <span className="label">{t('follow.label')}</span>
            <textarea
              ref={followRef}
              className="input cw-follow-input"
              rows={3}
              maxLength={LIMITS.prompt}
              value={followUp}
              onChange={(e) => changeFollowUp(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void sendFollowUp();
                }
              }}
              placeholder={t('follow.placeholder')}
              name="followUp"
              data-testid="crew-follow-up-input"
            />
            <span className="ui-help">
              {t('follow.hint', { branch: task.branch })}
              {task.prUrl ? ` ${t('follow.hintPr')}` : ''}
            </span>
          </label>
          <div className="cw-follow-model">
            <ModelField agent={task.agent} value={followModel} onChange={setFollowModel} testId="crew-follow-up-model" disabled={busy !== null} />
          </div>
          {task.prUrl && <PrFeedback feedback={feedback} loading={busy === 'feedback'} picked={picked} onLoad={() => void loadFeedback()} onPick={pick} />}
          <div className="cw-follow-foot">
            {picked.size > 0 && (
              <span className="ui-help cw-follow-notes" data-testid="crew-follow-up-feedback" data-count={picked.size}>
                {t('prfb.pending', { n: picked.size })}
              </span>
            )}
            {notes.length > 0 && (
              <>
                <span className="ui-help cw-follow-notes" data-testid="crew-follow-up-notes" data-count={notes.length}>
                  {t('notes.pending', { n: notes.length })}
                </span>
                <button type="button" className="btn" disabled={busy !== null} onClick={() => changeNotes([])} data-testid="crew-notes-discard">
                  {t('notes.discard')}
                </button>
              </>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy !== null || (!followUp.trim() && !notes.length && !picked.size)} data-testid="crew-follow-up-send">
              {busy === 'followUp'
                ? t('follow.sending')
                : followUp.trim()
                  ? t('follow.send')
                  : picked.size
                    ? t('follow.sendFeedback')
                    : notes.length
                      ? t('follow.sendNotes')
                      : t('follow.send')}
            </button>
          </div>
        </form>
      ) : (
        <p className="ui-help cw-follow-limit" data-testid="crew-follow-up-limit">
          {t('errors.too_many_follow_ups')}
        </p>
      ))}
      {prOpen && (
        <PrDialog
          taskId={task.id}
          kind={task.prUrl ? 'commit' : 'pr'}
          initialTitle={task.prUrl ? titleFromPrompt(task.currentPrompt || task.title) : task.title}
          initialBody={task.prUrl ? '' : clip(task.prompt, 3000)}
          canWrite={prText}
          busy={busy === 'pr'}
          error={prError}
          onSubmit={(input) => void submitPr(input)}
          onClose={() => setPrOpen(false)}
        />
      )}
      <ConfirmDialog
        open={confirmDelete}
        danger
        busy={busy === 'delete'}
        title={t('task.deleteTitle')}
        body={t('task.deleteBody')}
        confirmLabel={t('task.delete')}
        cancelLabel={t('form.cancel')}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const r = await act('delete', `/api/crew/tasks/${task.id}`, { method: 'DELETE' });
          setConfirmDelete(false);
          if (r) {
            router.push('/app/crew/tasks');
            router.refresh();
          }
        }}
      />
    </div>
  );
}
