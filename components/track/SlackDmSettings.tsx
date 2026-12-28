'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';

const TYPES = ['assigned', 'mentions', 'comments', 'status', 'reminders'] as const;
type DmType = (typeof TYPES)[number];

interface DmState {
  available: boolean;
  reason: 'not_configured' | 'not_connected' | 'guest' | 'no_access' | null;
  /** El nombre del Slack conectado, tal como lo dio Slack. */
  teamName: string | null;
  email: string | null;
  link: { handle: string } | null;
  pending: { handle: string } | null;
  /** Un vínculo de antes de la confirmación: en pausa hasta que lo confirme. */
  reconfirm: { handle: string } | null;
  enabled: boolean;
  types: DmType[];
}

const API = '/api/track/notify-prefs/slack';
/** El link del DM de confirmación trae el token en el fragmento: #slack-confirm=<token> (lib/track-slack-dm). */
const CONFIRM_RE = /(?:^#|&)slack-confirm=([A-Za-z0-9_-]{43})(?:&|$)/;
/** Mientras espera la confirmación, se vuelve a mirar cada tanto (y al volver a la pestaña). */
const POLL_MS = 4_000;
const POLL_FOR_MS = 10 * 60_000;

/**
 * Avisos de Track por DM de Slack (como Linear): la persona prende los
 * mensajes, se la busca en el Slack del workspace por su email y esa cuenta
 * recibe un DM con un link a esta página. Al abrirlo con su sesión, la
 * persona confirma que es su cuenta (el token sale de la barra apenas se lee)
 * y después elige qué tipos de aviso le llegan. Mientras no confirma: a qué
 * cuenta se le escribió, mandar de nuevo o cancelar. Al confirmar se ven por
 * separado el workspace de Slack (el nombre que dio Slack, que la cuenta no
 * elige) y la cuenta. Un vínculo de antes de que existiera la confirmación
 * queda en pausa: "Confirmá tu cuenta de Slack" arranca el mismo pedido. Sin
 * Slack conectado al workspace, queda explicado y apagado. Es por persona.
 */
export default function SlackDmSettings({ locale }: { locale: string }) {
  const t = useTranslations('track');
  const [state, setState] = useState<DmState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [types, setTypes] = useState<DmType[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmToken, setConfirmToken] = useState<string | null>(null);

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

  // El link del DM: se lee el token del fragmento y se saca de la barra y del historial enseguida.
  useEffect(() => {
    const read = () => {
      const hash = window.location.hash;
      if (!hash.includes('slack-confirm=')) return;
      // Se saca en el próximo tick: al cargar la página, Next engancha history.replaceState en un efecto que corre
      // después de este. Con estado null, el suyo conserva su estado del historial (Atrás sigue andando) y actualiza su
      // propia URL, así un refresh no vuelve a poner el token en la barra.
      window.setTimeout(() => {
        if (window.location.hash.includes('slack-confirm=')) window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }, 0);
      const m = CONFIRM_RE.exec(hash);
      if (m) setConfirmToken(m[1]);
      else setProblem(t('slackDm.confirmInvalid'));
      document.querySelector('[data-testid="track-slack-dm"]')?.scrollIntoView({ block: 'center' });
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [t]);

  // Un link que ya no corresponde (vencido, de otra cuenta u otro workspace): se avisa y no se ofrece confirmar.
  useEffect(() => {
    if (!confirmToken || !state) return;
    if (state.available && state.pending) return;
    setConfirmToken(null);
    if (!state.link) setProblem(t('slackDm.confirmInvalid'));
  }, [confirmToken, state, t]);

  // Esperando la confirmación (puede llegar desde otra pestaña): cuando confirma, la sección pasa sola a la cuenta vinculada.
  const waiting = state?.available && !state.link ? (state.pending?.handle ?? null) : null;
  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    const until = Date.now() + POLL_FOR_MS;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      void fetch(API)
        .then((res) => (res.ok ? (res.json() as Promise<DmState>) : null))
        .then((data) => {
          if (alive && data) apply(data);
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(() => {
      if (Date.now() > until) window.clearInterval(timer);
      else check();
    }, POLL_MS);
    window.addEventListener('focus', check);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [waiting]);

  async function connect(again = false) {
    setBusy(true);
    setProblem(null);
    setNote(null);
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: ['en', 'es', 'pt'].includes(locale) ? locale : 'en' }),
    }).catch(() => null);
    const data = res ? ((await res.json().catch(() => null)) as (DmState & { error?: string; state?: DmState }) | null) : null;
    setBusy(false);
    if (res?.ok && data) {
      apply(data);
      if (again && data.pending) setNote(t('slackDm.resent'));
      return;
    }
    if (data?.state) apply(data.state);
    setProblem(
      data?.error === 'no_match' && data.state
        ? t('slackDm.noMatch', { team: data.state.teamName ?? '', email: data.state.email ?? '' })
        : res?.status === 429
          ? t('slackDm.rateLimited')
          : t('slackDm.error'),
    );
  }

  async function confirm() {
    if (!confirmToken) return;
    setBusy(true);
    setProblem(null);
    setNote(null);
    const res = await fetch(`${API}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: confirmToken, locale: ['en', 'es', 'pt'].includes(locale) ? locale : 'en' }),
    }).catch(() => null);
    const data = res ? ((await res.json().catch(() => null)) as (DmState & { error?: string; state?: DmState }) | null) : null;
    setBusy(false);
    setConfirmToken(null);
    if (res?.ok && data) {
      apply(data);
      setNote(t('slackDm.confirmedNote'));
      return;
    }
    if (data?.state) apply(data.state);
    setProblem(res?.status === 404 ? t('slackDm.confirmInvalid') : res?.status === 429 ? t('slackDm.rateLimited') : t('slackDm.error'));
  }

  /** Sin `pendingOnly` desvincula; con él, solo cancela el pedido sin confirmar. */
  async function disconnect(pendingOnly = false) {
    setBusy(true);
    setProblem(null);
    setNote(null);
    setConfirmToken(null);
    const res = await fetch(pendingOnly ? `${API}?pending=1` : API, { method: 'DELETE' }).catch(() => null);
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

  if (confirmToken && state.pending) {
    return (
      <div data-testid="track-slack-dm" data-state="confirm">
        <FormSection
          setting="track-slack-notifications"
          title={title}
          description={help}
          footer={
            <>
              <span className="ui-section-note" role={problem ? 'alert' : undefined} data-tone={problem ? 'error' : undefined} data-testid="track-slack-dm-problem">
                {problem ?? ''}
              </span>
              <span className="track-slackdm-actions">
                <button type="button" className="btn" onClick={() => void disconnect(true)} disabled={busy} data-testid="track-slack-dm-not-me">
                  {t('slackDm.notMe')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void confirm()}
                  disabled={busy}
                  aria-busy={busy || undefined}
                  data-testid="track-slack-dm-confirm"
                >
                  {t('slackDm.confirm')}
                </button>
              </span>
            </>
          }
        >
          <div className="track-slackdm-pending">
            <p data-testid="track-slack-dm-confirm-who">{t('slackDm.confirmQuestion')}</p>
            <dl className="track-slackdm-facts">
              <div>
                <dt>{t('slackDm.slackWorkspace')}</dt>
                <dd data-testid="track-slack-dm-confirm-team">{state.teamName ?? ''}</dd>
              </div>
              <div>
                <dt>{t('slackDm.slackAccount')}</dt>
                <dd data-testid="track-slack-dm-confirm-handle">@{state.pending.handle}</dd>
              </div>
            </dl>
            <p className="ui-help">{t('slackDm.confirmHelp')}</p>
          </div>
        </FormSection>
      </div>
    );
  }

  if (!state.link && state.pending) {
    return (
      <div data-testid="track-slack-dm" data-state="pending">
        <FormSection
          setting="track-slack-notifications"
          title={title}
          description={help}
          footer={
            <>
              <span
                className="ui-section-note"
                role={problem ? 'alert' : 'status'}
                data-tone={problem ? 'error' : note ? 'ok' : undefined}
                data-testid="track-slack-dm-problem"
              >
                {problem ?? note ?? ''}
              </span>
              <span className="track-slackdm-actions">
                <button type="button" className="btn" onClick={() => void disconnect(true)} disabled={busy} data-testid="track-slack-dm-cancel">
                  {t('slackDm.cancel')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void connect(true)}
                  disabled={busy}
                  aria-busy={busy || undefined}
                  data-testid="track-slack-dm-resend"
                >
                  {t('slackDm.resend')}
                </button>
              </span>
            </>
          }
        >
          <div className="track-slackdm-pending">
            <p data-testid="track-slack-dm-pending">{t('slackDm.pending', { handle: state.pending.handle, team: state.teamName ?? '' })}</p>
            <p className="ui-help">{t('slackDm.pendingHelp')}</p>
          </div>
        </FormSection>
      </div>
    );
  }

  // Vinculada antes de que existiera la confirmación: en pausa hasta que confirme (el mismo pedido de siempre).
  if (!state.link && state.reconfirm) {
    return (
      <div data-testid="track-slack-dm" data-state="reconfirm">
        <FormSection
          setting="track-slack-notifications"
          title={title}
          description={help}
          footer={
            <>
              <span className="ui-section-note" role={problem ? 'alert' : undefined} data-tone={problem ? 'error' : undefined} data-testid="track-slack-dm-problem">
                {problem ?? ''}
              </span>
              <span className="track-slackdm-actions">
                <button type="button" className="btn" onClick={() => void disconnect()} disabled={busy} data-testid="track-slack-dm-disconnect">
                  {t('slackDm.disconnect')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void connect(false)}
                  disabled={busy}
                  aria-busy={busy || undefined}
                  data-testid="track-slack-dm-reconfirm"
                >
                  {t('slackDm.reconfirm')}
                </button>
              </span>
            </>
          }
        >
          <div className="track-slackdm-pending">
            <p data-testid="track-slack-dm-paused">{t('slackDm.reconfirmPaused', { handle: state.reconfirm.handle, team: state.teamName ?? '' })}</p>
            <p className="ui-help">{t('slackDm.reconfirmHelp', { team: state.teamName ?? '', email: state.email ?? '' })}</p>
          </div>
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
              <button type="button" className="btn btn-primary" onClick={() => void connect(false)} disabled={busy} aria-busy={busy || undefined} data-testid="track-slack-dm-connect">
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
        note={problem ?? (noTypes ? t('slackDm.noTypes') : (note ?? undefined))}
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
        <p className="ui-help" data-testid="track-slack-dm-views-hint">{t('slackDm.viewsHint')}</p>
      </FormSection>
    </div>
  );
}
