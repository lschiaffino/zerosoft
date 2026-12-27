'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { InboxAccountDto } from '@/lib/inbox/types';
import { awayDayLabel } from '@/lib/inbox/away-rules';
import { api, notifyInboxChanged } from './api';

/**
 * La respuesta automática de ausencia contestando (lib/inbox/away.ts): aviso arriba de la lista, como Gmail, con
 * Apagar y el link a Ajustes para cambiarla. Uno por cuenta (con la dirección si hay más de una cuenta de correo).
 */
export default function AwayBanner({ accounts, onChanged }: { accounts: InboxAccountDto[]; onChanged: () => void }) {
  const t = useTranslations('inbox.list');
  const te = useTranslations('inbox.errors');
  const locale = useLocale();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  // La fecha va en la zona del navegador: se muestra después de montar (sin diferencias con lo del servidor).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const mail = accounts.filter((a) => a.kind === 'gmail');
  const active = mail.filter((a) => a.away?.active);
  if (!mounted || !active.length) return null;
  const turnOff = async (a: InboxAccountDto) => {
    if (!a.away) return;
    setBusy(a.id);
    setErr('');
    const r = await api('/api/inbox/accounts', { method: 'PATCH', json: { id: a.id, away: { on: false, text: a.away.text, from: a.away.from, until: a.away.until } } });
    setBusy('');
    if (!r.ok) {
      setErr(te('generic'));
      return;
    }
    onChanged();
    notifyInboxChanged();
  };
  return (
    <>
      {active.map((a) => {
        const until = a.away?.until ? awayDayLabel(a.away.until, locale, true) : '';
        const label = mail.length > 1 ? (until ? t('awayOnUntilAccount', { address: a.address, when: until }) : t('awayOnAccount', { address: a.address })) : until ? t('awayOnUntil', { when: until }) : t('awayOn');
        return (
          <div key={a.id} className="wa-import wa-dropped ib-away-banner" role="status" data-testid="inbox-away-banner" data-account={a.id}>
            <span className="ib-away-banner-text">{label}</span>
            <span className="ib-row ib-away-banner-actions">
              <Link href="/app/inbox/settings#accounts" prefetch={false} className="btn btn-ghost btn-sm" data-testid="inbox-away-edit">
                {t('awayEdit')}
              </Link>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy === a.id} onClick={() => void turnOff(a)} data-testid="inbox-away-off">
                {t('awayOff')}
              </button>
            </span>
          </div>
        );
      })}
      {err && (
        <p className="ui-error ib-away-banner-error" role="alert">
          {err}
        </p>
      )}
    </>
  );
}
