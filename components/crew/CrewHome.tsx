'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import LocalText from '@/components/ui/LocalText';
import { newTaskKey, saveTaskNav } from '@/lib/crew/task-nav';
import { isNewTask, markSeen, markUnread, readOrStartSeen, writeSeen, type SeenState } from '@/lib/crew/task-seen';
import { isActive, LIMITS, PLAN, type CrewAgent, type CrewIssuePrefill, type CrewModel, type PlanPart, type RepoOption, type RunnerState, type TaskDto } from '@/lib/crew/types';
import { api, CrewDialog, StatusMark, useAgo, useErrorText } from './ui';
import { ModelField, useModelName } from './ModelField';
import SetupChecklist from './SetupChecklist';
import GhIssuePicker, { type GhIssuePick } from './GhIssuePicker';
import { pickRange, runEach, selectable } from '@/lib/crew/bulk';
import { taskMatch, taskQuery } from '@/lib/crew/task-search';

type View = 'all' | 'active' | 'finished' | 'archived';
const POLL_MS = 4000;
/** Lo que dura el aviso con Deshacer después de archivar o desarchivar. */
const UNDO_MS = 8000;

/** Lo que quedó en el diálogo de tarea nueva al cerrarlo sin crear: vuelve al reabrirlo. Solo en memoria de la página. */
interface NewTaskDraft {
  repo: string;
  baseBranch: string;
  agent: CrewAgent;
  model: CrewModel;
  title: string;
  prompt: string;
  ghIssue: GhIssuePick | null;
}

/**
 * Crew: las tareas en paralelo (las tuyas y las compartidas que podés ver), con su estado en vivo, y el formulario
 * para una tarea nueva. Mientras alguna corre, la lista se vuelve a pedir cada pocos segundos con la pestaña visible
 * (solo lecturas: el servidor no escribe nada hasta que algo cambia).
 */
export default function CrewHome({
  initialTasks,
  repos,
  connections,
  runner,
  openNew,
  fromIssue = null,
  canPlan = false,
}: {
  initialTasks: TaskDto[];
  repos: RepoOption[];
  connections: number;
  runner: RunnerState;
  openNew: boolean;
  /** Empezar desde un issue de Track (?issue=): el diálogo viene lleno con su título y su descripción. */
  fromIssue?: CrewIssuePrefill | null;
  /** El coordinador puede repartir un pedido en varias tareas (con la IA de la suite, o el corredor de prueba). */
  canPlan?: boolean;
}) {
  const t = useTranslations('crew');
  const router = useRouter();
  const ago = useAgo();
  const modelName = useModelName();
  const [tasks, setTasks] = useState(initialTasks);
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [issue, setIssue] = useState(fromIssue);
  const [loadError, setLoadError] = useState(false);
  // Esc por error, Cancelar o un clic afuera no tiran el pedido: queda acá hasta crear la tarea o recargar la página.
  const [draft, setDraft] = useState<NewTaskDraft | null>(null);
  const canCreate = runner.ready && repos.length > 0;

  useEffect(() => setTasks(initialTasks), [initialTasks]);
  useEffect(() => {
    if (openNew && canCreate) setFormOpen(true);
  }, [openNew, canCreate]);

  const anyActive = tasks.some((x) => isActive(x.status));
  const refresh = useCallback(async () => {
    const r = await api<{ tasks: TaskDto[] }>('/api/crew/tasks');
    if (r.ok) {
      setTasks(r.data.tasks);
      setLoadError(false);
    } else setLoadError(true);
  }, []);

  useEffect(() => {
    if (!anyActive) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [anyActive, refresh]);

  // Filtro por repositorio (como los filtros por proyecto de Conductor o Cursor): aparece con tareas en 2 o más repos.
  // '' = todos. Si el repo elegido se queda sin tareas, vuelve a todos.
  const [repo, setRepo] = useState('');
  const repoNames = useMemo(() => Array.from(new Set(tasks.map((x) => x.repo))).sort((a, b) => a.localeCompare(b)), [tasks]);
  const repoFilter = repo && repoNames.includes(repo) ? repo : '';
  const inRepo = useMemo(() => (repoFilter ? tasks.filter((x) => x.repo === repoFilter) : tasks), [tasks, repoFilter]);

  // Las archivadas salen de Todas, Trabajando y Terminadas y quedan solo en Archivadas (la pestaña aparece si hay).
  // Los números siguen al repositorio elegido.
  const counts = useMemo(() => {
    const listed = inRepo.filter((x) => !x.archivedAt);
    return { all: listed.length, active: listed.filter((x) => isActive(x.status)).length, finished: listed.filter((x) => !isActive(x.status)).length, archived: inRepo.length - listed.length };
  }, [inRepo]);
  const views: View[] = counts.archived > 0 || view === 'archived' ? ['all', 'active', 'finished', 'archived'] : ['all', 'active', 'finished'];
  // La misma búsqueda que ⌘K (lib/crew/task-search): cada palabra en cualquier parte, sin acentos; #N es el PR o el issue.
  const shown = useMemo(() => {
    const terms = taskQuery(query);
    return inRepo.filter(
      (x) =>
        (view === 'archived' ? Boolean(x.archivedAt) : !x.archivedAt && (view === 'all' || (view === 'active') === isActive(x.status))) &&
        taskMatch(x, terms) !== null,
    );
  }, [inRepo, view, query]);

  // Archivar o desarchivar (desde la fila o varias elegidas): la lista cambia al toque, vuelve atrás lo que el servidor
  // rechaza y queda un aviso con Deshacer unos segundos.
  const [archiveError, setArchiveError] = useState('');
  const [undo, setUndo] = useState<{ ids: string[]; archived: boolean; at: number } | null>(null);
  const errorText = useErrorText();
  const applyArchived = async (ids: string[], archived: boolean, offerUndo = true) => {
    if (!ids.length) return;
    setArchiveError('');
    setUndo(null);
    const stamp = new Date().toISOString();
    const before = new Map(tasks.filter((x) => ids.includes(x.id)).map((x) => [x.id, x.archivedAt]));
    setTasks((cur) => cur.map((x) => (before.has(x.id) ? { ...x, archivedAt: archived ? stamp : null } : x)));
    const r = await runEach(ids, async (id) => {
      const res = await api<{ task: TaskDto }>(`/api/crew/tasks/${id}`, { method: 'PATCH', json: { archived } });
      return res.ok ? { ok: true as const, value: res.data.task } : { ok: false as const, error: res.data.error ?? 'generic' };
    });
    const got = new Map(r.done.map((d) => [d.id, d.value]));
    const failed = new Set(r.failed);
    setTasks((cur) => cur.map((x) => got.get(x.id) ?? (failed.has(x.id) ? { ...x, archivedAt: before.get(x.id) ?? null } : x)));
    if (r.error) setArchiveError(errorText(r.error));
    if (offerUndo && r.done.length) setUndo({ ids: r.done.map((d) => d.id), archived, at: Date.now() });
  };
  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(id);
  }, [undo]);

  // Varias a la vez: casillas en las filas que se pueden archivar (o desarchivar, en Archivadas). Shift + clic elige
  // el rango desde la última casilla tocada. Cambiar de vista o de búsqueda suelta la selección; Esc también.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  const pickable = useMemo(() => shown.filter(selectable).map((x) => x.id), [shown]);
  const picked = pickable.filter((id) => selected.has(id));
  const clearPick = useCallback(() => {
    setSelected(new Set());
    anchor.current = null;
  }, []);
  useEffect(clearPick, [view, query, repoFilter, clearPick]);
  const anyPicked = picked.length > 0;
  useEffect(() => {
    if (!anyPicked || formOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) clearPick();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [anyPicked, formOpen, clearPick]);
  const pick = (id: string, on: boolean, shift: boolean) => {
    // El ancla se lee ya: React puede correr el updater después, cuando anchor.current ya es `id` (rango de una sola).
    const from = shift ? anchor.current : null;
    setSelected((cur) => pickRange(pickable, cur, id, on, from));
    anchor.current = id;
  };
  const archivePicked = () => {
    const ids = picked;
    clearPick();
    void applyArchived(ids, view !== 'archived');
  };

  // Nuevas desde que las miraste (lib/crew/task-seen): se lee del navegador después de montar, así el HTML del servidor
  // no cambia. Abrir la tarea la marca vista; "Marcar como vistas" limpia las que se ven ahora (sobre lo guardado, que
  // otra pestaña pudo haber cambiado).
  const [seen, setSeen] = useState<SeenState | null>(null);
  useEffect(() => setSeen(readOrStartSeen()), []);
  const newShown = seen ? shown.filter((x) => isNewTask(x, seen)) : [];
  const markAllSeen = () => {
    if (!seen) return;
    const next = markSeen(readOrStartSeen(), newShown);
    writeSeen(next);
    setSeen(next);
  };
  // Las elegidas: "Marcar como no leídas" si alguna no está marcada, si no "Marcar como leídas" (como Gmail).
  const pickedDone = seen ? shown.filter((x) => selected.has(x.id) && x.mine && x.finishedAt && !isActive(x.status)) : [];
  const pickedUnread = pickedDone.length > 0 && pickedDone.every((x) => isNewTask(x, seen));
  const markPicked = () => {
    const cur = readOrStartSeen();
    const next = pickedUnread ? markSeen(cur, pickedDone) : markUnread(cur, pickedDone);
    writeSeen(next);
    setSeen(next);
  };

  // La página de una tarea camina con J/K por lo que se ve acá, con su pestaña y su búsqueda (lib/crew/task-nav).
  // Con las tuyas terminadas (id → finishedAt), para que N ("siguiente nueva") sepa cuáles siguen nuevas desde la tarea.
  const shownIds = shown.map((x) => x.id).join(',');
  const shownDone = JSON.stringify(Object.fromEntries(shown.filter((x) => x.mine && x.finishedAt && !isActive(x.status)).map((x) => [x.id, x.finishedAt])));
  useEffect(() => saveTaskNav(shownIds ? shownIds.split(',') : [], JSON.parse(shownDone) as Record<string, string>), [shownIds, shownDone]);
  // N abre la primera nueva de lo que se ve (en la tarea, N sigue con la próxima).
  const firstNew = newShown[0]?.id ?? null;
  useEffect(() => {
    if (!firstNew || formOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open], .modal-overlay') || !newTaskKey(e)) return;
      e.preventDefault();
      router.push(`/app/crew/t/${firstNew}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [firstNew, formOpen, router]);

  const newButton = canCreate ? (
    <button type="button" className="btn btn-primary" onClick={() => setFormOpen(true)} data-testid="crew-new">
      {t('nav.newTask')}
    </button>
  ) : null;

  return (
    <div className="app-page ui-page cw-page">
      <PageHeader title={t('nav.tasks')} description={t('home.desc')} actions={newButton} />
      {!canCreate && <SetupChecklist runner={runner} connections={connections} repos={repos.length} compact={tasks.length > 0} />}
      {loadError && (
        <p className="ui-error" role="alert">
          {t('home.loadError')}
        </p>
      )}
      {archiveError && (
        <p className="ui-error" role="alert" data-testid="crew-archive-error">
          {archiveError}
        </p>
      )}
      {tasks.length === 0 ? (
        canCreate ? (
          <EmptyState
            product="crew"
            title={t('home.emptyTitle')}
            body={t('home.emptyBody')}
            action={
              <button type="button" className="btn btn-primary" onClick={() => setFormOpen(true)}>
                {t('nav.newTask')}
              </button>
            }
          />
        ) : null
      ) : (
        <>
          <div className="cw-toolbar">
            <div className="ui-tabs cw-tabs" role="tablist" aria-label={t('nav.tasks')}>
              {views.map((v) => (
                <button key={v} type="button" role="tab" className="ui-tab" aria-selected={view === v} onClick={() => setView(v)} data-testid={`crew-view-${v}`}>
                  {t(`home.view.${v}`)}
                  <span className="cw-count num">{counts[v]}</span>
                </button>
              ))}
            </div>
            {newShown.length > 0 && (
              <button type="button" className="btn btn-ghost cw-mark-seen" onClick={markAllSeen} data-testid="crew-mark-seen">
                {t('home.markSeen', { n: newShown.length })}
              </button>
            )}
            <div role="search" className={`cw-search${repoNames.length > 1 ? ' has-repo' : ''}`}>
              {repoNames.length > 1 && (
                <select className="input cw-repo-filter" value={repoFilter} onChange={(e) => setRepo(e.target.value)} aria-label={t('home.repoFilter')} data-testid="crew-repo-filter">
                  <option value="">{t('home.allRepos')}</option>
                  {repoNames.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              )}
              <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('home.search')} aria-label={t('home.search')} data-testid="crew-search" />
            </div>
          </div>
          {anyPicked && (
            <div className="cw-bulk" role="region" aria-label={t('home.bulk.label')} data-testid="crew-bulk">
              <span className="cw-bulk-count num" role="status" data-testid="crew-bulk-count" data-n={picked.length}>
                {t('home.bulk.selected', { n: picked.length })}
              </span>
              <button type="button" className="btn btn-primary" onClick={archivePicked} data-testid="crew-bulk-archive">
                {view === 'archived' ? t('task.unarchive') : t('task.archive')}
              </button>
              {pickedDone.length > 0 && (
                <button type="button" className="btn" onClick={markPicked} data-testid="crew-bulk-unread" data-unread={pickedUnread ? 'true' : undefined}>
                  {pickedUnread ? t('home.bulk.markRead') : t('home.bulk.markUnread')}
                </button>
              )}
              {picked.length < pickable.length && (
                <button type="button" className="btn" onClick={() => setSelected(new Set(pickable))} data-testid="crew-bulk-all">
                  {t('home.bulk.all', { n: pickable.length })}
                </button>
              )}
              <button type="button" className="btn" onClick={clearPick} data-testid="crew-bulk-clear">
                {t('home.bulk.clear')}
              </button>
            </div>
          )}
          {shown.length === 0 ? (
            <EmptyState compact body={!query.trim() && view !== 'archived' && counts.archived > 0 && counts.all === 0 ? t('home.allArchived') : t('home.noMatch')} />
          ) : (
            <ul className={`cw-list${pickable.length ? ' has-pick' : ''}`} data-testid="crew-list" aria-live="polite">
              {shown.map((x) => (
                <li
                  key={x.id}
                  className="cw-row"
                  data-testid="crew-row"
                  data-status={x.status}
                  data-picked={selected.has(x.id) ? 'true' : undefined}
                  data-new={seen && isNewTask(x, seen) ? 'true' : undefined}
                >
                  {pickable.length > 0 &&
                    (selectable(x) ? (
                      <label className="cw-row-pick">
                        <input
                          type="checkbox"
                          checked={selected.has(x.id)}
                          onChange={(e) => pick(x.id, e.target.checked, (e.nativeEvent as MouseEvent).shiftKey === true)}
                          aria-label={t('home.bulk.pick', { title: x.title })}
                          data-testid="crew-row-pick"
                        />
                      </label>
                    ) : (
                      <span className="cw-row-pick" aria-hidden="true" />
                    ))}
                  <Link href={`/app/crew/t/${x.id}`} className="cw-row-main">
                    <span className="cw-row-title">
                      {seen && isNewTask(x, seen) ? (
                        <span className="cw-new-dot" data-testid="crew-row-new" title={t('home.newSince')}>
                          <span className="sr-only">{t('home.newSince')}</span>
                        </span>
                      ) : null}
                      {x.title}
                    </span>
                    <span className="cw-row-meta">
                      <span className="cw-mono">{x.repo}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="cw-mono">{x.branch}</span>
                    </span>
                    <span className="cw-row-meta">
                      {t(`agent.${x.agent}`)}
                      {x.model ? ` (${modelName(x.agent, x.model)})` : ''}
                      <span aria-hidden="true"> · </span>
                      <LocalText>{ago(x.createdAt)}</LocalText>
                      {x.group ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span data-testid="crew-row-group">{t('group.part', { n: x.group.part, total: x.group.parts })}</span>
                        </>
                      ) : null}
                      {!x.mine && x.ownerName ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          {t('task.sharedBy', { name: x.ownerName })}
                        </>
                      ) : null}
                    </span>
                  </Link>
                  <span className="cw-row-side">
                    <StatusMark status={x.status} />
                    {x.filesChanged > 0 && (
                      <span className="cw-stat num" aria-label={t('task.statsLabel', { files: x.filesChanged, add: x.additions, del: x.deletions })}>
                        <span className="cw-add">+{x.additions}</span> <span className="cw-del">−{x.deletions}</span>
                      </span>
                    )}
                    {x.prNumber != null && <span className="cw-row-meta">{t('task.prShort', { n: x.prNumber })}</span>}
                  </span>
                  {x.mine && (x.archivedAt || !isActive(x.status)) ? (
                    <button
                      type="button"
                      className="cw-row-archive"
                      onClick={() => void applyArchived([x.id], !x.archivedAt)}
                      aria-label={x.archivedAt ? t('home.unarchiveTask', { title: x.title }) : t('home.archiveTask', { title: x.title })}
                      title={x.archivedAt ? t('task.unarchive') : t('task.archive')}
                      data-testid="crew-row-archive"
                    >
                      {x.archivedAt ? (
                        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                          <path d="M3 8a5 5 0 1 0 1.5-3.6M3 2.5v2.5h2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                          <path d="M2 3.5h12v3H2zM3 6.5v6.5h10V6.5M6.5 9h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
                        </svg>
                      )}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {undo && (
        <div className="ui-toasts cw-undo-toasts" role="status" aria-live="polite">
          <div className="ui-toast" data-testid="crew-undo-toast" data-n={undo.ids.length}>
            <span>{undo.archived ? t('home.bulk.archived', { n: undo.ids.length }) : t('home.bulk.unarchived', { n: undo.ids.length })}</span>
            <button
              type="button"
              className="ui-toast-action"
              onClick={() => {
                const last = undo;
                setUndo(null);
                void applyArchived(last.ids, !last.archived, false);
              }}
              data-testid="crew-undo"
            >
              {t('home.bulk.undo')}
            </button>
            <button type="button" className="ui-toast-action" onClick={() => setUndo(null)} aria-label={t('home.bulk.dismiss')} data-testid="crew-undo-dismiss">
              ×
            </button>
          </div>
        </div>
      )}
      {formOpen && (
        <NewTaskDialog
          repos={repos}
          agents={runner.agents}
          fromIssue={issue}
          canPlan={canPlan}
          draft={issue ? null : draft}
          onClose={(left) => {
            setFormOpen(false);
            // Desde un issue de Track no se guarda nada: cerrar sin crear suelta el issue y "Nueva tarea" vuelve a lo
            // que había escrito a mano antes.
            if (!issue) setDraft(left);
            setIssue(null);
          }}
          onCreated={(created) => {
            setDraft(null);
            setTasks((cur) => [...created.slice().reverse(), ...cur]);
            setFormOpen(false);
            // Un grupo abre su primera parte, que lista todas.
            router.push(`/app/crew/t/${created[0].id}`);
          }}
        />
      )}
    </div>
  );
}

function NewTaskDialog({
  repos,
  agents,
  fromIssue,
  canPlan,
  draft,
  onClose,
  onCreated,
}: {
  repos: RepoOption[];
  agents: CrewAgent[];
  fromIssue: CrewIssuePrefill | null;
  canPlan: boolean;
  /** El borrador de la vez anterior (nunca junto con un issue de Track). */
  draft: NewTaskDraft | null;
  /** Al cerrar sin crear: lo que quedó escrito, o null si no había nada. */
  onClose: (left: NewTaskDraft | null) => void;
  /** Una tarea, o las partes de un pedido repartido en orden. */
  onCreated: (t: TaskDto[]) => void;
}) {
  const t = useTranslations('crew');
  const errorText = useErrorText();
  // El texto del borrador vuelve siempre; el resto solo si su repo y su agente siguen en las listas (si no, el issue
  // o el modelo no aplican).
  const kept = draft && repos.some((r) => r.repo === draft.repo) && agents.includes(draft.agent) ? draft : null;
  const [repo, setRepo] = useState(kept?.repo ?? repos[0]?.repo ?? '');
  const [baseBranch, setBaseBranch] = useState(kept?.baseBranch ?? '');
  const [agent, setAgent] = useState<CrewAgent>(kept?.agent ?? agents[0] ?? 'claude-code');
  // El modelo (Claude Code) o el nivel de razonamiento (Codex): cambiar de agente vuelve al del agente.
  const [model, setModel] = useState<CrewModel>(kept?.model ?? '');
  const [title, setTitle] = useState(fromIssue?.title ?? draft?.title ?? '');
  const [prompt, setPrompt] = useState(fromIssue?.prompt ?? draft?.prompt ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Desde un issue de GitHub del repo elegido: el número viaja con la tarea y el PR lo cierra.
  const [ghIssue, setGhIssue] = useState<GhIssuePick | null>(kept?.ghIssue ?? null);
  const [picker, setPicker] = useState(false);
  const openRef = useRef<HTMLButtonElement>(null);
  // El coordinador: null = sin repartir; una lista = el reparto para revisar antes de arrancar las tareas.
  const [plan, setPlan] = useState<PlanPart[] | null>(null);
  const [planNote, setPlanNote] = useState('');
  const [planning, setPlanning] = useState(false);
  const planRef = useRef<HTMLDivElement>(null);

  const close = () =>
    onClose(prompt.trim() || title.trim() || ghIssue ? { repo, baseBranch, agent, model, title, prompt, ghIssue } : null);

  const pickIssue = (issue: GhIssuePick) => {
    // Lo que había escrito a mano se reemplaza solo si estaba vacío o venía de otro issue.
    if (!prompt.trim() || prompt === ghIssue?.prompt) setPrompt(issue.prompt);
    if (!title.trim() || title === ghIssue?.title) setTitle(issue.title);
    setGhIssue(issue);
    setPicker(false);
  };

  const unlinkIssue = () => {
    if (ghIssue && prompt === ghIssue.prompt) setPrompt('');
    if (ghIssue && title === ghIssue.title) setTitle('');
    setGhIssue(null);
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || !prompt.trim() || !repo) return;
    setBusy(true);
    setError('');
    const r = await api<{ task: TaskDto }>('/api/crew/tasks', {
      method: 'POST',
      json: { repo, baseBranch: baseBranch.trim() || undefined, agent, model: model || undefined, title: title.trim() || undefined, prompt, trackIssueId: fromIssue?.issueId, githubIssue: ghIssue?.number },
    });
    setBusy(false);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return;
    }
    onCreated([r.data.task]);
  };

  const askPlan = async () => {
    if (busy || !prompt.trim() || !repo) return;
    setBusy(true);
    setPlanning(true);
    setError('');
    setPlanNote('');
    const r = await api<{ parts: PlanPart[] }>('/api/crew/plan', { method: 'POST', json: { repo, baseBranch: baseBranch.trim() || undefined, request: prompt } });
    setBusy(false);
    setPlanning(false);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return;
    }
    if (r.data.parts.length < PLAN.minParts) {
      // No hay partes independientes: se arranca como una sola tarea.
      setPlanNote(t('plan.single'));
      return;
    }
    setPlan(r.data.parts);
    requestAnimationFrame(() => planRef.current?.querySelector<HTMLInputElement>('input')?.focus());
  };

  const planReady = (plan ?? []).filter((p) => p.prompt.trim()).length >= PLAN.minParts;
  const submitPlan = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || !plan || !planReady) return;
    setBusy(true);
    setError('');
    const parts = plan.filter((p) => p.prompt.trim()).map((p) => ({ title: p.title.trim(), prompt: p.prompt.trim() }));
    const r = await api<{ tasks: TaskDto[] }>('/api/crew/groups', {
      method: 'POST',
      json: { repo, baseBranch: baseBranch.trim() || undefined, agent, model: model || undefined, request: prompt, parts },
    });
    setBusy(false);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return;
    }
    onCreated(r.data.tasks);
  };

  const editPart = (i: number, patch: Partial<PlanPart>) => setPlan((cur) => (cur ? cur.map((p, j) => (j === i ? { ...p, ...patch } : p)) : cur));

  if (plan) {
    const n = plan.filter((p) => p.prompt.trim()).length;
    return (
      <CrewDialog open title={t('plan.title')} onClose={close} testId="crew-new-dialog">
        <form onSubmit={submitPlan}>
          <div className="ui-modal-body ui-fields" ref={planRef} data-testid="crew-plan">
            <p className="ui-help">{t('plan.intro', { repo })}</p>
            <ol className="cw-plan">
              {plan.map((p, i) => (
                <li key={i} className="cw-plan-part" data-testid="crew-plan-part">
                  <div className="cw-plan-head">
                    <span className="label">{t('plan.partN', { n: i + 1 })}</span>
                    <button
                      type="button"
                      className="btn btn-ghost cw-icon-btn"
                      onClick={() => setPlan((cur) => (cur ? cur.filter((_, j) => j !== i) : cur))}
                      aria-label={t('plan.remove', { n: i + 1 })}
                      data-testid="crew-plan-remove"
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  </div>
                  <label className="ui-field">
                    <span className="label">{t('form.titleLabel')}</span>
                    <input className="input" value={p.title} onChange={(e) => editPart(i, { title: e.target.value })} maxLength={PLAN.title} name={`part-title-${i}`} data-testid="crew-plan-title" />
                  </label>
                  <label className="ui-field">
                    <span className="label">{t('plan.partPrompt')}</span>
                    <textarea
                      className="input cw-plan-prompt"
                      rows={3}
                      maxLength={PLAN.part}
                      value={p.prompt}
                      onChange={(e) => editPart(i, { prompt: e.target.value })}
                      name={`part-prompt-${i}`}
                      data-testid="crew-plan-prompt"
                    />
                  </label>
                </li>
              ))}
            </ol>
            {plan.length < PLAN.maxParts && (
              <button type="button" className="btn btn-ghost cw-gh-open" onClick={() => setPlan((cur) => (cur ? [...cur, { title: '', prompt: '' }] : cur))} data-testid="crew-plan-add">
                {t('plan.add')}
              </button>
            )}
            <p className="ui-help">{t('plan.hint')}</p>
            {error && (
              <p className="ui-error" role="alert" data-testid="crew-form-error">
                {error}
              </p>
            )}
          </div>
          <div className="ui-modal-foot cw-dialog-foot">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPlan(null);
                setError('');
              }}
              disabled={busy}
              data-testid="crew-plan-back"
            >
              {t('plan.back')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !planReady} data-testid="crew-plan-start">
              {busy ? t('form.starting') : t('plan.start', { n })}
            </button>
          </div>
        </form>
      </CrewDialog>
    );
  }

  return (
    <CrewDialog open title={t('form.title')} onClose={close} testId="crew-new-dialog">
      <form onSubmit={submit}>
        <div className="ui-modal-body ui-fields">
          {fromIssue && (
            <p className="ui-help cw-from-issue" data-testid="crew-from-issue">
              {t('form.fromIssue', { identifier: fromIssue.identifier })}
            </p>
          )}
          <label className="ui-field">
            <span className="label">{t('form.repo')}</span>
            <select
              className="input"
              value={repo}
              onChange={(e) => {
                setRepo(e.target.value);
                // El issue es de un repo: cambiar de repo lo suelta.
                unlinkIssue();
                setPicker(false);
              }}
              name="repo"
              data-testid="crew-repo"
            >
              {repos.map((r) => (
                <option key={r.repo} value={r.repo}>
                  {r.repo}
                </option>
              ))}
            </select>
            <span className="ui-help">{t('form.repoHint')}</span>
          </label>
          {!fromIssue &&
            (ghIssue ? (
              <div className="cw-gh-linked" data-testid="crew-gh-linked" data-number={ghIssue.number}>
                <p className="ui-help">
                  <a href={ghIssue.url} target="_blank" rel="noreferrer noopener">
                    {t('form.fromGhIssue', { number: ghIssue.number })}
                  </a>
                </p>
                <button type="button" className="btn btn-ghost cw-icon-btn" onClick={unlinkIssue} aria-label={t('form.ghIssueRemove')} data-testid="crew-gh-issue-remove">
                  <span aria-hidden="true">×</span>
                </button>
              </div>
            ) : picker && repo ? (
              <GhIssuePicker key={repo} repo={repo} onPick={pickIssue} onClose={() => {
                  setPicker(false);
                  // El foco vuelve al botón que abrió la lista.
                  requestAnimationFrame(() => openRef.current?.focus());
                }}
              />
            ) : (
              <button type="button" className="btn btn-ghost cw-gh-open" onClick={() => setPicker(true)} disabled={!repo} ref={openRef} data-testid="crew-gh-issue-open">
                {t('form.ghIssue')}
              </button>
            ))}
          <label className="ui-field">
            <span className="label">{t('form.base')}</span>
            <input className="input cw-mono" value={baseBranch} onChange={(e) => setBaseBranch(e.target.value)} maxLength={LIMITS.branch} placeholder={t('form.basePlaceholder')} name="baseBranch" autoComplete="off" spellCheck={false} />
          </label>
          <div className="cw-field-row">
            <label className="ui-field">
              <span className="label">{t('form.agent')}</span>
              <select
                className="input"
                value={agent}
                onChange={(e) => {
                  setAgent(e.target.value as CrewAgent);
                  setModel('');
                }}
                name="agent"
                data-testid="crew-agent"
              >
                {agents.map((a) => (
                  <option key={a} value={a}>
                    {t(`agent.${a}`)}
                  </option>
                ))}
              </select>
            </label>
            <ModelField agent={agent} value={model} onChange={setModel} testId="crew-model" />
          </div>
          <label className="ui-field">
            <span className="label">{t('form.prompt')}</span>
            <textarea
              className="input cw-prompt"
              required
              rows={6}
              maxLength={LIMITS.prompt}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder={t('form.promptPlaceholder')}
              name="prompt"
              autoFocus
              data-testid="crew-prompt"
            />
            <span className="ui-help">{t('form.promptHint')}</span>
          </label>
          <label className="ui-field">
            <span className="label">{t('form.titleLabel')}</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={LIMITS.title} name="title" placeholder={t('form.titlePlaceholder')} />
          </label>
          {planNote && (
            <p className="ui-help" role="status" data-testid="crew-plan-single">
              {planNote}
            </p>
          )}
          {error && (
            <p className="ui-error" role="alert" data-testid="crew-form-error">
              {error}
            </p>
          )}
        </div>
        <div className="ui-modal-foot cw-dialog-foot">
          {canPlan && !fromIssue && !ghIssue && (
            <button type="button" className="btn btn-ghost cw-plan-open" onClick={() => void askPlan()} disabled={busy || !prompt.trim() || !repo} data-testid="crew-plan-open">
              {planning ? t('plan.planning') : t('plan.open')}
            </button>
          )}
          <button type="button" className="btn" onClick={close}>
            {t('form.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !prompt.trim() || !repo} data-testid="crew-start">
            {busy && !planning ? t('form.starting') : t('form.start')}
          </button>
        </div>
      </form>
    </CrewDialog>
  );
}
