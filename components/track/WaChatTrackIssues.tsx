'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { fetchAllTrackTeams } from './fetchAllTeams';
import '@/styles/wa-track.css';

interface LinkedIssue {
  requestId: string;
  issueId: string;
  identifier: string;
  title: string;
  statusName: string | null;
  statusCategory: string | null;
}

/**
 * Issues de Track de un chat de WhatsApp, en el panel del chat de Lines y de Inbox (como Chat en
 * components/chat/TrackLink.tsx): los vinculados con su estado, crear uno con los últimos mensajes como contexto o
 * vincular uno existente por su ID. `endpoint`: /api/groups/chats/<id>/track o /api/inbox/threads/<id>/track
 * (lib/wa-track-http.ts). Sin la app Track (403) no se muestra nada.
 */
export default function WaChatTrackIssues({
  endpoint,
  defaultTitle = '',
  sectionClass,
  titleClass,
}: {
  endpoint: string;
  defaultTitle?: string;
  sectionClass: string;
  titleClass: string;
}) {
  const t = useTranslations('waCommon.trackIssues');
  const uid = useId();
  const [issues, setIssues] = useState<LinkedIssue[] | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'hidden'>('loading');
  const [retry, setRetry] = useState(0);
  const [mode, setMode] = useState<'idle' | 'create' | 'link'>('idle');
  const [teams, setTeams] = useState<Array<{ id: string; name: string }> | null>(null);
  const [teamId, setTeamId] = useState('');
  const [title, setTitle] = useState(defaultTitle);
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Con un error el foco vuelve al campo: el botón de enviar se deshabilitó mientras esperaba y el foco quedó en el
  // body, donde el Esc es de la app (cierra el panel del chat) y no del formulario.
  useEffect(() => {
    if (error && mode !== 'idle') formRef.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, [error, mode]);

  useEffect(() => {
    let live = true;
    setState('loading');
    fetch(endpoint)
      .then(async (r) => {
        if (!live) return;
        if (r.status === 403 || r.status === 423) return setState('hidden');
        if (!r.ok) return setState('failed');
        setIssues(((await r.json()) as { issues: LinkedIssue[] }).issues);
        setState('ready');
      })
      .catch(() => live && setState('failed'));
    return () => {
      live = false;
    };
  }, [endpoint, retry]);

  useEffect(() => {
    if (mode !== 'create' || teams) return;
    fetchAllTrackTeams<{ id: string; name: string }>()
      .then((rows) => {
        const list = (rows ?? []).map((p) => ({ id: p.id, name: p.name }));
        setTeams(list);
        setTeamId((cur) => cur || list[0]?.id || '');
      })
      .catch(() => setTeams([]));
  }, [mode, teams]);

  if (state === 'hidden') return null;

  const errorText = (code?: string) =>
    code === 'already_linked'
      ? t('alreadyLinked')
      : code === 'issue_not_found'
        ? t('notFound')
        : code === 'invalid_identifier'
          ? t('invalidId')
          : code === 'project_not_found'
            ? t('noTeam')
            : t('error');

  function close() {
    setMode('idle');
    setError(null);
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'link' ? { identifier } : { projectId: teamId, title }),
      });
      const data = (await res.json().catch(() => ({}))) as { issues?: LinkedIssue[]; error?: string };
      if (!res.ok || !data.issues) return setError(errorText(data.error));
      setIssues(data.issues);
      setMode('idle');
      setIdentifier('');
    } catch {
      setError(t('error'));
    } finally {
      setBusy(false);
    }
  }

  async function unlink(requestId: string) {
    const res = await fetch(`${endpoint}?requestId=${encodeURIComponent(requestId)}`, { method: 'DELETE' }).catch(() => null);
    if (res?.ok) setIssues(((await res.json()) as { issues: LinkedIssue[] }).issues);
    else setError(t('error'));
  }

  const headingId = `${uid}-title`;
  return (
    <section className={`${sectionClass} wa-track`} aria-labelledby={headingId} data-testid="wa-track-issues">
      <h3 id={headingId} className={titleClass}>
        {t('title')}
      </h3>
      {state === 'failed' ? (
        <p className="ui-help" role="alert">
          {t('loadError')}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRetry((n) => n + 1)}>
            {t('retry')}
          </button>
        </p>
      ) : state === 'loading' || !issues ? (
        <span className="ui-skeleton ui-skeleton-row" aria-busy="true" />
      ) : issues.length === 0 ? (
        <p className="ui-help" data-testid="wa-track-none">
          {t('none')}
        </p>
      ) : (
        <ul className="wa-track-list" data-testid="wa-track-list">
          {issues.map((i) => (
            <li key={i.requestId} data-testid="wa-track-issue" data-issue-id={i.issueId}>
              <Link href={`/app/track/issues/${i.issueId}`} className="wa-track-issue" title={`${i.identifier} ${i.title}`}>
                <span className="data">{i.identifier}</span> {i.title}
              </Link>
              {i.statusName && (
                <span className="wa-track-status" data-category={i.statusCategory ?? undefined}>
                  {i.statusName}
                </span>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="wa-track-unlink"
                onClick={() => void unlink(i.requestId)}
                aria-label={t('unlink', { id: i.identifier })}
                title={t('unlink', { id: i.identifier })}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {mode === 'idle' ? (
        state === 'ready' && (
          <div className="wa-track-actions">
            <button type="button" className="btn btn-secondary btn-sm" data-testid="wa-track-create" onClick={() => setMode('create')}>
              {t('create')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" data-testid="wa-track-link" onClick={() => setMode('link')}>
              {t('link')}
            </button>
          </div>
        )
      ) : (
        <form
          ref={formRef}
          className="wa-track-form"
          data-testid="wa-track-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              // El Esc cierra el formulario, no el panel del chat.
              e.stopPropagation();
              close();
            }
          }}
        >
          {mode === 'create' ? (
            <>
              <label className="label" htmlFor={`${uid}-team`}>
                {t('team')}
              </label>
              {teams && teams.length === 0 ? (
                <p className="ui-help">{t('noTeams')}</p>
              ) : (
                <select id={`${uid}-team`} className="select" data-testid="wa-track-team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  {(teams ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <label className="label" htmlFor={`${uid}-title-input`}>
                {t('issueTitle')}
              </label>
              <input
                id={`${uid}-title-input`}
                className="input"
                data-testid="wa-track-title"
                autoFocus
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <p className="ui-help">{t('help')}</p>
            </>
          ) : (
            <>
              <label className="label" htmlFor={`${uid}-id`}>
                {t('identifier')}
              </label>
              <input
                id={`${uid}-id`}
                className="input data"
                data-testid="wa-track-identifier"
                autoFocus
                placeholder="WEB-12"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
            </>
          )}
          {error && (
            <p className="ui-error" role="alert" data-testid="wa-track-error">
              {error}
            </p>
          )}
          <div className="wa-track-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={close}>
              {t('cancel')}
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              data-testid="wa-track-submit"
              disabled={busy || (mode === 'create' ? !teamId || !title.trim() : !identifier.trim())}
              aria-busy={busy || undefined}
            >
              {mode === 'create' ? t('createSubmit') : t('linkSubmit')}
            </button>
          </div>
        </form>
      )}
      {mode === 'idle' && error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
