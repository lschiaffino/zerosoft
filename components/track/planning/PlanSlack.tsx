'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import KeyPicker from '@/components/track/KeyPicker';
import { api } from './shared';

interface SlackState {
  connected: boolean;
  channel: { channelId: string; channelName: string; createdHere: boolean } | null;
  channels: Array<{ id: string; name: string }>;
  suggested: string;
}

const CONNECT_SLACK_HREF = '/app/track/settings?tab=integrations';

/**
 * El canal de Slack del project (como Linear), en la columna derecha: crear uno
 * con el nombre del project o vincular uno existente; cada update se publica
 * ahí. Sin Slack conectado, un link a Ajustes › Integraciones.
 */
export default function PlanSlack({ planId }: { planId: string }) {
  const t = useTranslations('trackPlanning.slack');
  const locale = useLocale();
  const [state, setState] = useState<SlackState | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api<SlackState>(`/api/track/plans/${planId}/slack`);
    if (res.ok) {
      setState(res.data);
      setFailed(false);
    } else setFailed(true);
  }, [planId]);

  useEffect(() => {
    void load();
  }, [load]);

  const errorText = (code: string | undefined) =>
    code === 'slack_missing_scope' ? t('missingScope') : code === 'slack_name_taken' ? t('nameTaken') : t('failed');

  const link = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const res = await api<SlackState & { error?: string }>(`/api/track/plans/${planId}/slack`, 'POST', { ...body, locale });
    setBusy(false);
    if (res.ok) setState(res.data);
    else setError(errorText(res.data.error));
  };

  const unlink = async () => {
    setBusy(true);
    setError(null);
    const res = await api(`/api/track/plans/${planId}/slack`, 'DELETE');
    setBusy(false);
    if (res.ok) await load();
    else setError(t('failed'));
  };

  if (!state && !failed) return null;

  return (
    <section className="tp-side-sec tp-side-slack" aria-labelledby="tp-side-slack" data-testid="tp-slack">
      <h3 id="tp-side-slack" className="tp-side-title">
        {t('title')}
      </h3>
      {failed || !state ? (
        <p className="ui-help" role="alert">
          {t('failed')}
        </p>
      ) : !state.connected ? (
        <p className="ui-help" data-testid="tp-slack-off">
          {t('notConnected')} <Link href={CONNECT_SLACK_HREF}>{t('connect')}</Link>
        </p>
      ) : state.channel ? (
        <div className="tp-slack-linked">
          <a
            className="tp-slack-channel"
            href={`https://slack.com/app_redirect?channel=${encodeURIComponent(state.channel.channelId)}`}
            target="_blank"
            rel="noreferrer"
            data-testid="tp-slack-channel"
          >
            #{state.channel.channelName || state.channel.channelId}
          </a>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void unlink()} disabled={busy} data-testid="tp-slack-unlink">
            {t('unlink')}
          </button>
          <p className="ui-help">{t('postsUpdates')}</p>
        </div>
      ) : (
        <div className="tp-slack-actions">
          <p className="ui-help">{t('help')}</p>
          <div className="tp-prop-pair">
            <button type="button" className="btn btn-sm" onClick={() => void link({ create: true })} disabled={busy} data-testid="tp-slack-create">
              {t('create', { name: state.suggested })}
            </button>
            <KeyPicker
              ariaLabel={t('pick')}
              placeholder={t('pickPlaceholder')}
              className="tp-chip"
              testId="tp-slack-pick"
              disabled={busy}
              options={state.channels.map((c) => ({ value: c.id, label: `#${c.name}` }))}
              emptyLabel={t('noChannels')}
              onSelect={(v) => void link({ channelId: v })}
              trigger={<span className="track-inline-text">{t('pick')}</span>}
            />
          </div>
        </div>
      )}
      {error && (
        <p className="ui-help tp-slack-error" role="alert" data-testid="tp-slack-error">
          {error}
        </p>
      )}
    </section>
  );
}
