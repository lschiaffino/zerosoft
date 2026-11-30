'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';

const TYPES = ['assigned', 'mentions', 'comments', 'status', 'reminders'] as const;
type DmType = (typeof TYPES)[number];

interface DmState {
  available: boolean;
  reason: 'not_configured' | 'not_connected' | 'guest' | 'no_access' | null;
  teamName: string | null;
  email: string | null;
  link: { handle: string } | null;
  enabled: boolean;
  types: DmType[];
}

const API = '/api/track/notify-prefs/slack';

/**
 * Avisos de Track por DM de Slack (como Linear): la persona prende los
 * mensajes, se la busca en el Slack del workspace por su email y elige qué
 * tipos de aviso le llegan. Sin Slack conectado al workspace, queda explicado
 * y apagado. Es por persona.
 */
export default function SlackDmSettings({ locale }: { locale: string }) {
  const t = useTranslations('track');
  const [state, setState] = useState<DmState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [types, setTypes] = useState<DmType[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const apply = (s: DmState) => {
    setState(s);
    setEnabled(s.enabled);
    setTypes(s.types);
  };

  useEffect(() => {
    let alive = true;
    void fetch(API)
      .then((res) => (res.ok ? (res.json() as Promise<DmState>) : null))
      .then((data) => {
        if (!alive) return;
        if (data) apply(data);
        else setLoadFailed(true);
      })
      .catch(() => alive && setLoadFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  async function connect() {
    setBusy(true);
    setProblem(null);
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: ['en', 'es', 'pt'].includes(locale) ? locale : 'en' }),
    }).catch(() => null);
    const data = res ? ((await res.json().catch(() => null)) as (DmState & { error?: string; state?: DmState }) | null) : null;
    setBusy(false);
    if (res?.ok && data) {
      apply(data);
      return;
    }
    if (data?.state) apply(data.state);
    setProblem(
      data?.error === 'no_match' && data.state
        ? t('slackDm.noMatch', { team: data.state.teamName ?? '', email: data.state.email ?? '' })
        : t('slackDm.error'),
    );
  }

  async function disconnect() {
    setBusy(true);
    setProblem(null);
    const res = await fetch(API, { method: 'DELETE' }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as DmState | null) : null;
    setBusy(false);
    if (data) apply(data);
    else setProblem(t('slackDm.error'));
  }

  async function save(): Promise<string | void> {
    const res = await fetch(API, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled, ...(types.length ? { types } : {}) }),
    }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as DmState | null) : null;
    if (!data) return t('slackDm.error');
    apply(data);
  }

  const title = t('slackDm.title');
  const help = t('slackDm.help');

  if (!state) {
    return (
      <div data-testid="track-slack-dm" data-state={loadFailed ? 'error' : 'loading'}>
        <FormSection setting="track-slack-notifications" title={title} description={help}>
          <p className="ui-help" role={loadFailed ? 'alert' : 'status'} aria-busy={!loadFailed || undefined}>
            {loadFailed ? t('slackDm.loadError') : ' '}
          </p>
        </FormSection>
      </div>
    );
  }

  if (!state.available) {
    const why =
      state.reason === 'guest'
        ? t('slackDm.guest')
        : state.reason === 'no_access'
          ? t('slackDm.noAccess')
          : state.reason === 'not_configured'
            ? t('slackDm.notConfigured')
            : t('slackDm.unavailable');
    return (
      <div data-testid="track-slack-dm" data-state="unavailable">
        <FormSection setting="track-slack-notifications" title={title} description={help}>
          <p className="ui-help" data-testid="track-slack-dm-unavailable" data-reason={state.reason ?? ''}>
            {why}
          </p>
        </FormSection>
      </div>
    );
  }

  if (!state.link) {
    return (
      <div data-testid="track-slack-dm" data-state="unlinked">
        <FormSection
          setting="track-slack-notifications"
          title={title}
          description={help}
          footer={
            <>
              <span className="ui-section-note" role={problem ? 'alert' : undefined} data-tone={problem ? 'error' : undefined} data-testid="track-slack-dm-problem">
                {problem ?? ''}
              </span>
              <button type="button" className="btn btn-primary" onClick={() => void connect()} disabled={busy} aria-busy={busy || undefined} data-testid="track-slack-dm-connect">
                {t('slackDm.connect')}
              </button>
            </>
          }
        >
          <p className="ui-help">{t('slackDm.connectHelp', { team: state.teamName ?? '', email: state.email ?? '' })}</p>
        </FormSection>
      </div>
    );
  }

  const noTypes = enabled && types.length === 0;
  return (
    <div data-testid="track-slack-dm" data-state={state.enabled ? 'on' : 'off'}>
      <FormSection
        setting="track-slack-notifications"
        title={title}
        description={help}
        onSubmit={() => save()}
        disabled={busy || noTypes}
        note={problem ?? (noTypes ? t('slackDm.noTypes') : undefined)}
      >
        <div className="track-slackdm-linked">
          <p data-testid="track-slack-dm-status">{t('slackDm.linked', { handle: state.link.handle, team: state.teamName ?? '' })}</p>
          <button type="button" className="btn" onClick={() => void disconnect()} disabled={busy} data-testid="track-slack-dm-disconnect">
            {t('slackDm.disconnect')}
          </button>
        </div>
        <label className="ui-switch track-slackdm-row">
          <input type="checkbox" role="switch" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} data-testid="track-slack-dm-enabled" />
          <span>{t('slackDm.enabled')}</span>
        </label>
        <fieldset className="track-slackdm-types" disabled={!enabled} data-testid="track-slack-dm-types">
          <legend className="label">{t('slackDm.typesLabel')}</legend>
          {TYPES.map((ty) => (
            <label key={ty} className="ui-check track-slackdm-row">
              <input
                type="checkbox"
                checked={types.includes(ty)}
                onChange={() => setTypes((prev) => (prev.includes(ty) ? prev.filter((x) => x !== ty) : TYPES.filter((x) => x === ty || prev.includes(x))))}
                data-testid={`track-slack-dm-type-${ty}`}
              />
              <span>{t(`slackDm.types.${ty}`)}</span>
            </label>
          ))}
        </fieldset>
      </FormSection>
    </div>
  );
}
