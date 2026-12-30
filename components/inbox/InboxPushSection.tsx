'use client';

import CueSoundToggle from '@/components/groups/wa/CueSoundToggle';
import PushPreviewsToggle from '@/components/groups/wa/PushPreviewsToggle';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { registerAppServiceWorker } from '@/lib/sw-client';
import { api } from './api';

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

interface PushState {
  on: boolean;
  publicKey: string | null;
  devices: number;
}

/** La suscripción push de este navegador (la de toda la suite: Lines, Talk e Inbox), o null si no puede. */
async function browserSubscription(publicKey: string): Promise<PushSubscriptionJSON | 'denied' | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return null;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  const reg = (await navigator.serviceWorker.getRegistration('/')) ?? (await registerAppServiceWorker({ force: true }));
  if (!reg) return null;
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  return sub.toJSON();
}

/**
 * Ajustes › Avisos: prende los avisos de los mensajes nuevos de WhatsApp en este navegador (y en los que la persona
 * ya tenga suscriptos), como las notificaciones de WhatsApp. Los chats silenciados no avisan (lib/inbox/push.ts).
 */
export default function InboxPushSection() {
  const t = useTranslations('inbox.settings.push');
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);

  useEffect(() => {
    void api<PushState>('/api/inbox/push').then((r) => r.ok && setState(r.data));
  }, []);

  const toggle = async (on: boolean) => {
    if (!state) return;
    setBusy(true);
    setNote(null);
    let subscription: PushSubscriptionJSON | undefined;
    if (on) {
      const sub = state.publicKey ? await browserSubscription(state.publicKey).catch(() => null) : null;
      if (sub === 'denied' || sub === null) {
        setBusy(false);
        setNote({ bad: true, text: t(sub === 'denied' ? 'denied' : 'unsupported') });
        return;
      }
      subscription = sub;
    }
    const r = await api<{ on: boolean; devices: number }>('/api/inbox/push', { method: 'PUT', json: { on, ...(subscription ? { subscription } : {}) } });
    setBusy(false);
    if (!r.ok) return setNote({ bad: true, text: t('failed') });
    setState({ ...state, on: r.data.on, devices: r.data.devices });
    setNote({ bad: false, text: t(r.data.on ? 'onNote' : 'offNote') });
  };

  if (!state) return null;
  return (
    <section className="ib-section" id="notifications" aria-labelledby="ib-push-h" data-setting="inbox-notifications" data-testid="inbox-push">
      <h2 className="ib-h2" id="ib-push-h">
        {t('title')}
      </h2>
      <div className="ib-card">
        <label className="ib-row">
          <span className="ui-switch">
            <input type="checkbox" role="switch" checked={state.on} disabled={busy || (!state.publicKey && !state.on)} onChange={(e) => void toggle(e.target.checked)} data-testid="inbox-push-toggle" />
          </span>
          <span>{t('label')}</span>
        </label>
        <p className="ib-help">{state.publicKey ? t('help') : t('serverOff')}</p>
        <CueSoundToggle variant="inbox" label={t('soundLabel')} help={t('soundHelp')} />
        <PushPreviewsToggle variant="inbox" label={t('previewsLabel')} help={t('previewsHelp')} hidden={t('previewsHidden')} />
        {note && (
          <p className={note.bad ? 'ui-error' : 'ib-help'} role={note.bad ? 'alert' : 'status'} data-testid="inbox-push-note">
            {note.text}
          </p>
        )}
      </div>
    </section>
  );
}
