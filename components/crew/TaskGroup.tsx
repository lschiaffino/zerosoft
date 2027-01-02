'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { isActive, PR_TEXT, type GroupPrDto, type TaskDto, type TaskGroupDto } from '@/lib/crew/types';
import { api, CrewDialog, StatusMark, useErrorText } from './ui';

type Conflict = { path: string; parts: number[] };

const POLL_MS = 5000;

/**
 * Las partes de un pedido repartido por el coordinador, en orden, con su estado: cuántas terminaron y un link a cada
 * una. Mientras alguna corre, se vuelve a pedir con la pestaña visible (solo lecturas). Solo muestra las que quien
 * mira puede ver (las suyas, o las compartidas con un repo que también ve).
 */
export default function TaskGroup({ group, currentId, currentStatus }: { group: TaskGroupDto; currentId: string; currentStatus: TaskDto['status'] }) {
  const t = useTranslations('crew.group');
  const tt = useTranslations('crew.task');
  const tp = useTranslations('crew.prText');
  const locale = useLocale();
  const errorText = useErrorText();
  const [parts, setParts] = useState<TaskDto[] | null>(null);
  const [pr, setPr] = useState<GroupPrDto | null>(null);
  const [error, setError] = useState(false);
  const [joining, setJoining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [pushed, setPushed] = useState(false);

  const load = useCallback(async () => {
    const r = await api<{ tasks: TaskDto[]; groupPr?: GroupPrDto | null }>(`/api/crew/tasks?group=${encodeURIComponent(group.id)}`);
    if (r.ok) {
      setParts(r.data.tasks);
      setPr(r.data.groupPr ?? null);
      setError(false);
    } else setError(true);
  }, [group.id]);

  // La tarea abierta cambia de estado por su propio stream: se vuelve a leer el grupo cuando eso pasa.
  useEffect(() => {
    void load();
  }, [load, currentStatus]);

  const anyActive = (parts ?? []).some((p) => isActive(p.status));
  useEffect(() => {
    if (!anyActive) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [anyActive, load]);

  const list = parts ?? [];
  const done = list.filter((p) => p.status === 'done').length;
  // Juntar: solo quien repartió el pedido (todas las partes son suyas), con todo terminado y al menos dos con cambios.
  const ready = list.filter((p) => p.status === 'done' && p.filesChanged > 0);
  const left = list.filter((p) => !ready.includes(p));
  const canJoin = list.length > 0 && list.every((p) => p.mine) && !anyActive && ready.length >= 2;
  // Con el PR abierto, subir vuelve a tener sentido cuando alguna parte cambió después (un seguimiento).
  const partsChanged = !!pr && ready.some((p) => p.updatedAt > pr.updatedAt);
  const listOf = (ns: number[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(ns.map(String));

  const send = async (input: { title?: string; body?: string; draft?: boolean }) => {
    setBusy(true);
    setActionError('');
    setConflicts([]);
    setPushed(false);
    const r = await api<{ pr?: GroupPrDto; error?: string; conflicts?: Conflict[] }>('/api/crew/groups/pr', {
      method: 'POST',
      body: JSON.stringify({ group: group.id, ...input }),
    });
    setBusy(false);
    if (r.ok && r.data.pr) {
      const wasOpen = !!pr;
      setPr(r.data.pr);
      setJoining(false);
      setPushed(wasOpen);
      return;
    }
    if (r.data.error === 'group_conflict' && r.data.conflicts?.length) {
      setJoining(false);
      setConflicts(r.data.conflicts);
      return;
    }
    setActionError(errorText(r.data.error));
  };

  return (
    <section className="cw-group" aria-labelledby="cw-group-title" data-testid="crew-group" data-parts={group.parts}>
      <div className="cw-group-head">
        <h2 id="cw-group-title" className="cw-group-title">
          {t('title', { title: group.title })}
        </h2>
        {parts && (
          <span className="ui-help num" data-testid="crew-group-progress" data-done={done} data-total={group.parts}>
            {t('progress', { done, total: group.parts })}
          </span>
        )}
      </div>
      {error ? (
        <p className="ui-error" role="alert">
          {t('loadError')}
        </p>
      ) : !parts ? (
        <p className="ui-help" role="status">
          {t('loading')}
        </p>
      ) : (
        <ol className="cw-list cw-group-list">
          {list.map((p) => (
            <li key={p.id} className="cw-row" data-testid="crew-group-part" data-status={p.status} data-part={p.group?.part ?? 0}>
              <Link href={`/app/crew/t/${p.id}`} className="cw-row-main" aria-current={p.id === currentId ? 'page' : undefined}>
                <span className="cw-row-title">{p.title}</span>
                <span className="cw-row-meta">
                  {t('part', { n: p.group?.part ?? 0, total: group.parts })}
                  <span aria-hidden="true"> · </span>
                  <span className="cw-mono">{p.branch}</span>
                </span>
              </Link>
              <span className="cw-row-side">
                <StatusMark status={p.status} />
                {p.prNumber != null && <span className="cw-row-meta">{tt('prShort', { n: p.prNumber })}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {(pr || canJoin) && (
        <div className="cw-group-foot" data-testid="crew-group-join-area">
          {pr ? (
            <>
              <a href={pr.url} target="_blank" rel="noreferrer noopener" className="btn cw-group-pr" data-testid="crew-group-pr" data-number={pr.number}>
                {t('prLink', { n: pr.number, parts: listOf(pr.parts) })}
              </a>
              {canJoin && partsChanged && (
                <button type="button" className="btn" onClick={() => void send({})} disabled={busy} data-testid="crew-group-push">
                  {busy ? t('pushing') : t('push')}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setActionError('');
                  setJoining(true);
                }}
                data-testid="crew-group-join"
              >
                {t('join')}
              </button>
              <span className="ui-help">{t('joinHint', { n: ready.length })}</span>
            </>
          )}
        </div>
      )}
      {pushed && (
        <p className="ui-help" role="status" data-testid="crew-group-pushed">
          {t('pushed')}
        </p>
      )}
      {!joining && actionError && (
        <p className="ui-error" role="alert" data-testid="crew-group-error">
          {actionError}
        </p>
      )}
      {conflicts.length > 0 && (
        <div className="cw-group-conflicts" role="alert" data-testid="crew-group-conflicts">
          <p className="cw-group-conflicts-title">{t('conflictTitle')}</p>
          <ul>
            {conflicts.map((c) => (
              <li key={c.path} data-testid="crew-group-conflict" data-path={c.path}>
                <span className="cw-mono">{t('conflictFile', { path: c.path, parts: listOf(c.parts) })}</span>
              </li>
            ))}
          </ul>
          <p className="ui-help">{t('conflictHelp')}</p>
        </div>
      )}
      {joining && (
        <JoinDialog
          title={group.title}
          ready={ready}
          left={left}
          busy={busy}
          error={actionError}
          labels={{ t, tp }}
          onSubmit={(input) => void send(input)}
          onClose={() => {
            if (busy) return;
            setJoining(false);
            setActionError('');
          }}
        />
      )}
    </section>
  );
}

/** El título y la descripción del PR que junta las partes, con qué partes entran y cuáles quedan afuera. */
function JoinDialog({
  title: initialTitle,
  ready,
  left,
  busy,
  error,
  labels: { t, tp },
  onSubmit,
  onClose,
}: {
  title: string;
  ready: TaskDto[];
  left: TaskDto[];
  busy: boolean;
  error: string;
  labels: { t: ReturnType<typeof useTranslations>; tp: ReturnType<typeof useTranslations> };
  onSubmit: (input: { title: string; body: string; draft: boolean }) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initialTitle.slice(0, PR_TEXT.title));
  const [body, setBody] = useState('');
  const [draft, setDraft] = useState(false);
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || !title.trim()) return;
    onSubmit({ title: title.trim(), body, draft });
  };
  const partList = (items: TaskDto[]) => (
    <ul className="cw-group-join-list">
      {items.map((p) => (
        <li key={p.id}>
          {t('part', { n: p.group?.part ?? 0, total: p.group?.parts ?? 0 })}
          <span aria-hidden="true"> · </span>
          {p.title}
        </li>
      ))}
    </ul>
  );
  return (
    <CrewDialog open title={t('joinTitle')} onClose={onClose} testId="crew-group-join-dialog">
      <form onSubmit={submit}>
        <div className="ui-modal-body ui-fields">
          <div data-testid="crew-group-join-parts" data-count={ready.length}>
            <p className="label">{t('joinParts')}</p>
            {partList(ready)}
          </div>
          {left.length > 0 && (
            <div data-testid="crew-group-join-left" data-count={left.length}>
              <p className="label">{t('joinLeft')}</p>
              {partList(left)}
            </div>
          )}
          <label className="ui-field">
            <span className="label">{tp('title')}</span>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={PR_TEXT.title}
              required
              autoFocus
              disabled={busy}
              name="title"
              data-testid="crew-group-join-title"
            />
          </label>
          <label className="ui-field">
            <span className="label">{tp('body')}</span>
            <textarea
              className="input cw-prompt cw-pr-body"
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submit();
                }
              }}
              maxLength={PR_TEXT.body}
              disabled={busy}
              name="body"
              data-testid="crew-group-join-body"
            />
            <span className="ui-help">{t('joinBodyHint')}</span>
          </label>
          <label className="ui-check">
            <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} disabled={busy} data-testid="crew-group-join-draft" />
            <span>{tp('draft')}</span>
          </label>
          {error && (
            <p className="ui-error" role="alert" data-testid="crew-group-join-error">
              {error}
            </p>
          )}
        </div>
        <div className="ui-modal-foot cw-dialog-foot">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {tp('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !title.trim()} data-testid="crew-group-join-submit">
            {busy ? t('joinOpening') : t('joinOpen')}
          </button>
        </div>
      </form>
    </CrewDialog>
  );
}
