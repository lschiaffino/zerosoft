'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import LocalText from '@/components/ui/LocalText';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { isActive, LIMITS, type TaskDto } from '@/lib/crew/types';
import { api, StatusMark, useAgo, useErrorText } from './ui';
import DiffView from './DiffView';

type Tab = 'terminal' | 'changes';
type Diff = { patch: string; truncated: boolean; files: Array<{ path: string; status: string }> };

/**
 * Una tarea: la terminal (la salida del agente en vivo mientras corre, la cola guardada cuando terminó), los cambios
 * (diff contra la rama base) y las acciones de quien la creó: abrir el PR, cancelar, compartir, renombrar y borrar.
 * Quien la ve compartida la lee, nada más.
 */
export default function CrewTask({ initial }: { initial: TaskDto & { log: string } }) {
  const t = useTranslations('crew');
  const router = useRouter();
  const errorText = useErrorText();
  const ago = useAgo();
  const [task, setTask] = useState(initial);
  const [log, setLog] = useState(initial.log);
  const [live, setLive] = useState(false);
  const [tab, setTab] = useState<Tab>('terminal');
  const [diff, setDiff] = useState<Diff | null>(null);
  const [diffError, setDiffError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(initial.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const termRef = useRef<HTMLPreElement>(null);
  const stick = useRef(true);

  const reload = useCallback(async () => {
    const r = await api<{ task: TaskDto & { log: string } }>(`/api/crew/tasks/${initial.id}`);
    if (r.ok) {
      setTask(r.data.task);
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
      json: { repo: task.repo, baseBranch: task.baseBranch, agent: task.agent, title: task.title, prompt: task.prompt },
    });
    const next = (r?.data as { task?: TaskDto } | undefined)?.task;
    if (next) router.push(`/app/crew/t/${next.id}`);
  };

  const canPr = task.mine && task.status === 'done' && task.filesChanged > 0 && !task.prUrl;
  const actions = task.mine ? (
    <div className="cw-actions">
      {task.prUrl ? (
        <a className="btn btn-primary" href={task.prUrl} target="_blank" rel="noopener noreferrer" data-testid="crew-pr-link">
          {t('task.viewPr', { n: task.prNumber ?? 0 })}
        </a>
      ) : canPr ? (
        <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void act('pr', `/api/crew/tasks/${task.id}/pr`, { method: 'POST', json: {} })} data-testid="crew-open-pr">
          {busy === 'pr' ? t('task.openingPr') : t('task.openPr')}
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
      <PageHeader title={title} back={{ href: '/app/crew', label: t('nav.tasks') }} actions={actions} />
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
          <dd>{t(`agent.${task.agent}`)}</dd>
        </div>
        <div>
          <dt>{t('task.created')}</dt>
          <dd>
            <LocalText>{ago(task.createdAt)}</LocalText>
            {!task.mine && task.ownerName ? ` · ${t('task.sharedBy', { name: task.ownerName })}` : ''}
          </dd>
        </div>
        {task.filesChanged > 0 && (
          <div>
            <dt>{t('task.changes')}</dt>
            <dd className="num">{t('task.stats', { files: task.filesChanged, add: task.additions, del: task.deletions })}</dd>
          </div>
        )}
      </dl>
      {task.error && (
        <p className="cw-failure" role="status" data-testid="crew-task-error">
          {errorText(task.error)}
        </p>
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
      <details className="cw-prompt-box">
        <summary>{t('task.prompt')}</summary>
        <p className="cw-prompt-text">{task.prompt}</p>
      </details>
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
            <span className="cw-mono">{task.branch}</span>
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
            <DiffView patch={diff.patch} truncated={diff.truncated} />
          ) : (
            <EmptyState compact body={t('task.noChanges')} />
          )}
        </div>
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
            router.push('/app/crew');
            router.refresh();
          }
        }}
      />
    </div>
  );
}
