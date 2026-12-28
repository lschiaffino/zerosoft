'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import { registerAppServiceWorker } from '@/lib/sw-client';

const TYPES = ['assigned', 'mentions', 'comments', 'status', 'reminders'] as const;
type PushType = (typeof TYPES)[number];

interface PushState {
  available: boolean;
  publicKey: string | null;
  enabled: boolean;
  types: PushType[];
  /** Navegadores suscriptos de la persona (en todos sus workspaces). */
  devices: number;
}

const API = '/api/track/notify-prefs/push';

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** ¿Este navegador ya tiene la suscripción push de la suite? */
async function thisBrowserSubscribed(): Promise<boolean> {
  if (!pushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration('/').catch(() => undefined);
  return Boolean(reg && (await reg.pushManager.getSubscription().catch(() => null)));
}

/** La suscripción push de este navegador (la de toda la suite: Lines, Talk, Inbox y Track), pidiendo el permiso. */
async function subscribeThisBrowser(publicKey: string): Promise<PushSubscriptionJSON | 'denied' | null> {
  if (!pushSupported()) return null;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  const reg = (await navigator.serviceWorker.getRegistration('/')) ?? (await registerAppServiceWorker({ force: true }));
  if (!reg) return null;
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  return sub.toJSON();
}

/**
 * Avisos push de Track (como los de Linear en el escritorio y el teléfono):
 * la persona los prende, este navegador se suscribe (pide el permiso) y elige
 * qué tipos de aviso le llegan. Van a todos sus navegadores suscriptos, también
 * a la app instalada en el teléfono. Si este navegador todavía no recibe, un
 * botón lo suma. Sin push en el servidor, queda explicado y apagado. Es por
 * persona (lib/track-push.ts).
 */
export default function PushSettings({ locale }: { locale: string }) {
  const t = useTranslations('track');
  const [state, setState] = useState<PushState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [types, setTypes] = useState<PushType[]>([]);
  const [here, setHere] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const apply = (s: PushState) => {
    setState(s);
    setEnabled(s.enabled);
    setTypes(s.types);
  };

  useEffect(() => {
    let alive = true;
    void fetch(API)
      .then((res) => (res.ok ? (res.json() as Promise<PushState>) : null))
      .then((data) => {
        if (!alive) return;
        if (data) apply(data);
        else setLoadFailed(true);
      })
      .catch(() => alive && setLoadFailed(true));
    void thisBrowserSubscribed().then((v) => alive && setHere(v));
    return () => {
      alive = false;
    };
  }, []);

  const lang = ['en', 'es', 'pt'].includes(locale) ? locale : 'en';

  async function put(body: Record<string, unknown>): Promise<string | void> {
    const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    if (!res?.ok) return t('pushNotify.error');
    apply((await res.json()) as PushState);
  }

  /** Suscribe este navegador; devuelve el error a mostrar o la suscripción. */
  async function subscribe(): Promise<{ error: string } | { subscription: PushSubscriptionJSON }> {
    const sub = state?.publicKey ? await subscribeThisBrowser(state.publicKey).catch(() => null) : null;
    if (sub === 'denied') return { error: t('pushNotify.denied') };
    if (!sub) return { error: t('pushNotify.unsupported') };
    return { subscription: sub };
  }

  async function save(): Promise<string | void> {
    if (!state) return;
    let subscription: PushSubscriptionJSON | undefined;
    // Al prender sin que este navegador reciba, se lo suscribe (pide el permiso).
    if (enabled && !here) {
      const r = await subscribe();
      if ('error' in r) {
        // Sin otro navegador suscripto no se puede prender.
        if (state.devices === 0) return r.error;
      } else subscription = r.subscription;
    }
    const err = await put({ enabled, ...(types.length ? { types } : {}), locale: lang, ...(subscription ? { subscription } : {}) });
    if (err) return err;
    if (subscription) setHere(true);
  }

  async function addThisBrowser() {
    setBusy(true);
    const r = await subscribe();
    if ('error' in r) {
      setBusy(false);
      setProblem(r.error);
      return;
    }
    const err = await put({ subscription: r.subscription });
    setBusy(false);
    setProblem(err ?? null);
    if (!err) setHere(true);
  }

  const title = t('pushNotify.title');
  const help = t('pushNotify.help');

  if (!state) {
    return (
      <div data-testid="track-push" data-state={loadFailed ? 'error' : 'loading'}>
        <FormSection setting="track-push-notifications" title={title} description={help}>
          <p className="ui-help" role={loadFailed ? 'alert' : 'status'} aria-busy={!loadFailed || undefined}>
            {loadFailed ? t('pushNotify.loadError') : ' '}
          </p>
        </FormSection>
      </div>
    );
  }

  if (!state.available) {
    return (
      <div data-testid="track-push" data-state="unavailable">
        <FormSection setting="track-push-notifications" title={title} description={help}>
          <p className="ui-help" data-testid="track-push-unavailable">
            {t('pushNotify.serverOff')}
          </p>
        </FormSection>
      </div>
    );
  }

  const noTypes = enabled && types.length === 0;
  const status = state.enabled ? (here ? t('pushNotify.thisBrowser', { count: state.devices }) : t('pushNotify.otherBrowsers', { count: state.devices })) : null;
  return (
    <div className="track-push" data-testid="track-push" data-state={state.enabled ? 'on' : 'off'} data-here={here ? '1' : '0'}>
      <FormSection
        setting="track-push-notifications"
        title={title}
        description={help}
        onSubmit={() => save()}
        disabled={busy || noTypes}
        note={problem ?? (noTypes ? t('pushNotify.noTypes') : undefined)}
      >
        {status && (
          <div className="track-slackdm-linked">
            <p data-testid="track-push-status">{status}</p>
            {!here && pushSupported() && (
              <button type="button" className="btn" onClick={() => void addThisBrowser()} disabled={busy} data-testid="track-push-add-browser">
                {t('pushNotify.addBrowser')}
              </button>
            )}
          </div>
        )}
        <label className="ui-switch track-slackdm-row">
          <input type="checkbox" role="switch" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} data-testid="track-push-enabled" />
          <span>{t('pushNotify.enabled')}</span>
        </label>
        <fieldset className="track-slackdm-types" disabled={!enabled} data-testid="track-push-types">
          <legend className="label">{t('pushNotify.typesLabel')}</legend>
          {TYPES.map((ty) => (
            <label key={ty} className="ui-check track-slackdm-row">
              <input
                type="checkbox"
                checked={types.includes(ty)}
                onChange={() => setTypes((prev) => (prev.includes(ty) ? prev.filter((x) => x !== ty) : TYPES.filter((x) => x === ty || prev.includes(x))))}
                data-testid={`track-push-type-${ty}`}
              />
              <span>{t(`slackDm.types.${ty}`)}</span>
            </label>
          ))}
        </fieldset>
        <p className="ui-help">{t('pushNotify.phoneHint')}</p>
      </FormSection>
    </div>
  );
}
