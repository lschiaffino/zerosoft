'use client';

/**
 * Track › Ajustes › Integraciones › Microsoft Teams: canales que reciben los
 * avisos de un team (webhook entrante de Workflows) y la entrada desde Teams
 * (outgoing webhook: mencionar a Track en un canal crea el issue).
 * Lógica en lib/track-msteams.ts; API en /api/track/integrations/msteams.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import AdvancedSection from '@/components/ui/AdvancedSection';
import EmptyState from '@/components/ui/EmptyState';
import LocalText from '@/components/ui/LocalText';
import type { IntegrationEvent } from '@/lib/track-integrations';
import type { MsteamsChannel, MsteamsOutgoingView } from '@/lib/track-msteams';
import { CopyField } from './TrackSettingsClient';

const EVENTS = ['issue_created', 'status_changed', 'issue_done', 'comment_created'] as const;

interface MsteamsData {
  isAdmin: boolean;
  channels: MsteamsChannel[];
  outgoing: (MsteamsOutgoingView & { callbackUrl: string | null }) | null;
  log: IntegrationEvent[];
}

async function post(body: unknown): Promise<{ ok: boolean; data: (MsteamsData & { error?: string; test?: { ok: boolean; error?: string } }) | null }> {
  const res = await fetch('/api/track/integrations/msteams', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res) return { ok: false, data: null };
  return { ok: res.ok, data: await res.json().catch(() => null) };
}

function fmtDate(raw: string, locale: string): string {
  const d = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function MsteamsSection({ projects }: { projects: Array<{ id: string; name: string }> }) {
  const t = useTranslations('track');
  const locale = useLocale();
  const [data, setData] = useState<MsteamsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [project, setProject] = useState('');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<string[]>(['issue_created', 'status_changed']);
  const [token, setToken] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    const res = await fetch('/api/track/integrations/msteams').catch(() => null);
    if (!res?.ok) {
      setFailed(true);
      return;
    }
    setData((await res.json()) as MsteamsData);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!project && projects[0]) setProject(projects[0].id);
  }, [projects, project]);

  const errorText = (code: string | undefined) =>
    code === 'invalid_webhook' ? t('integrations.msteams.invalidWebhook') : code === 'invalid_token' ? t('integrations.msteams.invalidToken') : t('integrations.error');

  const act = async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await post(body);
    setBusy(false);
    if (res.data && 'channels' in res.data) setData(res.data);
    if (!res.ok) {
      setError(body.action === 'testChannel' ? t('integrations.msteams.testFailed', { error: res.data?.test?.error ?? '' }) : errorText(res.data?.error));
      return false;
    }
    return true;
  };

  const addChannel = async (e: FormEvent) => {
    e.preventDefault();
    if (!project || !name.trim() || !url.trim() || events.length === 0) return;
    if (await act({ action: 'addChannel', projectId: project, name: name.trim(), webhookUrl: url.trim(), events, locale })) {
      setName('');
      setUrl('');
      setNotice(t('integrations.msteams.added'));
    }
  };

  if (failed) {
    return (
      <FormSection title="Microsoft Teams">
        <EmptyState
          quiet
          title={t('integrations.loadError')}
          action={
            <button type="button" className="btn btn-primary" onClick={() => void load()}>
              {t('common.retry')}
            </button>
          }
        />
      </FormSection>
    );
  }
  if (!data) {
    return (
      <FormSection title="Microsoft Teams">
        <div className="ui-loading-stack" aria-busy="true">
          <span className="ui-skeleton ui-skeleton-title" />
          <span className="ui-skeleton ui-skeleton-row" />
        </div>
      </FormSection>
    );
  }

  const { isAdmin, channels, outgoing } = data;

  return (
    <FormSection
      title="Microsoft Teams"
      description={t('integrations.msteams.help')}
      footer={
        <span className="ui-section-note" role={error ? 'alert' : 'status'} data-testid="track-msteams-note">
          {error ?? notice ?? (isAdmin ? '' : t('integrations.adminOnly'))}
        </span>
      }
    >
      <div className="track-settings-block" data-testid="track-msteams-settings">
        <h3 className="track-int-subtitle">{t('integrations.msteams.channels')}</h3>
        {channels.length === 0 ? (
          <p className="ui-help" data-testid="track-msteams-empty">
            {t('integrations.msteams.noChannels')}
          </p>
        ) : (
          <ul className="track-status-list" data-testid="track-msteams-channels">
            {channels.map((c) => (
              <li key={c.id} className="track-status-item track-int-row" data-testid="track-msteams-channel">
                <span className="data track-msteams-name">{c.name}</span>
                <span>{c.projectName}</span>
                <span className="st-muted">{c.events.map((ev) => t(`integrations.slack.events.${ev}`)).join(', ')}</span>
                {c.host ? <span className="st-muted data track-msteams-host">{c.host}</span> : null}
                {isAdmin ? (
                  <span className="track-msteams-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => void act({ action: 'testChannel', id: c.id }).then((ok) => ok && setNotice(t('integrations.msteams.testSent', { channel: c.name })))}
                      data-testid="track-msteams-test"
                    >
                      {t('integrations.msteams.test')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => void act({ action: 'removeChannel', id: c.id })}
                      aria-label={t('integrations.slack.removeChannel', { channel: c.name })}
                      data-testid="track-msteams-remove"
                    >
                      {t('integrations.remove')}
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {isAdmin ? (
          <form className="track-int-form" onSubmit={(e) => void addChannel(e)} aria-label={t('integrations.msteams.addChannelForm')} data-testid="track-msteams-add-form">
            <p className="ui-help">{t('integrations.msteams.webhookHowTo')}</p>
            <div className="ui-fields-2">
              <div className="ui-field">
                <label className="label" htmlFor="msteams-project">
                  {t('integrations.project')}
                </label>
                <select id="msteams-project" className="select" value={project} onChange={(e) => setProject(e.target.value)}>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ui-field">
                <label className="label" htmlFor="msteams-name">
                  {t('integrations.msteams.channelName')}
                </label>
                <input
                  id="msteams-name"
                  className="input"
                  value={name}
                  maxLength={100}
                  placeholder={t('integrations.msteams.channelNamePlaceholder')}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>
            <div className="ui-field">
              <label className="label" htmlFor="msteams-url">
                {t('integrations.msteams.webhookUrl')}
              </label>
              <input
                id="msteams-url"
                className="input data"
                type="url"
                value={url}
                autoComplete="off"
                spellCheck={false}
                placeholder="https://…"
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
            <fieldset className="track-int-events">
              <legend className="label">{t('integrations.slack.eventsLabel')}</legend>
              {EVENTS.map((ev) => (
                <label key={ev} className="ui-check">
                  <input type="checkbox" checked={events.includes(ev)} onChange={() => setEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]))} />
                  <span>{t(`integrations.slack.events.${ev}`)}</span>
                </label>
              ))}
            </fieldset>
            <button type="submit" className="btn" disabled={busy || !project || !name.trim() || !url.trim() || events.length === 0} data-testid="track-msteams-add">
              {t('integrations.msteams.addChannel')}
            </button>
          </form>
        ) : null}

        <h3 className="track-int-subtitle">{t('integrations.msteams.createTitle')}</h3>
        <p className="ui-help">{t('integrations.msteams.createHelp')}</p>
        {!outgoing ? (
          isAdmin ? (
            <button type="button" className="btn" disabled={busy} onClick={() => void act({ action: 'outgoing', defaultProjectId: projects[0]?.id ?? null, locale })} data-testid="track-msteams-enable">
              {t('integrations.msteams.enable')}
            </button>
          ) : null
        ) : (
          <div className="track-int-form" data-testid="track-msteams-outgoing">
            <p className="ui-help" data-testid="track-msteams-outgoing-state">
              {outgoing.hasSecret ? t('integrations.msteams.ready') : t('integrations.msteams.pending')}
              {outgoing.lastEventAt ? (
                <>
                  {' '}
                  {t('integrations.msteams.lastMessage')} <LocalText>{fmtDate(outgoing.lastEventAt, locale)}</LocalText>
                </>
              ) : null}
            </p>
            {outgoing.callbackUrl ? <CopyField id="msteams-callback" label={t('integrations.msteams.callbackUrl')} value={outgoing.callbackUrl} testId="track-msteams-callback" /> : null}
            <div className="ui-fields-2">
              <div className="ui-field">
                <label className="label" htmlFor="msteams-default-project">
                  {t('integrations.msteams.defaultProject')}
                </label>
                <select
                  id="msteams-default-project"
                  className="select"
                  value={outgoing.defaultProjectId ?? ''}
                  disabled={!isAdmin || busy}
                  onChange={(e) => void act({ action: 'outgoing', defaultProjectId: e.target.value || null })}
                >
                  <option value="">{t('integrations.msteams.noDefault')}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              {isAdmin ? (
                <form
                  className="ui-field"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!token.trim()) return;
                    void act({ action: 'outgoing', token: token.trim() }).then((ok) => {
                      if (ok) {
                        setToken('');
                        setNotice(t('integrations.msteams.tokenSaved'));
                      }
                    });
                  }}
                >
                  <label className="label" htmlFor="msteams-token">
                    {t('integrations.msteams.token')}
                  </label>
                  <div className="track-int-row">
                    <input
                      id="msteams-token"
                      className="input data track-msteams-token"
                      type="password"
                      autoComplete="off"
                      value={token}
                      placeholder={outgoing.hasSecret ? '••••••••' : ''}
                      onChange={(e) => setToken(e.target.value)}
                    />
                    <button type="submit" className="btn" disabled={busy || !token.trim()} data-testid="track-msteams-save-token">
                      {t('integrations.msteams.saveToken')}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
            {isAdmin ? (
              <AdvancedSection storageKey="track.msteams.setup" label={t('integrations.msteams.setupTitle')} hint={t('integrations.msteams.setupHint')}>
                <ol className="track-msteams-steps">
                  <li>{t('integrations.msteams.step1')}</li>
                  <li>{t('integrations.msteams.step2')}</li>
                  <li>{t('integrations.msteams.step3')}</li>
                </ol>
              </AdvancedSection>
            ) : null}
            {isAdmin ? (
              <div>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(t('integrations.msteams.disconnectConfirm'))) void act({ action: 'disconnectOutgoing' });
                  }}
                  data-testid="track-msteams-disconnect"
                >
                  {t('integrations.disconnect')}
                </button>
              </div>
            ) : null}
          </div>
        )}

        {isAdmin ? (
          <>
            <h3 className="track-int-subtitle">{t('integrations.log')}</h3>
            {data.log.length === 0 ? (
              <p className="ui-help">{t('integrations.logEmpty')}</p>
            ) : (
              <ul className="track-int-log" aria-label={t('integrations.log')}>
                {data.log.map((e) => (
                  <li key={e.id} className={e.ok ? undefined : 'is-error'}>
                    <span className="data">{e.direction === 'in' ? '←' : '→'}</span>
                    <span className="track-int-log-text">{e.summary}</span>
                    <span className="st-muted">
                      <LocalText>{fmtDate(e.createdAt, locale)}</LocalText>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </div>
    </FormSection>
  );
}
