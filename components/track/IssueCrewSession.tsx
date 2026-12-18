'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { api, useErrorText } from '@/components/crew/ui';
import { canFollowUp, canPushPr, isActive, LIMITS, type CrewStatus, type TaskCost, type TaskDto, type TurnDto } from '@/lib/crew/types';
import { useUsd } from '@/components/crew/SpendLimit';
import { reloadIssueCrew } from './IssueCrew';

type FullTask = TaskDto & { log: string; turns: TurnDto[]; cost?: TaskCost };

function Mark({ status }: { status: CrewStatus }) {
  const t = useTranslations('track.crew');
  return (
    <span className="track-crew-status" data-status={status} data-testid="track-crew-session-status">
      <i aria-hidden="true" />
      {t(`status.${status}`)}
    </span>
  );
}

/**
 * La sesión del agente de Crew dentro del issue, como una sesión de agente en un issue de Linear: cada ronda con su
 * pedido, su estado y su salida (la actual en vivo mientras corre), y quien creó la tarea le escribe desde acá un
 * seguimiento (sigue en la misma rama con los cambios que ya hizo), la cancela o abre y actualiza el PR. Quien la ve
 * compartida la lee, nada más. El diff y el resto de las acciones quedan en la tarea de Crew ("Abrir en Crew").
 */
export default function IssueCrewSession({ issueId, task: summary, onClose }: { issueId: string; task: TaskDto; onClose: () => void }) {
  const t = useTranslations('track.crew.session');
  const usd = useUsd();
  const errorText = useErrorText();
  const [task, setTask] = useState<FullTask | null>(null);
  const [loadError, setLoadError] = useState('');
  const [log, setLog] = useState('');
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const termRef = useRef<HTMLPreElement>(null);
  const stick = useRef(true);
  const id = summary.id;

  const load = useCallback(async () => {
    const r = await api<{ task: FullTask }>(`/api/crew/tasks/${id}`);
    if (!r.ok) {
      setLoadError(errorText(r.data.error));
      return null;
    }
    setLoadError('');
    setTask(r.data.task);
    if (!isActive(r.data.task.status)) setLog(r.data.task.log);
    return r.data.task;
  }, [id, errorText]);

  // Se vuelve a leer cuando el panel nota otro estado o ronda (el sondeo del issue, otra pestaña).
  useEffect(() => {
    void load();
  }, [load, summary.status, summary.round]);

  const active = task ? isActive(task.status) : isActive(summary.status);
  useEffect(() => {
    if (!active) return;
    const es = new EventSource(`/api/crew/stream?id=${encodeURIComponent(id)}`);
    es.addEventListener('reset', () => {
      setLog('');
      setLive(true);
    });
    es.addEventListener('out', (e) => {
      const { text } = JSON.parse((e as MessageEvent).data) as { text: string };
      setLog((cur) => (cur + text).slice(-LIMITS.logTail));
    });
    es.addEventListener('task', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { status?: CrewStatus; done?: boolean };
      if (data.status) setTask((cur) => (cur && cur.status !== data.status ? { ...cur, status: data.status! } : cur));
      if (data.done) {
        es.close();
        setLive(false);
        void load();
        void reloadIssueCrew(issueId);
      }
    });
    es.onerror = () => setLive(false);
    return () => es.close();
  }, [active, id, issueId, load]);

  useEffect(() => {
    const el = termRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [log]);

  const act = async (key: string, url: string, json?: unknown) => {
    setBusy(key);
    setError('');
    const r = await api<{ task?: FullTask | TaskDto }>(url, { method: 'POST', json: json ?? {} });
    setBusy(null);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return null;
    }
    if (r.data.task) setTask((cur) => (cur ? { ...cur, ...r.data.task } : cur));
    void reloadIssueCrew(issueId);
    return r.data.task ?? null;
  };

  const send = async () => {
    const prompt = draft.trim();
    if (!prompt || busy !== null || !task) return;
    const next = (await act('followUp', `/api/crew/tasks/${id}/follow-up`, { prompt })) as FullTask | null;
    if (!next) return;
    setTask(next);
    setLog('');
    setDraft('');
    stick.current = true;
  };

  if (!task) {
    return (
      <div className="track-crew-session" data-testid="track-crew-session" data-state={loadError ? 'error' : 'loading'}>
        {loadError ? (
          <p className="ui-error" role="alert">
            {loadError}
          </p>
        ) : (
          <p className="ui-help" role="status">
            {t('loading')}
          </p>
        )}
      </div>
    );
  }

  const rounds: Array<{ prompt: string; status: CrewStatus; error: string; log: string; current: boolean; costUsd?: number }> = [
    ...task.turns.map((x) => ({ ...x, current: false })),
    { prompt: task.currentPrompt, status: task.status, error: task.error, log, current: true, costUsd: task.cost?.currentUsd },
  ];
  const canPr = task.mine && task.status === 'done' && task.filesChanged > 0 && !task.prUrl;
  const canPush = canPushPr(task);

  return (
    <div
      className="track-crew-session"
      data-testid="track-crew-session"
      data-state="ready"
      onKeyDown={(e) => {
        // Esc cierra la sesión y deja el foco en su botón (sin cerrar el issue).
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <ol className="track-crew-turns">
        {rounds.map((r, i) => (
          <li key={i} className="track-crew-turn" data-testid="track-crew-turn" data-status={r.status} data-current={r.current ? 'true' : undefined}>
            <div className="track-crew-turn-head">
              <span className="track-crew-turn-name">{i === 0 ? t('request') : t('followUpN', { n: i })}</span>
              <Mark status={r.status} />
              {r.costUsd ? (
                <span className="ui-help num" data-testid="track-crew-turn-cost">
                  {usd(r.costUsd)}
                </span>
              ) : null}
            </div>
            <p className="track-crew-turn-prompt">{r.prompt}</p>
            {r.error && !(r.current && isActive(r.status)) ? <p className="track-crew-turn-error">{errorText(r.error)}</p> : null}
            {r.current ? (
              <div className="track-crew-term-wrap">
                {live && isActive(r.status) ? <span className="track-crew-live">{t('live')}</span> : null}
                <pre
                  ref={termRef}
                  className="track-crew-term"
                  tabIndex={0}
                  aria-label={t('output')}
                  data-testid="track-crew-session-log"
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
                  }}
                >
                  {log || (isActive(r.status) ? (r.status === 'running' ? t('noOutput') : t('waiting')) : t('noLog'))}
                </pre>
              </div>
            ) : (
              <details className="track-crew-turn-log">
                <summary>{t('output')}</summary>
                <pre className="track-crew-term" tabIndex={0} aria-label={t('output')}>
                  {r.log || t('noLog')}
                </pre>
              </details>
            )}
          </li>
        ))}
      </ol>
      {error ? (
        <p className="ui-error" role="alert" data-testid="track-crew-session-error">
          {error}
        </p>
      ) : null}
      <div className="track-crew-session-actions">
        {task.mine && active ? (
          <button type="button" className="btn btn-sm" disabled={busy !== null} onClick={() => void act('cancel', `/api/crew/tasks/${id}/cancel`)} data-testid="track-crew-session-cancel">
            {t('cancel')}
          </button>
        ) : null}
        {canPush ? (
          <button type="button" className="btn btn-sm" disabled={busy !== null} onClick={() => void act('pr', `/api/crew/tasks/${id}/pr`)} data-testid="track-crew-session-push">
            {busy === 'pr' ? t('pushing') : t('push')}
          </button>
        ) : canPr ? (
          <button type="button" className="btn btn-sm" disabled={busy !== null} onClick={() => void act('pr', `/api/crew/tasks/${id}/pr`)} data-testid="track-crew-session-open-pr">
            {busy === 'pr' ? t('openingPr') : t('openPr')}
          </button>
        ) : null}
        <Link href={`/app/crew/t/${id}`} className="btn btn-ghost btn-sm" data-testid="track-crew-session-open">
          {t('openInCrew')}
        </Link>
      </div>
      {!task.mine ? (
        <p className="ui-help" data-testid="track-crew-session-readonly">
          {t('readOnly', { name: task.ownerName || '?' })}
        </p>
      ) : active ? null : canFollowUp(task) ? (
        <form
          className="track-crew-reply"
          data-testid="track-crew-reply"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            className="input track-crew-reply-input"
            rows={2}
            maxLength={LIMITS.prompt}
            value={draft}
            aria-label={t('replyLabel')}
            placeholder={t('replyPlaceholder')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void send();
              }
            }}
            data-testid="track-crew-reply-input"
          />
          <div className="track-crew-reply-foot">
            <span className="ui-help">{t('replyHint', { branch: task.branch })}</span>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy !== null || !draft.trim()} data-testid="track-crew-reply-send">
              {busy === 'followUp' ? t('sending') : t('send')}
            </button>
          </div>
        </form>
      ) : (
        <p className="ui-help" data-testid="track-crew-reply-limit">
          {t('limit')}
        </p>
      )}
    </div>
  );
}
