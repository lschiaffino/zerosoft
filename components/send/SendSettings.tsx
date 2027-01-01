'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import type { ContactCard } from '@/lib/send/contact-card';
import type { SendBranding, SendLinkDefaults } from '@/lib/send/core';
import { api, useErrorText, useToast } from './ui';

/** Ajustes de Send: la marca y los valores de los links nuevos (solo admins), y la tarjeta de contacto de cada persona. */
export default function SendSettings({ initial, initialDefaults, admin, initialCard }: { initial: SendBranding; initialDefaults: SendLinkDefaults; admin: boolean; initialCard: ContactCard }) {
  const t = useTranslations('send.settings');
  const errorText = useErrorText();
  const [toasts, toast] = useToast();
  const [v, setV] = useState(initial);
  const [defaults, setDefaults] = useState(initialDefaults);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof SendBranding) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await api<{ branding: SendBranding; defaults: SendLinkDefaults }>('/api/send/settings', { method: 'PUT', json: { ...v, defaultWatermark: defaults.watermark } });
    setBusy(false);
    if (!r.ok) return toast(errorText(r.data.error), 'bad');
    setV(r.data.branding);
    setDefaults(r.data.defaults);
    toast(t('saved'));
  };

  return (
    <div className="app-page ui-page sd-page sd-narrow">
      {toasts}
      <PageHeader title={t('title')} description={t('desc')} />
      <form className="sd-form" onSubmit={submit}>
        <fieldset className="sd-fieldset sd-plain" disabled={!admin}>
          <div className="sd-field">
            <label htmlFor="ss-name">{t('brandName')}</label>
            <input id="ss-name" className="input" value={v.brandName} maxLength={80} onChange={set('brandName')} data-testid="send-brand-name" />
          </div>
          <div className="sd-field">
            <label htmlFor="ss-logo">{t('logoUrl')}</label>
            <input id="ss-logo" className="input" type="url" value={v.logoUrl} maxLength={500} onChange={set('logoUrl')} placeholder="https://acme.com/logo.png" />
            <p className="sd-help">{t('logoHelp')}</p>
          </div>
          <div className="sd-field">
            <label htmlFor="ss-color">{t('color')}</label>
            <div className="sd-color">
              <input id="ss-color" type="color" value={v.brandColor || '#0b7285'} onChange={set('brandColor')} data-testid="send-brand-color" />
              <span className="num">{v.brandColor || t('colorNone')}</span>
            </div>
            <p className="sd-help">{t('colorHelp')}</p>
          </div>
          <div className="sd-field">
            <label htmlFor="ss-site">{t('siteUrl')}</label>
            <input id="ss-site" className="input" type="url" value={v.siteUrl} maxLength={500} onChange={set('siteUrl')} placeholder="https://acme.com" />
          </div>
        </fieldset>
        <fieldset className="sd-fieldset" disabled={!admin}>
          <legend>{t('newLinksTitle')}</legend>
          <label className="sd-check">
            <input type="checkbox" checked={defaults.watermark} onChange={(e) => setDefaults((d) => ({ ...d, watermark: e.target.checked }))} data-testid="send-default-watermark" />
            <span>
              {t('defaultWatermark')}
              <small>{t('defaultWatermarkHelp')}</small>
            </span>
          </label>
        </fieldset>
        {admin ? (
          <div className="sd-actions">
            <button type="submit" className="btn btn-primary" disabled={busy} data-testid="send-brand-save">
              {t('save')}
            </button>
          </div>
        ) : (
          <p className="sd-help">{t('adminsOnly')}</p>
        )}
      </form>
      <ContactCardForm initial={initialCard} toast={toast} />
    </div>
  );
}

/** La tarjeta de contacto de quien mira: cada persona cambia solo la suya. */
function ContactCardForm({ initial, toast }: { initial: ContactCard; toast: (msg: string, tone?: 'ok' | 'bad') => void }) {
  const t = useTranslations('send.settings');
  const errorText = useErrorText();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setText = (k: 'tagline' | 'phone' | 'linkedinUrl') => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api<{ card: ContactCard }>('/api/send/settings/contact', { method: 'PUT', json: v });
    setBusy(false);
    if (!r.ok) return setError(errorText(r.data.error));
    setV(r.data.card);
    toast(t('saved'));
  };

  return (
    <form className="sd-form sd-contact-form" onSubmit={submit} data-testid="send-contact-form" aria-labelledby="ss-card-title">
      <div className="sd-contact-intro">
        <h2 id="ss-card-title">{t('cardTitle')}</h2>
        <p className="sd-help">{t('cardDesc')}</p>
      </div>
      <label className="sd-check">
        <input type="checkbox" checked={v.enabled} onChange={(e) => setV((x) => ({ ...x, enabled: e.target.checked }))} data-testid="send-contact-enabled" />
        <span>
          {t('cardEnabled')}
          <small>{t('cardEnabledHelp')}</small>
        </span>
      </label>
      <fieldset className="sd-fieldset sd-plain" disabled={!v.enabled}>
        <div className="sd-field">
          <label htmlFor="ss-tagline">{t('cardTagline')}</label>
          <input id="ss-tagline" className="input" value={v.tagline} maxLength={80} onChange={setText('tagline')} placeholder={t('cardTaglinePlaceholder')} data-testid="send-contact-tagline" />
        </div>
        <div className="sd-field">
          <label htmlFor="ss-phone">{t('cardPhone')}</label>
          <input id="ss-phone" className="input" type="tel" inputMode="tel" autoComplete="tel" value={v.phone} maxLength={30} onChange={setText('phone')} placeholder="+1 415 555 0100" data-testid="send-contact-phone" />
        </div>
        <div className="sd-field">
          <label htmlFor="ss-linkedin">{t('cardLinkedin')}</label>
          <input id="ss-linkedin" className="input" type="text" inputMode="url" value={v.linkedinUrl} maxLength={300} onChange={setText('linkedinUrl')} placeholder="linkedin.com/in/your-name" data-testid="send-contact-linkedin" />
        </div>
        <label className="sd-check">
          <input type="checkbox" checked={v.showEmail} onChange={(e) => setV((x) => ({ ...x, showEmail: e.target.checked }))} data-testid="send-contact-show-email" />
          <span>{t('cardShowEmail')}</span>
        </label>
      </fieldset>
      {error && (
        <p className="sd-error" role="alert" data-testid="send-contact-error">
          {error}
        </p>
      )}
      <div className="sd-actions">
        <button type="submit" className="btn btn-primary" disabled={busy} data-testid="send-contact-save">
          {t('save')}
        </button>
      </div>
    </form>
  );
}
