'use client';

/**
 * Track › Ajustes: Integraciones (Linear, Slack, Sentry, Zendesk, Intercom, Figma,
 * Zapier), API y MCP, Acceso (proyectos privados e invitados) y Audit log.
 */
import LocalText from '@/components/ui/LocalText';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import FormSection from '@/components/ui/FormSection';
import AdvancedSection from '@/components/ui/AdvancedSection';
import EmptyState from '@/components/ui/EmptyState';
import type { IntegrationEvent, IntegrationView } from '@/lib/track-integrations';
import type { SlackChannelSub, SlackConnection } from '@/lib/track-slack';
import type { AuditEntry } from '@/lib/track-audit';
import { AUDIT_FILTER_ACTIONS, describeAuditData } from '@/lib/track-audit-describe';
import type { TrackGuest, ProjectAccessMember } from '@/lib/track-access';
import { CopyField } from './TrackSettingsClient';
import WorkspaceInviteForm from './WorkspaceInviteForm';
import LinearSyncSettings from './LinearSyncSettings';
import MsteamsSection from './TrackMsteamsSettings';
import { useRefetchOnReturn } from '@/lib/use-refetch-on-return';

async function send<T>(url: string, method: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}

function Skeleton() {
  return (
    <div className="ui-loading-stack" aria-busy="true">
      <span className="ui-skeleton ui-skeleton-title" />
      <span className="ui-skeleton ui-skeleton-row" />
      <span className="ui-skeleton ui-skeleton-row" />
    </div>
  );
}

function fmtDate(raw: string, locale: string): string {
  const d = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

interface ProjectOpt {
  id: string;
  name: string;
}

function useProjects(): ProjectOpt[] {
  const [rows, setRows] = useState<ProjectOpt[]>([]);
  useEffect(() => {
    void send<{ rows: ProjectOpt[] }>('/api/track/projects?meta=1', 'GET')
      .then((r) => r.ok && setRows(r.data.rows.map((p) => ({ id: p.id, name: p.name }))))
      .catch(() => undefined);
  }, []);
  return rows;
}

function EventLog({ rows, locale }: { rows: IntegrationEvent[]; locale: string }) {
  const t = useTranslations('track');
  if (rows.length === 0) return <p className="ui-help">{t('integrations.logEmpty')}</p>;
  return (
    <ul className="track-int-log" aria-label={t('integrations.log')}>
      {rows.map((e) => (
        <li key={e.id} className={e.ok ? undefined : 'is-error'}>
          <span className="data">{e.direction === 'in' ? '←' : '→'}</span>
          <span className="track-int-log-text">{e.summary}</span>
          <span className="st-muted"><LocalText>{fmtDate(e.createdAt, locale)}</LocalText></span>
        </li>
      ))}
    </ul>
  );
}

// ---------- Integraciones ----------

interface IntegrationsData {
  isAdmin: boolean;
  slack: {
    configured: boolean;
    connection: SlackConnection | null;
    subs: SlackChannelSub[];
    log: IntegrationEvent[];
    urls: { commands: string; interactions: string; events: string };
  };
  sentry: (IntegrationView & { webhookUrl: string; log: IntegrationEvent[] }) | null;
  zendesk: (IntegrationView & { log: IntegrationEvent[] }) | null;
  intercom: (IntegrationView & { log: IntegrationEvent[]; canvasUrl: string | null; hasSecret: boolean }) | null;
}

const SLACK_EVENTS = ['issue_created', 'status_changed', 'issue_done', 'comment_created'] as const;

export function IntegrationsSettings({ locale }: { locale: string }) {
  const t = useTranslations('track');
  const [data, setData] = useState<IntegrationsData | null>(null);
  const [failed, setFailed] = useState(false);
  const projects = useProjects();

  const load = useCallback(async () => {
    setFailed(false);
    const res = await send<IntegrationsData>('/api/track/integrations', 'GET').catch(() => null);
    if (!res?.ok) {
      setFailed(true);
      return;
    }
    setData(res.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  // Conectar pasa en otra pestaña o en el navegador del sistema (app de escritorio): al volver se actualiza.
  useRefetchOnReturn(load, !!data && !data.slack.connection);

  if (failed) {
    return (
      <FormSection title={t('integrations.title')}>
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
      <FormSection title={t('integrations.title')}>
        <Skeleton />
      </FormSection>
    );
  }
  return (
    <div className="ui-page" data-testid="track-integrations-settings">
      <LinearSyncSettings locale={locale} />
      <SlackSection data={data} projects={projects} reload={load} locale={locale} />
      <MsteamsSection projects={projects} />
      <SentrySection data={data} projects={projects} reload={load} locale={locale} />
      <SupportSection provider="zendesk" data={data} reload={load} locale={locale} />
      <SupportSection provider="intercom" data={data} reload={load} locale={locale} />
      <FormSection title="Figma" description={t('integrations.figma.help')}>
        {null}
      </FormSection>
      <FormSection title={t('integrations.zapier.title')} description={t('integrations.zapier.help')}>
        <p className="ui-help">
          <Link href="/app/settings/workspace#webhooks">{t('integrations.zapier.webhooks')}</Link> ·{' '}
          <Link href="/docs#track">{t('integrations.zapier.docs')}</Link>
        </p>
      </FormSection>
    </div>
  );
}

function SlackSection({ data, projects, reload, locale }: { data: IntegrationsData; projects: ProjectOpt[]; reload: () => Promise<void>; locale: string }) {
  const t = useTranslations('track');
  const { slack, isAdmin } = data;
  const conn = slack.connection;
  const [error, setError] = useState<string | null>(null);
  const [channels, setChannels] = useState<Array<{ id: string; name: string }> | null>(null);
  const [subProject, setSubProject] = useState('');
  const [subChannel, setSubChannel] = useState('');
  const [subEvents, setSubEvents] = useState<string[]>(['issue_created', 'status_changed']);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!conn || !isAdmin) return;
    void send<{ channels: Array<{ id: string; name: string }> }>('/api/track/integrations/slack/channels', 'GET')
      .then((r) => setChannels(r.ok ? r.data.channels : []))
      .catch(() => setChannels([]));
  }, [conn, isAdmin]);

  useEffect(() => {
    if (!subProject && projects[0]) setSubProject(projects[0].id);
  }, [projects, subProject]);
  useEffect(() => {
    if (!subChannel && channels?.[0]) setSubChannel(channels[0].id);
  }, [channels, subChannel]);

  if (!slack.configured) {
    return (
      <FormSection title="Slack" description={t('integrations.slack.help')}>
        <p className="ui-help" data-testid="track-slack-unavailable">
          {t('integrations.slack.notConfigured')}
        </p>
      </FormSection>
    );
  }
  if (!conn) {
    return (
      <FormSection
        title="Slack"
        description={t('integrations.slack.help')}
        footer={
          <>
            <span className="ui-section-note">{isAdmin ? t('integrations.notConnected') : t('integrations.adminOnly')}</span>
            {isAdmin ? (
              // eslint-disable-next-line @next/next/no-html-link-for-pages
              <a className="btn btn-primary" href="/api/track/slack/install" data-testid="track-slack-connect">
                {t('integrations.slack.connect')}
              </a>
            ) : null}
          </>
        }
      >
        {null}
      </FormSection>
    );
  }

  const saveSettings = async (body: { defaultProjectId?: string | null; unfurl?: boolean }) => {
    setError(null);
    const res = await send('/api/track/integrations/slack', 'PUT', body).catch(() => null);
    if (!res?.ok) setError(t('integrations.error'));
    await reload();
  };

  const addSub = async (e: FormEvent) => {
    e.preventDefault();
    if (!subProject || !subChannel || subEvents.length === 0) return;
    setBusy(true);
    setError(null);
    const channelName = channels?.find((c) => c.id === subChannel)?.name ?? '';
    const res = await send('/api/track/integrations/slack/channels', 'POST', {
      projectId: subProject,
      channelId: subChannel,
      channelName,
      events: subEvents,
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) setError(t('integrations.error'));
    await reload();
  };

  const removeSub = async (id: string) => {
    const res = await send(`/api/track/integrations/slack/channels?id=${encodeURIComponent(id)}`, 'DELETE').catch(() => null);
    if (!res?.ok) setError(t('integrations.error'));
    await reload();
  };

  const disconnect = async () => {
    if (!window.confirm(t('integrations.slack.disconnectConfirm'))) return;
    const res = await send('/api/track/integrations/slack', 'DELETE').catch(() => null);
    if (!res?.ok) setError(t('integrations.error'));
    await reload();
  };

  return (
    <FormSection
      title="Slack"
      description={t('integrations.slack.connectedTo', { team: conn.teamName || conn.teamId })}
      footer={
        <>
          <span className="ui-section-note" role={error ? 'alert' : undefined}>
            {error ?? (isAdmin ? '' : t('integrations.adminOnly'))}
          </span>
          {isAdmin ? (
            <button type="button" className="btn btn-danger" onClick={() => void disconnect()}>
              {t('integrations.disconnect')}
            </button>
          ) : null}
        </>
      }
    >
      <div className="track-settings-block" data-testid="track-slack-settings">
        <p className="ui-help">{t('integrations.slack.howTo')}</p>
        <div className="ui-fields-2">
          <div className="ui-field">
            <label className="label" htmlFor="slack-default-project">
              {t('integrations.slack.defaultProject')}
            </label>
            <select
              id="slack-default-project"
              className="select"
              value={conn.defaultProjectId ?? ''}
              disabled={!isAdmin}
              onChange={(e) => void saveSettings({ defaultProjectId: e.target.value || null })}
            >
              <option value="">{t('integrations.slack.firstProject')}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <label className="ui-check track-int-check">
            <input type="checkbox" checked={conn.unfurl} disabled={!isAdmin} onChange={(e) => void saveSettings({ unfurl: e.target.checked })} />
            <span>{t('integrations.slack.unfurl')}</span>
          </label>
        </div>

        <h3 className="track-int-subtitle">{t('integrations.slack.channels')}</h3>
        {slack.subs.length === 0 ? (
          <p className="ui-help">{t('integrations.slack.noChannels')}</p>
        ) : (
          <ul className="track-status-list" data-testid="track-slack-subs">
            {slack.subs.map((s) => (
              <li key={s.id} className="track-status-item track-int-row">
                <span className="data">#{s.channelName || s.channelId}</span>
                <span>{s.projectName}</span>
                <span className="st-muted">{s.events.map((ev) => t(`integrations.slack.events.${ev}`)).join(', ')}</span>
                {isAdmin ? (
                  <button type="button" className="btn btn-sm" onClick={() => void removeSub(s.id)} aria-label={t('integrations.slack.removeChannel', { channel: s.channelName })}>
                    {t('integrations.remove')}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {isAdmin ? (
          <form className="track-int-form" onSubmit={(e) => void addSub(e)} aria-label={t('integrations.slack.addChannel')} data-testid="track-slack-add-form">
            <div className="ui-fields-2">
              <div className="ui-field">
                <label className="label" htmlFor="slack-sub-project">
                  {t('integrations.project')}
                </label>
                <select id="slack-sub-project" className="select" value={subProject} onChange={(e) => setSubProject(e.target.value)}>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ui-field">
                <label className="label" htmlFor="slack-sub-channel">
                  {t('integrations.slack.channel')}
                </label>
                <select id="slack-sub-channel" className="select" value={subChannel} onChange={(e) => setSubChannel(e.target.value)} disabled={!channels?.length}>
                  {(channels ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <fieldset className="track-int-events">
              <legend className="label">{t('integrations.slack.eventsLabel')}</legend>
              {SLACK_EVENTS.map((ev) => (
                <label key={ev} className="ui-check">
                  <input
                    type="checkbox"
                    checked={subEvents.includes(ev)}
                    onChange={() => setSubEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]))}
                  />
                  <span>{t(`integrations.slack.events.${ev}`)}</span>
                </label>
              ))}
            </fieldset>
            <button type="submit" className="btn" disabled={busy || !subProject || !subChannel || subEvents.length === 0} data-testid="track-slack-add-channel">
              {t('integrations.slack.addChannel')}
            </button>
          </form>
        ) : null}

        {isAdmin ? (
          <AdvancedSection storageKey="track.slack.setup" label={t('integrations.slack.setupTitle')} hint={t('integrations.slack.setupHint')}>
            <CopyField id="slack-commands" label={t('integrations.slack.commandsUrl')} value={slack.urls.commands} />
            <CopyField id="slack-interactions" label={t('integrations.slack.interactionsUrl')} value={slack.urls.interactions} />
            <CopyField id="slack-events" label={t('integrations.slack.eventsUrl')} value={slack.urls.events} />
            <p className="ui-help">{t('integrations.slack.asksSetup')}</p>
          </AdvancedSection>
        ) : null}

        {isAdmin ? (
          <>
            <h3 className="track-int-subtitle">{t('integrations.log')}</h3>
            <EventLog rows={slack.log} locale={locale} />
          </>
        ) : null}
      </div>
    </FormSection>
  );
}

function SentrySection({ data, projects, reload, locale }: { data: IntegrationsData; projects: ProjectOpt[]; reload: () => Promise<void>; locale: string }) {
  const t = useTranslations('track');
  const s = data.sentry;
  const cfg = (s?.config ?? {}) as { projectId?: string; orgSlug?: string; baseUrl?: string; autoResolve?: boolean };
  const [open, setOpen] = useState(false);

  const save = async (form: FormData): Promise<string | void> => {
    const body = {
      projectId: String(form.get('projectId') ?? ''),
      orgSlug: String(form.get('orgSlug') ?? '').trim(),
      baseUrl: String(form.get('baseUrl') ?? '').trim(),
      autoResolve: form.get('autoResolve') === 'on',
      secret: String(form.get('secret') ?? '').trim() || undefined,
      token: String(form.get('token') ?? '').trim() || undefined,
    };
    const res = await send<{ error?: string }>('/api/track/integrations/sentry', 'PUT', body).catch(() => null);
    if (!res?.ok) return res?.data.error === 'missing_secret' ? t('integrations.sentry.missingSecret') : t('integrations.error');
    await reload();
  };
  const disconnect = async () => {
    if (!window.confirm(t('integrations.disconnectConfirm', { name: 'Sentry' }))) return;
    await send('/api/track/integrations/sentry', 'DELETE').catch(() => null);
    await reload();
  };

  if (!s && !open) {
    return (
      <FormSection
        title="Sentry"
        description={t('integrations.sentry.help')}
        footer={
          <>
            <span className="ui-section-note">{data.isAdmin ? t('integrations.notConnected') : t('integrations.adminOnly')}</span>
            {data.isAdmin ? (
              <button type="button" className="btn btn-primary" onClick={() => setOpen(true)} data-testid="track-sentry-start">
                {t('integrations.connect')}
              </button>
            ) : null}
          </>
        }
      >
        {null}
      </FormSection>
    );
  }
  return (
    <>
      <FormSection
        title="Sentry"
        description={t('integrations.sentry.help')}
        onSubmit={save}
        submitLabel={s ? t('integrations.save') : t('integrations.connect')}
        disabled={!data.isAdmin}
      >
        <div className="track-settings-block" data-testid="track-sentry-form">
          <div className="ui-fields-2">
            <div className="ui-field">
              <label className="label" htmlFor="sentry-project">
                {t('integrations.sentry.project')}
              </label>
              <select id="sentry-project" name="projectId" className="select" defaultValue={cfg.projectId ?? projects[0]?.id ?? ''} key={projects.length}>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-field">
              <label className="label" htmlFor="sentry-org">
                {t('integrations.sentry.org')}
              </label>
              <input id="sentry-org" name="orgSlug" className="input data" defaultValue={cfg.orgSlug ?? ''} placeholder="acme" required />
            </div>
          </div>
          <div className="ui-fields-2">
            <div className="ui-field">
              <label className="label" htmlFor="sentry-secret">
                {t('integrations.sentry.secret')}
              </label>
              <input id="sentry-secret" name="secret" type="password" className="input data" autoComplete="off" placeholder={s ? t('integrations.keepSecret') : ''} />
            </div>
            <div className="ui-field">
              <label className="label" htmlFor="sentry-token">
                {t('integrations.sentry.token')}
              </label>
              <input id="sentry-token" name="token" type="password" className="input data" autoComplete="off" placeholder={s?.hasToken ? t('integrations.keepSecret') : ''} />
            </div>
          </div>
          <label className="ui-check">
            <input type="checkbox" name="autoResolve" defaultChecked={cfg.autoResolve !== false} />
            <span>{t('integrations.sentry.autoResolve')}</span>
          </label>
          <AdvancedSection storageKey="track.sentry.base" label={t('integrations.sentry.selfHosted')}>
            <div className="ui-field">
              <label className="label" htmlFor="sentry-base">
                {t('integrations.sentry.baseUrl')}
              </label>
              <input id="sentry-base" name="baseUrl" className="input data" defaultValue={cfg.baseUrl ?? ''} placeholder="https://sentry.io" />
            </div>
          </AdvancedSection>
          <p className="ui-help">{t('integrations.sentry.steps')}</p>
        </div>
      </FormSection>
      {s ? (
        <FormSection
          title={t('integrations.sentry.webhookTitle')}
          footer={
            data.isAdmin ? (
              <>
                <span className="ui-section-note" />
                <button type="button" className="btn btn-danger" onClick={() => void disconnect()}>
                  {t('integrations.disconnect')}
                </button>
              </>
            ) : undefined
          }
        >
          <div className="track-settings-block">
            <CopyField id="sentry-url" label={t('integrations.sentry.webhookUrl')} value={s.webhookUrl} testId="track-sentry-url" />
            <h3 className="track-int-subtitle">{t('integrations.log')}</h3>
            <EventLog rows={s.log} locale={locale} />
          </div>
        </FormSection>
      ) : null}
    </>
  );
}

function SupportSection({ provider, data, reload, locale }: { provider: 'zendesk' | 'intercom'; data: IntegrationsData; reload: () => Promise<void>; locale: string }) {
  const t = useTranslations('track');
  const row = data[provider];
  const cfg = (row?.config ?? {}) as { subdomain?: string; email?: string; adminId?: string };
  const [open, setOpen] = useState(false);
  const name = provider === 'zendesk' ? 'Zendesk' : 'Intercom';

  const save = async (form: FormData): Promise<string | void> => {
    const token = String(form.get('token') ?? '').trim() || undefined;
    const body =
      provider === 'zendesk'
        ? { subdomain: String(form.get('subdomain') ?? '').trim(), email: String(form.get('email') ?? '').trim(), token }
        : { adminId: String(form.get('adminId') ?? '').trim(), token, secret: String(form.get('secret') ?? '').trim() || undefined };
    const res = await send<{ error?: string }>(`/api/track/integrations/${provider}`, 'PUT', body).catch(() => null);
    if (!res?.ok) return res?.data.error === 'missing_token' ? t('integrations.missingToken') : t('integrations.error');
    await reload();
  };
  const disconnect = async () => {
    if (!window.confirm(t('integrations.disconnectConfirm', { name }))) return;
    await send(`/api/track/integrations/${provider}`, 'DELETE').catch(() => null);
    await reload();
  };

  if (!row && !open) {
    return (
      <FormSection
        title={name}
        description={t(`integrations.${provider}.help`)}
        footer={
          <>
            <span className="ui-section-note">{data.isAdmin ? t('integrations.notConnected') : t('integrations.adminOnly')}</span>
            {data.isAdmin ? (
              <button type="button" className="btn btn-primary" onClick={() => setOpen(true)} data-testid={`track-${provider}-start`}>
                {t('integrations.connect')}
              </button>
            ) : null}
          </>
        }
      >
        {null}
      </FormSection>
    );
  }
  return (
    <FormSection
      title={name}
      description={t(`integrations.${provider}.help`)}
      onSubmit={save}
      submitLabel={row ? t('integrations.save') : t('integrations.connect')}
      disabled={!data.isAdmin}
      footer={undefined}
    >
      <div className="track-settings-block" data-testid={`track-${provider}-form`}>
        {provider === 'zendesk' ? (
          <div className="ui-fields-2">
            <div className="ui-field">
              <label className="label" htmlFor="zd-sub">
                {t('integrations.zendesk.subdomain')}
              </label>
              <input id="zd-sub" name="subdomain" className="input data" defaultValue={cfg.subdomain ?? ''} placeholder="acme" required />
            </div>
            <div className="ui-field">
              <label className="label" htmlFor="zd-email">
                {t('integrations.zendesk.email')}
              </label>
              <input id="zd-email" name="email" type="email" className="input" defaultValue={cfg.email ?? ''} required />
            </div>
          </div>
        ) : (
          <div className="ui-field">
            <label className="label" htmlFor="ic-admin">
              {t('integrations.intercom.adminId')}
            </label>
            <input id="ic-admin" name="adminId" className="input data" defaultValue={cfg.adminId ?? ''} inputMode="numeric" required />
          </div>
        )}
        <div className="ui-field">
          <label className="label" htmlFor={`${provider}-token`}>
            {t('integrations.apiToken')}
          </label>
          <input id={`${provider}-token`} name="token" type="password" className="input data" autoComplete="off" placeholder={row?.hasToken ? t('integrations.keepSecret') : ''} />
        </div>
        {provider === 'intercom' ? (
          <div className="ui-field">
            <label className="label" htmlFor="intercom-secret">
              {t('integrations.intercom.secret')}
            </label>
            <input
              id="intercom-secret"
              name="secret"
              type="password"
              className="input data"
              autoComplete="off"
              placeholder={data.intercom?.hasSecret ? t('integrations.keepSecret') : ''}
            />
          </div>
        ) : null}
        <p className="ui-help">{t(`integrations.${provider}.steps`)}</p>
        {row && data.isAdmin ? (provider === 'zendesk' ? <ZendeskAppBlock /> : <IntercomAppBlock data={data} />) : null}
        {row ? (
          <>
            <h3 className="track-int-subtitle">{t('integrations.log')}</h3>
            <EventLog rows={row.log} locale={locale} />
            {data.isAdmin ? (
              <button type="button" className="btn btn-danger" onClick={() => void disconnect()}>
                {t('integrations.disconnect')}
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </FormSection>
  );
}

/** App del sidebar de Zendesk: key de la app (se muestra una vez) y el zip para subir como app privada. */
function ZendeskAppBlock() {
  const t = useTranslations('track');
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const createKey = async () => {
    setBusy(true);
    setError(null);
    const res = await send<{ key?: string }>('/api/keys', 'POST', { name: t('integrations.zendesk.appTitle'), scopes: ['track:read', 'track:write'] }).catch(() => null);
    setBusy(false);
    if (!res?.ok || !res.data.key) {
      setError(t('integrations.zendesk.keyError'));
      return;
    }
    setKey(res.data.key);
  };
  return (
    <div className="track-support-app" data-testid="track-zendesk-app">
      <h3 className="track-int-subtitle">{t('integrations.zendesk.appTitle')}</h3>
      <p className="ui-help">{t('integrations.zendesk.appSteps')}</p>
      {key ? <CopyField id="zendesk-app-key" label={t('integrations.zendesk.keyLabel')} value={key} testId="track-zendesk-app-key" /> : null}
      {error ? (
        <p className="ui-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="track-support-app-actions">
        {key ? null : (
          <button type="button" className="btn" onClick={() => void createKey()} disabled={busy} data-testid="track-zendesk-app-create-key">
            {t('integrations.zendesk.createKey')}
          </button>
        )}
        <a className="btn" href="/api/track/zendesk/app" download data-testid="track-zendesk-app-download">
          {t('integrations.zendesk.download')}
        </a>
      </div>
    </div>
  );
}

/** App del Inbox de Intercom: la URL del canvas, cuando ya hay client secret. */
function IntercomAppBlock({ data }: { data: IntegrationsData }) {
  const t = useTranslations('track');
  const row = data.intercom;
  return (
    <div className="track-support-app" data-testid="track-intercom-app">
      <h3 className="track-int-subtitle">{t('integrations.intercom.appTitle')}</h3>
      {row?.hasSecret && row.canvasUrl ? (
        <>
          <CopyField id="intercom-canvas-url" label={t('integrations.intercom.canvasUrl')} value={row.canvasUrl} testId="track-intercom-canvas-url" />
          <p className="ui-help">{t('integrations.intercom.appSteps')}</p>
        </>
      ) : (
        <p className="ui-help" data-testid="track-intercom-app-needs-secret">
          {t('integrations.intercom.needsSecret')}
        </p>
      )}
    </div>
  );
}

// ---------- GitHub: App y reglas por proyecto ----------

interface MetaProject {
  id: string;
  name: string;
  statuses: Array<{ id: string; name: string; category: string }>;
}

interface RuleTargets {
  onDraft: string | null;
  onOpen: string | null;
  onReview: string | null;
  onApproved: string | null;
  onMerge: string | null;
}

interface BranchRule extends RuleTargets {
  pattern: string;
}

interface RuleRow extends RuleTargets {
  projectId: string;
  syncRepo: string | null;
  branchRules: BranchRule[];
}

const RULE_KEYS = ['onDraft', 'onOpen', 'onReview', 'onApproved', 'onMerge'] as const;
/** Igual que MAX_BRANCH_RULES en lib/track-github. */
const MAX_BRANCH_RULES = 10;

/**
 * Reglas por rama destino de un team (como las branch specific rules de
 * Linear): cada una con su patrón y un status por momento del PR. Controlado;
 * viaja al formulario del team en un input oculto (JSON).
 */
function GithubBranchRules({
  projectId,
  statuses,
  initial,
  disabled,
}: {
  projectId: string;
  statuses: MetaProject['statuses'];
  initial: BranchRule[];
  disabled: boolean;
}) {
  const t = useTranslations('track');
  const [rows, setRows] = useState<BranchRule[]>(initial);
  const empty: BranchRule = { pattern: '', onDraft: null, onOpen: null, onReview: null, onApproved: null, onMerge: null };
  const patch = (i: number, next: Partial<BranchRule>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...next } : r)));
  return (
    <fieldset className="track-gh-branch-rules" data-testid="track-github-branch-rules">
      <legend className="label">{t('github.branchTitle')}</legend>
      <p className="ui-help">{t('github.branchHelp')}</p>
      <input type="hidden" name="branchRules" value={JSON.stringify(rows.filter((r) => r.pattern.trim()))} />
      {rows.map((r, i) => (
        <div key={i} className="track-gh-branch-rule" data-testid="track-github-branch-rule">
          <div className="track-int-row">
            <div className="ui-field track-gh-branch-pattern">
              <label className="label" htmlFor={`gh-branch-${projectId}-${i}`}>
                {t('github.branchPattern')}
              </label>
              <input
                id={`gh-branch-${projectId}-${i}`}
                className="input data"
                value={r.pattern}
                placeholder="staging"
                maxLength={120}
                autoComplete="off"
                spellCheck={false}
                disabled={disabled}
                data-testid="track-github-branch-pattern"
                onChange={(e) => patch(i, { pattern: e.target.value.replace(/\s/g, '') })}
              />
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={disabled}
              data-testid="track-github-branch-remove"
              aria-label={t('github.branchRemove', { pattern: r.pattern || '…' })}
              onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}
            >
              {t('github.branchRemoveShort')}
            </button>
          </div>
          <div className="track-gh-rules-grid">
            {RULE_KEYS.map((k) => (
              <div className="ui-field" key={k}>
                <label className="label" htmlFor={`gh-branch-${k}-${projectId}-${i}`}>
                  {t(`github.rule.${k}`)}
                </label>
                <select
                  id={`gh-branch-${k}-${projectId}-${i}`}
                  className="select"
                  value={r[k] ?? ''}
                  disabled={disabled}
                  data-testid={`track-github-branch-${k}`}
                  onChange={(e) => patch(i, { [k]: e.target.value || null })}
                >
                  <option value="">{t('github.doNothing')}</option>
                  {statuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      ))}
      {rows.length < MAX_BRANCH_RULES ? (
        <button
          type="button"
          className="btn"
          disabled={disabled}
          data-testid="track-github-branch-add"
          onClick={() => setRows((prev) => [...prev, { ...empty }])}
        >
          {t('github.branchAdd')}
        </button>
      ) : null}
    </fieldset>
  );
}

/**
 * Instalar la GitHub App y, por proyecto, a qué status mueve cada momento del
 * PR y qué repo sincroniza. Con `projectId` (ajustes de un team) muestra solo
 * las reglas de ese team, que pueden cambiar sus dueños.
 */
export function GithubExtras({ isAdmin, repoAdmin, projectId: onlyProject }: { isAdmin: boolean; repoAdmin?: boolean; projectId?: string }) {
  // El repo que sincroniza GitHub Issues solo lo cambian los admins del workspace (sin el dato, el mismo permiso).
  const canRepo = repoAdmin ?? isAdmin;
  const t = useTranslations('track');
  const [projects, setProjects] = useState<MetaProject[]>([]);
  const [rules, setRules] = useState<RuleRow[] | null>(null);
  const [appAvailable, setAppAvailable] = useState(false);
  const [install, setInstall] = useState<{ id: number | null; login: string | null } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // En los ajustes de un team se pide solo ese team (la lista meta viene paginada).
    const teamOnly = async (id: string): Promise<{ ok: boolean; data: { rows: MetaProject[] } }> => {
      const [team, statuses] = await Promise.all([
        send<{ id: string; name: string }>(`/api/track/projects/${encodeURIComponent(id)}`, 'GET'),
        send<{ rows: MetaProject['statuses'] }>(`/api/track/projects/${encodeURIComponent(id)}/statuses`, 'GET'),
      ]);
      const ok = team.ok && statuses.ok;
      return { ok, data: { rows: ok ? [{ id: team.data.id, name: team.data.name, statuses: statuses.data.rows }] : [] } };
    };
    const [p, r, c] = await Promise.all([
      (onlyProject ? teamOnly(onlyProject) : send<{ rows: MetaProject[] }>('/api/track/projects?meta=1', 'GET')).catch(() => null),
      send<{ rows: RuleRow[]; appAvailable: boolean }>('/api/track/github/rules', 'GET').catch(() => null),
      send<{ config: { installationId: number | null; accountLogin: string | null } | null }>('/api/track/github', 'GET').catch(() => null),
    ]);
    if (p?.ok) setProjects(p.data.rows);
    setRules(r?.ok ? r.data.rows : []);
    setAppAvailable(Boolean(r?.data.appAvailable));
    setInstall(c?.ok && c.data.config ? { id: c.data.config.installationId, login: c.data.config.accountLogin } : null);
  }, [onlyProject]);
  useEffect(() => {
    void load();
  }, [load]);

  const saveRule = async (projectId: string, body: Partial<RuleRow> & { reset?: boolean }) => {
    setError(null);
    setSaved(null);
    const res = await send<{ rows: RuleRow[]; error?: string }>('/api/track/github/rules', 'PUT', { projectId, ...body }).catch(() => null);
    if (!res?.ok) {
      setError(
        res?.data.error === 'invalid_repo'
          ? t('github.invalidRepo')
          : res?.data.error === 'invalid_branch'
            ? t('github.invalidBranch')
            : t('github.error'),
      );
      void load();
      return;
    }
    setRules(res.data.rows);
    setSaved(projectId);
  };

  return (
    <>
      {appAvailable && !onlyProject ? (
        <FormSection
          title={t('github.appTitle')}
          description={t('github.appHelp')}
          footer={
            <>
              <span className="ui-section-note" data-testid="track-github-app-status">
                {install?.id ? t('github.appInstalled', { account: install.login ?? String(install.id) }) : t('github.appNotInstalled')}
              </span>
              {isAdmin ? (
                // eslint-disable-next-line @next/next/no-html-link-for-pages
                <a className="btn btn-primary" href="/api/track/github/app/install" data-testid="track-github-app-install">
                  {install?.id ? t('github.appReinstall') : t('github.appInstall')}
                </a>
              ) : null}
            </>
          }
        >
          {null}
        </FormSection>
      ) : null}
      <FormSection title={onlyProject ? t('github.title') : t('github.rulesTitle')} description={onlyProject ? t('github.rulesHelpTeam') : t('github.rulesHelp')}>
        <div className="track-settings-block" data-testid="track-github-rules">
          {error ? (
            <p className="ui-error" role="alert">
              {error}
            </p>
          ) : null}
          {rules === null ? (
            <Skeleton />
          ) : projects.length === 0 ? (
            <p className="ui-help">{t('github.rulesNoProjects')}</p>
          ) : (
            <ul className="track-status-list">
              {projects.map((p) => {
                const rule = rules.find((r) => r.projectId === p.id) ?? null;
                const firstOf = (cat: string) => p.statuses.find((s) => s.category === cat)?.id ?? null;
                return (
                  <li key={p.id} className="track-status-item track-access-item" data-testid="track-github-rule">
                    <div className="track-int-row">
                      <span className="track-access-name">{p.name}</span>
                      <label className="ui-check">
                        <input
                          type="checkbox"
                          checked={Boolean(rule)}
                          disabled={!isAdmin}
                          onChange={(e) => {
                            const next: RuleRow = {
                              projectId: p.id,
                              onDraft: null,
                              onOpen: firstOf('in_progress'),
                              onReview: null,
                              onApproved: null,
                              onMerge: firstOf('done'),
                              syncRepo: null,
                              branchRules: [],
                            };
                            // Optimista: el formulario aparece (o se va) ya; la respuesta lo confirma.
                            setRules((prev) => (e.target.checked ? [...(prev ?? []).filter((r) => r.projectId !== p.id), next] : (prev ?? []).filter((r) => r.projectId !== p.id)));
                            void saveRule(p.id, e.target.checked ? next : { reset: true });
                          }}
                        />
                        <span>{t('github.customRules')}</span>
                      </label>
                      {saved === p.id ? (
                        <span className="st-muted" role="status">
                          {t('github.saved')}
                        </span>
                      ) : null}
                    </div>
                    {rule ? (
                      <form
                        className="track-int-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          const v = (k: string) => (String(f.get(k) ?? '') || null) as string | null;
                          let branchRules: BranchRule[] = [];
                          try {
                            branchRules = JSON.parse(String(f.get('branchRules') ?? '[]')) as BranchRule[];
                          } catch {
                            branchRules = [];
                          }
                          void saveRule(p.id, {
                            onDraft: v('onDraft'),
                            onOpen: v('onOpen'),
                            onReview: v('onReview'),
                            onApproved: v('onApproved'),
                            onMerge: v('onMerge'),
                            syncRepo: v('syncRepo'),
                            branchRules,
                          });
                        }}
                      >
                        <div className="track-gh-rules-grid">
                          {RULE_KEYS.map((k) => (
                            <div className="ui-field" key={k}>
                              <label className="label" htmlFor={`gh-${k}-${p.id}`}>
                                {t(`github.rule.${k}`)}
                              </label>
                              <select id={`gh-${k}-${p.id}`} name={k} className="select" defaultValue={rule[k] ?? ''} disabled={!isAdmin}>
                                <option value="">{t('github.doNothing')}</option>
                                {p.statuses.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                        <GithubBranchRules
                          key={JSON.stringify(rule.branchRules ?? [])}
                          projectId={p.id}
                          statuses={p.statuses}
                          initial={rule.branchRules ?? []}
                          disabled={!isAdmin}
                        />
                        <div className="ui-field">
                          <label className="label" htmlFor={`gh-sync-${p.id}`}>
                            {t('github.syncRepo')}
                          </label>
                          <input
                            id={`gh-sync-${p.id}`}
                            name="syncRepo"
                            className="input data"
                            defaultValue={rule.syncRepo ?? ''}
                            placeholder="acme/web"
                            disabled={!canRepo}
                          />
                          <p className="ui-help">{t('github.syncRepoHelp')}</p>
                        </div>
                        <button type="submit" className="btn" disabled={!isAdmin} data-testid="track-github-rule-save">
                          {t('github.save')}
                        </button>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="ui-help">{t('github.magicWords')}</p>
        </div>
      </FormSection>
    </>
  );
}

/**
 * Avisos de Slack de un team (ajustes del team): a qué canales manda qué
 * eventos. Los maneja el dueño del team; conectar Slack es del workspace.
 */
export function TeamSlackChannels({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const t = useTranslations('track');
  const [data, setData] = useState<{ connected: boolean; channels: Array<{ id: string; name: string }>; subs: SlackChannelSub[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [channel, setChannel] = useState('');
  const [events, setEvents] = useState<string[]>(['issue_created', 'status_changed']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canEdit) return;
    const r = await send<{ connected: boolean; channels: Array<{ id: string; name: string }>; subs: SlackChannelSub[] }>(
      `/api/track/integrations/slack/channels?projectId=${encodeURIComponent(projectId)}`,
      'GET',
    ).catch(() => null);
    if (!r?.ok) return setFailed(true);
    setFailed(false);
    setData(r.data);
    setChannel((cur) => cur || r.data.channels[0]?.id || '');
  }, [projectId, canEdit]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!canEdit) {
    return (
      <FormSection title="Slack" description={t('integrations.slack.teamHelp')}>
        <p className="ui-help" data-testid="track-team-slack-locked">
          {t('teamRoles.ownersOnly')}
        </p>
      </FormSection>
    );
  }
  if (failed) {
    return (
      <FormSection title="Slack" description={t('integrations.slack.teamHelp')}>
        <p className="ui-error" role="alert">
          {t('integrations.loadError')}
        </p>
      </FormSection>
    );
  }
  if (!data) {
    return (
      <FormSection title="Slack" description={t('integrations.slack.teamHelp')}>
        <Skeleton />
      </FormSection>
    );
  }
  if (!data.connected) {
    return (
      <FormSection title="Slack" description={t('integrations.slack.teamHelp')}>
        <p className="ui-help" data-testid="track-team-slack-off">
          {t('integrations.slack.teamNotConnected')}
        </p>
      </FormSection>
    );
  }

  const apply = (r: { ok: boolean; data: { subs?: SlackChannelSub[] } } | null) => {
    if (!r?.ok) {
      setError(t('integrations.error'));
      return;
    }
    setError(null);
    setData((d) => (d ? { ...d, subs: (r.data.subs ?? []).filter((s) => s.projectId === projectId) } : d));
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!channel || events.length === 0) return;
    setBusy(true);
    const name = data.channels.find((c) => c.id === channel)?.name ?? '';
    apply(await send<{ subs: SlackChannelSub[] }>('/api/track/integrations/slack/channels', 'POST', { projectId, channelId: channel, channelName: name, events }).catch(() => null));
    setBusy(false);
  };
  const remove = async (id: string) => {
    apply(await send<{ subs: SlackChannelSub[] }>(`/api/track/integrations/slack/channels?id=${encodeURIComponent(id)}`, 'DELETE').catch(() => null));
  };

  return (
    <FormSection title="Slack" description={t('integrations.slack.teamHelp')}>
      <div className="track-settings-block" data-testid="track-team-slack">
        {error ? (
          <p className="ui-error" role="alert">
            {error}
          </p>
        ) : null}
        {data.subs.length === 0 ? (
          <p className="ui-help">{t('integrations.slack.noChannels')}</p>
        ) : (
          <ul className="track-status-list" data-testid="track-team-slack-subs">
            {data.subs.map((s) => (
              <li key={s.id} className="track-status-item track-int-row">
                <span className="data">#{s.channelName || s.channelId}</span>
                <span className="st-muted">{s.events.map((ev) => t(`integrations.slack.events.${ev}`)).join(', ')}</span>
                <button type="button" className="btn btn-sm" onClick={() => void remove(s.id)} aria-label={t('integrations.slack.removeChannel', { channel: s.channelName })}>
                  {t('integrations.remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="track-int-form" onSubmit={(e) => void add(e)} aria-label={t('integrations.slack.addChannel')}>
          <div className="ui-field">
            <label className="label" htmlFor={`team-slack-channel-${projectId}`}>
              {t('integrations.slack.channel')}
            </label>
            <select id={`team-slack-channel-${projectId}`} className="select" value={channel} onChange={(e) => setChannel(e.target.value)} disabled={!data.channels.length}>
              {data.channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="track-int-events">
            <legend className="label">{t('integrations.slack.eventsLabel')}</legend>
            {SLACK_EVENTS.map((ev) => (
              <label key={ev} className="ui-check">
                <input type="checkbox" checked={events.includes(ev)} onChange={() => setEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]))} />
                <span>{t(`integrations.slack.events.${ev}`)}</span>
              </label>
            ))}
          </fieldset>
          <button type="submit" className="btn" disabled={busy || !channel || events.length === 0} data-testid="track-team-slack-add">
            {t('integrations.slack.addChannel')}
          </button>
        </form>
      </div>
    </FormSection>
  );
}

interface AskChannelView {
  id: string;
  channelId: string;
  channelName: string;
  emoji: string | null;
  templateId: string | null;
  templateName: string | null;
  /** Por qué hoy no toma pedidos (null: los toma). */
  paused?: 'conflict' | 'configurer' | 'channel' | null;
}

interface AsksData {
  connected: boolean;
  channels: Array<{ id: string; name: string }>;
  asks: AskChannelView[];
  templates: Array<{ id: string; name: string; fields: number }>;
  max: number;
  /** ¿El token de Slack tiene reactions:read? false: el emoji no crea pedidos hasta reconectar; null: no se sabe. */
  reactions?: boolean | null;
}

const ASK_ERRORS = [
  'channel_taken',
  'channel_in_use',
  'private_needs_member',
  'shared_needs_admin',
  'shared_needs_member',
  'limit_reached',
  'invalid_emoji',
  'invalid_channel',
  'invalid_template',
] as const;

/**
 * Pedidos desde Slack (como Linear Asks), en los ajustes del team: qué canales
 * le mandan pedidos al team, con qué emoji y qué plantilla. Los maneja el dueño
 * del team; conectar Slack es del workspace.
 */
export function TeamSlackAsks({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const t = useTranslations('track');
  const [data, setData] = useState<AsksData | null>(null);
  const [failed, setFailed] = useState(false);
  const [channel, setChannel] = useState('');
  const [emoji, setEmoji] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = '/api/track/integrations/slack/asks';

  const load = useCallback(async () => {
    if (!canEdit) return;
    const r = await send<AsksData>(`${url}?projectId=${encodeURIComponent(projectId)}`, 'GET').catch(() => null);
    if (!r?.ok) return setFailed(true);
    setFailed(false);
    setData(r.data);
    setChannel((cur) => cur || r.data.channels[0]?.id || '');
  }, [projectId, canEdit]);
  useEffect(() => {
    void load();
  }, [load]);

  const title = t('slackAsks.title');
  if (!canEdit) {
    return (
      <FormSection title={title} description={t('slackAsks.help')}>
        <p className="ui-help" data-testid="track-team-asks-locked">
          {t('teamRoles.ownersOnly')}
        </p>
      </FormSection>
    );
  }
  if (failed) {
    return (
      <FormSection title={title} description={t('slackAsks.help')}>
        <p className="ui-error" role="alert">
          {t('integrations.loadError')}
        </p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t('common.retry')}
        </button>
      </FormSection>
    );
  }
  if (!data) {
    return (
      <FormSection title={title} description={t('slackAsks.help')}>
        <Skeleton />
      </FormSection>
    );
  }
  if (!data.connected) {
    return (
      <FormSection title={title} description={t('slackAsks.help')}>
        <p className="ui-help" data-testid="track-team-asks-off">
          {t('integrations.slack.teamNotConnected')}
        </p>
      </FormSection>
    );
  }

  const apply = (r: { ok: boolean; data: Partial<AsksData> & { error?: string } } | null) => {
    if (!r?.ok) {
      const code = r?.data.error;
      setError(
        code && (ASK_ERRORS as readonly string[]).includes(code)
          ? t(`slackAsks.errors.${code as (typeof ASK_ERRORS)[number]}`, { count: data.max })
          : t('slackAsks.errors.generic'),
      );
      return false;
    }
    setError(null);
    setData((d) => (d ? { ...d, asks: r.data.asks ?? d.asks } : d));
    return true;
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!channel || busy) return;
    setBusy(true);
    const r = await send<Partial<AsksData> & { error?: string }>(url, 'POST', { projectId, channelId: channel, emoji: emoji.trim() || null, templateId: templateId || null }).catch(
      () => null,
    );
    setBusy(false);
    if (apply(r)) {
      setEmoji('');
      setTemplateId('');
    }
  };
  const remove = async (id: string) => {
    apply(await send<Partial<AsksData> & { error?: string }>(`${url}?id=${encodeURIComponent(id)}`, 'DELETE').catch(() => null));
  };

  return (
    <FormSection title={title} description={t('slackAsks.help')}>
      <div className="track-settings-block" data-testid="track-team-asks">
        {data.asks.length === 0 ? (
          <p className="ui-help" data-testid="track-team-asks-empty">
            {t('slackAsks.empty')}
          </p>
        ) : (
          <ul className="track-status-list" data-testid="track-team-asks-list">
            {data.asks.map((a) => (
              <li key={a.id} className="track-status-item track-int-row" data-testid="track-team-ask" data-channel-id={a.channelId}>
                <span className="data">#{a.channelName || a.channelId}</span>
                <span className="st-muted">
                  {a.emoji ? t('slackAsks.withEmoji', { emoji: a.emoji }) : t('slackAsks.shortcutOnly')}
                  {a.templateName ? ` · ${t('slackAsks.withTemplate', { name: a.templateName })}` : ''}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void remove(a.id)}
                  aria-label={t('slackAsks.removeLabel', { channel: a.channelName || a.channelId })}
                  data-testid="track-team-ask-remove"
                >
                  {t('slackAsks.remove')}
                </button>
                {a.paused ? (
                  <span className="st-muted track-int-note" data-testid="track-team-ask-paused" data-reason={a.paused}>
                    {t(`slackAsks.paused.${a.paused}`)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {data.asks.length > 0 ? (
          <p className="ui-help" data-testid="track-team-asks-remove-help">
            {t('slackAsks.removeHelp')}
          </p>
        ) : null}
        {data.channels.length === 0 ? <p className="ui-help">{t('slackAsks.noChannels')}</p> : null}
        {data.reactions === false ? (
          <p className="ui-help" data-testid="track-team-asks-reactions">
            {t('slackAsks.reactionsMissing')}
          </p>
        ) : null}
        <form className="track-int-form" onSubmit={(e) => void add(e)} aria-label={t('slackAsks.add')} data-testid="track-team-asks-form">
          <div className="ui-fields-2">
            <div className="ui-field">
              <label className="label" htmlFor={`team-asks-channel-${projectId}`}>
                {t('slackAsks.channel')}
              </label>
              <select
                id={`team-asks-channel-${projectId}`}
                className="select"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                disabled={!data.channels.length}
                data-testid="track-team-asks-channel"
              >
                {data.channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-field">
              <label className="label" htmlFor={`team-asks-emoji-${projectId}`}>
                {t('slackAsks.emoji')}
              </label>
              <input
                id={`team-asks-emoji-${projectId}`}
                className="input data"
                value={emoji}
                onChange={(e) => setEmoji(e.target.value)}
                placeholder={t('slackAsks.emojiPlaceholder')}
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
                aria-describedby={`team-asks-emoji-help-${projectId}`}
                data-testid="track-team-asks-emoji"
              />
              <p className="ui-help" id={`team-asks-emoji-help-${projectId}`}>
                {t('slackAsks.emojiHelp')}
              </p>
            </div>
          </div>
          <div className="ui-field">
            <label className="label" htmlFor={`team-asks-template-${projectId}`}>
              {t('slackAsks.template')}
            </label>
            <select
              id={`team-asks-template-${projectId}`}
              className="select"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              aria-describedby={`team-asks-template-help-${projectId}`}
              data-testid="track-team-asks-template"
            >
              <option value="">{t('slackAsks.noTemplate')}</option>
              {data.templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
            <p className="ui-help" id={`team-asks-template-help-${projectId}`}>
              {t('slackAsks.templateHelp')}
            </p>
          </div>
          {/* El error va junto al botón: el campo que lo causa está arriba, no al principio de la lista. */}
          {error ? (
            <p className="ui-error" role="alert" data-testid="track-team-asks-error">
              {error}
            </p>
          ) : null}
          <button type="submit" className="btn" disabled={busy || !channel} data-testid="track-team-asks-add">
            {t('slackAsks.add')}
          </button>
        </form>
      </div>
    </FormSection>
  );
}

// ---------- API y MCP ----------

/** Paso de CI que avisa un deploy (como `linear-release sync` y `complete`): commits desde el deploy anterior. */
function releasesCiSnippet(origin: string): string {
  return [
    'git log --format=%s%n%b "$PREVIOUS_SHA..HEAD" \\',
    `  | jq -Rs --arg v "$VERSION" '{teamId: "WEB", version: $v, commits: split("\\n"), status: "released"}' \\`,
    `  | curl -sf -X POST "${origin}/api/v1/track/releases/sync" \\`,
    '      -H "Authorization: Bearer $ZEROSOFT_API_KEY" \\',
    '      -H "Content-Type: application/json" -d @-',
  ].join('\n');
}

export function ApiSettings() {
  const t = useTranslations('track');
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const mcpUrl = `${origin}/api/mcp/track`;
  const config = JSON.stringify(
    { mcpServers: { 'zerosoft-track': { type: 'http', url: mcpUrl, headers: { Authorization: 'Bearer zs_…' } } } },
    null,
    2,
  );
  return (
    <div className="ui-page" data-testid="track-api-settings">
      <FormSection title={t('apiSettings.apiTitle')} description={t('apiSettings.apiHelp')}>
        <div className="track-settings-block">
          <CopyField id="api-base" label={t('apiSettings.baseUrl')} value={`${origin}/api/v1/track`} />
          <p className="ui-help">
            <Link href="/app/settings/workspace#api-keys">{t('apiSettings.keys')}</Link> · <Link href="/docs#track">{t('apiSettings.docs')}</Link>
          </p>
        </div>
      </FormSection>
      <FormSection title={t('apiSettings.releasesTitle')} description={t('apiSettings.releasesHelp')}>
        <div className="track-settings-block" data-testid="track-api-releases-ci">
          <div className="ui-field">
            <span className="label">{t('apiSettings.releasesSnippet')}</span>
            <pre className="track-int-code data">{releasesCiSnippet(origin)}</pre>
            <p className="ui-help">
              {t('apiSettings.releasesSnippetHelp')} <Link href="/docs#track-releases-sync">{t('apiSettings.docs')}</Link>
            </p>
          </div>
        </div>
      </FormSection>
      <FormSection title={t('apiSettings.webhooksTitle')} description={t('apiSettings.webhooksHelp')}>
        <p className="ui-help">
          <Link href="/app/settings/workspace#webhooks">{t('apiSettings.webhooksLink')}</Link>
        </p>
      </FormSection>
      <FormSection title={t('apiSettings.mcpTitle')} description={t('apiSettings.mcpHelp')}>
        <div className="track-settings-block">
          <CopyField id="mcp-url" label={t('apiSettings.mcpUrl')} value={mcpUrl} testId="track-mcp-url" />
          <CopyField id="mcp-url-ro" label={t('apiSettings.mcpReadonly')} value={`${mcpUrl}/readonly`} />
          <div className="ui-field">
            <span className="label">{t('apiSettings.mcpConfig')}</span>
            <pre className="track-int-code data">{config}</pre>
            <p className="ui-help">{t('apiSettings.mcpTools')}</p>
          </div>
        </div>
      </FormSection>
    </div>
  );
}

// ---------- Acceso ----------

interface AccessData {
  personal: boolean;
  me?: string;
  projects: Array<{ id: string; name: string; status: string; visibility: 'workspace' | 'private'; members: ProjectAccessMember[] }>;
  guests: TrackGuest[];
  people: Array<{ id: string; email: string; name: string | null; role: string }>;
}

export function AccessSettings({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations('track');
  const [data, setData] = useState<AccessData | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guestEmail, setGuestEmail] = useState('');
  const [guestProjects, setGuestProjects] = useState<string[]>([]);
  const [addFor, setAddFor] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setFailed(false);
    const res = await send<AccessData>('/api/track/access', 'GET').catch(() => null);
    if (!res?.ok) {
      setFailed(true);
      return;
    }
    setData(res.data);
  }, []);
  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  const act = async (body: Record<string, unknown>) => {
    setError(null);
    const res = await send<AccessData & { error?: string }>('/api/track/access', 'POST', body).catch(() => null);
    if (!res?.ok) {
      setError(res?.data.error === 'admin_cannot_be_guest' ? t('access.adminGuest') : t('access.error'));
      return false;
    }
    setData(res.data);
    return true;
  };

  const peopleById = useMemo(() => new Map((data?.people ?? []).map((p) => [p.id, p])), [data]);

  if (!isAdmin) {
    return (
      <FormSection title={t('access.title')} description={t('access.help')}>
        <p className="ui-help">{t('access.adminOnly')}</p>
      </FormSection>
    );
  }
  if (failed) {
    return (
      <FormSection title={t('access.title')}>
        <EmptyState
          quiet
          title={t('access.loadError')}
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
      <FormSection title={t('access.title')}>
        <Skeleton />
      </FormSection>
    );
  }
  if (data.personal) {
    return (
      <FormSection title={t('access.inviteTitle')} description={t('access.help')}>
        <p className="ui-help" data-testid="track-access-personal">
          {t('access.personal')}
        </p>
        <WorkspaceInviteForm onInvited={() => void load()} />
      </FormSection>
    );
  }

  const memberIds = new Set(data.people.map((p) => p.id));
  return (
    <div className="ui-page" data-testid="track-access-settings">
      {error ? (
        <p className="ui-error" role="alert">
          {error}
        </p>
      ) : null}
      <FormSection title={t('access.inviteTitle')} description={t('access.inviteHelp')}>
        <WorkspaceInviteForm onInvited={() => void load()} />
      </FormSection>
      <FormSection title={t('access.projectsTitle')} description={t('access.projectsHelp')}>
        {data.projects.length === 0 ? (
          <p className="ui-help">{t('access.noProjects')}</p>
        ) : (
          <ul className="track-status-list">
            {data.projects.map((p) => {
              const isMember = p.members.some((m) => m.userId === data.me);
              const candidates = data.people.filter((person) => !p.members.some((m) => m.userId === person.id));
              return (
                <li key={p.id} className="track-status-item track-access-item" data-testid="track-access-project">
                  <div className="track-int-row">
                    <span className="track-access-name">{p.name}</span>
                    <label className="track-int-inline">
                      <span className="sr-only">{t('access.visibility', { name: p.name })}</span>
                      <select
                        className="select"
                        value={p.visibility}
                        onChange={(e) => void act({ action: 'visibility', projectId: p.id, visibility: e.target.value })}
                        aria-label={t('access.visibility', { name: p.name })}
                      >
                        <option value="workspace">{t('access.workspace')}</option>
                        <option value="private">{t('access.private')}</option>
                      </select>
                    </label>
                    {p.visibility === 'private' && !isMember ? (
                      <button type="button" className="btn btn-sm" onClick={() => void act({ action: 'addMember', projectId: p.id, userId: data.me })}>
                        {t('access.join')}
                      </button>
                    ) : null}
                  </div>
                  {p.visibility === 'workspace' ? <p className="ui-help">{t('access.everyoneIn')}</p> : null}
                  {p.visibility === 'private' ? (
                    <div className="track-access-members">
                      <span className="st-muted">{t('access.members', { count: p.members.length })}</span>
                      <ul className="track-access-chips">
                        {p.members.map((m) => (
                          <li key={m.userId}>
                            <span>{m.name || m.email}</span>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              aria-label={t('access.removeMember', { name: m.name || m.email })}
                              onClick={() => void act({ action: 'removeMember', projectId: p.id, userId: m.userId })}
                            >
                              ×
                            </button>
                          </li>
                        ))}
                      </ul>
                      {candidates.length > 0 ? (
                        <form
                          className="track-int-row"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const userId = addFor[p.id] ?? candidates[0]?.id;
                            if (userId && memberIds.has(userId)) void act({ action: 'addMember', projectId: p.id, userId });
                          }}
                        >
                          <select
                            className="select"
                            aria-label={t('access.addMember')}
                            value={addFor[p.id] ?? candidates[0]?.id ?? ''}
                            onChange={(e) => setAddFor((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          >
                            {candidates.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name || c.email}
                              </option>
                            ))}
                          </select>
                          <button type="submit" className="btn btn-sm">
                            {t('access.addMember')}
                          </button>
                        </form>
                      ) : (
                        <p className="ui-help" data-testid="track-access-no-candidates">
                          {t('access.noCandidates')}
                        </p>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </FormSection>

      <FormSection title={t('access.guestsTitle')} description={t('access.guestsHelp')}>
        <div className="track-settings-block">
          {data.guests.length === 0 ? (
            <p className="ui-help">{t('access.noGuests')}</p>
          ) : (
            <ul className="track-status-list" data-testid="track-guests">
              {data.guests.map((g) => (
                <li key={g.email} className="track-status-item track-int-row">
                  <span className="data">{g.email}</span>
                  <span className="st-muted">
                    {g.userId ? '' : `${t('access.pending')} · `}
                    {g.projectIds.length === 0
                      ? t('access.noAccess')
                      : g.projectIds.map((id) => data.projects.find((p) => p.id === id)?.name ?? '').filter(Boolean).join(', ')}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setGuestEmail(g.email);
                      setGuestProjects(g.projectIds);
                    }}
                  >
                    {t('access.edit')}
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => void act({ action: 'removeGuest', email: g.email })}>
                    {t('access.removeGuest')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="track-int-form"
            aria-label={t('access.guestForm')}
            onSubmit={(e) => {
              e.preventDefault();
              if (!guestEmail.trim()) return;
              void act({ action: 'setGuest', email: guestEmail.trim(), projectIds: guestProjects }).then((ok) => {
                if (ok) {
                  setGuestEmail('');
                  setGuestProjects([]);
                }
              });
            }}
          >
            <div className="ui-field">
              <label className="label" htmlFor="guest-email">
                {t('access.guestEmail')}
              </label>
              <input
                id="guest-email"
                type="email"
                className="input"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                list="track-access-people"
                required
                data-testid="track-guest-email"
              />
              <datalist id="track-access-people">
                {data.people
                  .filter((p) => p.role === 'member')
                  .map((p) => (
                    <option key={p.id} value={p.email} />
                  ))}
              </datalist>
              <p className="ui-help">
                {t('access.guestEmailHelp')} <Link href="/app/settings/workspace">{t('access.inviteLink')}</Link>
              </p>
            </div>
            <fieldset className="track-int-events">
              <legend className="label">{t('access.guestProjects')}</legend>
              {data.projects
                .filter((p) => p.status !== 'archived')
                .map((p) => (
                  <label key={p.id} className="ui-check">
                    <input
                      type="checkbox"
                      checked={guestProjects.includes(p.id)}
                      onChange={() => setGuestProjects((prev) => (prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]))}
                    />
                    <span>{p.name}</span>
                  </label>
                ))}
            </fieldset>
            <button type="submit" className="btn" data-testid="track-guest-save">
              {t('access.saveGuest')}
            </button>
          </form>
        </div>
      </FormSection>
      <p className="ui-help">{peopleById.size > 0 ? t('access.footnote') : null}</p>
    </div>
  );
}

// ---------- Audit log ----------

export function AuditLogSettings({ isAdmin, locale }: { isAdmin: boolean; locale: string }) {
  const t = useTranslations('track');
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [actors, setActors] = useState<Array<{ id: string; name: string }>>([]);
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const tr = t as unknown as (key: string) => string;

  const params = useMemo(() => {
    const sp = new URLSearchParams();
    if (action) sp.set('action', action);
    if (actor) sp.set('actor', actor);
    if (from) sp.set('from', from);
    if (to) sp.set('to', to);
    if (q.trim()) sp.set('q', q.trim());
    return sp;
  }, [action, actor, from, to, q]);

  const load = useCallback(
    async (nextOffset: number) => {
      setFailed(false);
      const sp = new URLSearchParams(params);
      sp.set('offset', String(nextOffset));
      const res = await send<{ rows: AuditEntry[]; total: number; actors?: Array<{ id: string; name: string }> }>(
        `/api/track/audit?${sp}`,
        'GET',
      ).catch(() => null);
      if (!res?.ok) {
        setFailed(true);
        setRows([]);
        return;
      }
      setRows((prev) => (nextOffset === 0 ? res.data.rows : [...(prev ?? []), ...res.data.rows]));
      setTotal(res.data.total);
      if (res.data.actors) setActors(res.data.actors);
      setOffset(nextOffset);
    },
    [params],
  );

  useEffect(() => {
    if (!isAdmin) return;
    const id = window.setTimeout(() => void load(0), 200);
    return () => window.clearTimeout(id);
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <FormSection title={t('audit.title')} description={t('audit.help')}>
        <p className="ui-help">{t('audit.adminOnly')}</p>
      </FormSection>
    );
  }

  return (
    <FormSection title={t('audit.title')} description={t('audit.help')}>
      <div className="track-settings-block" data-testid="track-audit">
        <div className="track-int-row track-audit-filters">
          <label className="ui-field">
            <span className="label">{t('audit.action')}</span>
            <select className="select" value={action} onChange={(e) => setAction(e.target.value)} data-testid="track-audit-action">
              <option value="">{t('audit.allActions')}</option>
              {AUDIT_FILTER_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {t(`audit.actions.${a.replace('.', '_')}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="ui-field">
            <span className="label">{t('audit.person')}</span>
            <select className="select" value={actor} onChange={(e) => setActor(e.target.value)} data-testid="track-audit-actor">
              <option value="">{t('audit.allPeople')}</option>
              {actors.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ui-field track-audit-date">
            <span className="label">{t('audit.from')}</span>
            <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} data-testid="track-audit-from" />
          </label>
          <label className="ui-field track-audit-date">
            <span className="label">{t('audit.to')}</span>
            <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} data-testid="track-audit-to" />
          </label>
          <label className="ui-field">
            <span className="label">{t('audit.search')}</span>
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('audit.searchPlaceholder')} />
          </label>
          <a className="btn" href={`/api/track/audit?${new URLSearchParams([...params.entries(), ['format', 'csv']])}`} download data-testid="track-audit-export">
            {t('audit.export')}
          </a>
        </div>
        {failed ? (
          <EmptyState
            quiet
            title={t('audit.loadError')}
            action={
              <button type="button" className="btn btn-primary" onClick={() => void load(0)}>
                {t('common.retry')}
              </button>
            }
          />
        ) : rows === null ? (
          <Skeleton />
        ) : rows.length === 0 ? (
          <EmptyState quiet title={t('audit.empty')} body={t('audit.emptyBody')} />
        ) : (
          <>
            <ul className="track-audit-list">
              {rows.map((r) => (
                <li key={r.id} className="track-audit-row" data-testid="track-audit-row">
                  <div className="track-audit-main">
                    <strong>{r.actorName || r.actorEmail || t('audit.system')}</strong>{' '}
                    <span>{t.has(`audit.actions.${r.action.replace('.', '_')}`) ? t(`audit.actions.${r.action.replace('.', '_')}`) : r.action}</span>{' '}
                    {r.entityId && r.entityType === 'issue' ? (
                      <Link href={`/app/track/issues/${r.entityId}`}>{r.entityLabel}</Link>
                    ) : (
                      <span>{r.entityLabel}</span>
                    )}
                  </div>
                  {describeAuditData(r, tr) ? (
                    <div className="track-audit-detail st-muted" data-testid="track-audit-detail">
                      {describeAuditData(r, tr)}
                    </div>
                  ) : null}
                  <div className="track-audit-meta st-muted">
                    <LocalText>{fmtDate(r.createdAt, locale)}</LocalText> · {t(`audit.via.${r.via}`)}
                    {r.projectName ? ` · ${r.projectName}` : ''}
                    {r.ip ? <span className="data"> · {r.ip}</span> : null}
                  </div>
                </li>
              ))}
            </ul>
            {rows.length < total ? (
              <button type="button" className="btn" onClick={() => void load(offset + 50)}>
                {t('audit.more')}
              </button>
            ) : null}
          </>
        )}
      </div>
    </FormSection>
  );
}
