'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { SubscriptionDto } from '@/lib/inbox/types';
import { api, longWhen } from './api';
import { Modal } from './InboxDialogs';

/**
 * "Administrar suscripciones" (vista Boletines), como en Gmail: quién te manda boletines o correos de listas, cuántos y
 * el último; darse de baja (con una confirmación en la misma fila), bloquear a quien sigue escribiendo después de la
 * baja (sus correos van directo a Hecho) y desbloquear. Esc cierra; lo que cambia se ve sin recargar.
 */
export default function SubscriptionsDialog({ open, connected, onClose, onChanged, onOpenThread }: { open: boolean; connected: boolean; onClose: () => void; onChanged: () => void; onOpenThread: (threadId: string) => void }) {
  const t = useTranslations('inbox.subscriptions');
  const locale = useLocale();
  const [list, setList] = useState<SubscriptionDto[] | null>(null);
  const [error, setError] = useState(false);
  const [confirming, setConfirming] = useState('');
  const [busy, setBusy] = useState('');
  const [rowError, setRowError] = useState<{ handle: string; code: string } | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  // Al pedir la confirmación, el foco pasa al botón que confirma (autoFocus no alcanza adentro del <dialog>).
  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  const load = useCallback(async () => {
    setError(false);
    const r = await api<{ subscriptions: SubscriptionDto[] }>('/api/inbox/subscriptions');
    if (!r.ok) {
      setError(true);
      return;
    }
    setList(r.data.subscriptions);
  }, []);

  useEffect(() => {
    if (!open) return;
    setList(null);
    setConfirming('');
    setRowError(null);
    void load();
  }, [open, load]);

  const patch = (handle: string, change: Partial<SubscriptionDto>) => setList((xs) => (xs ? xs.map((s) => (s.handle === handle ? { ...s, ...change } : s)) : xs));

  const unsubscribe = async (s: SubscriptionDto) => {
    // La página de la baja se abre en el mismo clic (si no, el navegador la bloquea).
    if (s.method === 'link' && s.url) window.open(s.url, '_blank', 'noopener,noreferrer');
    setBusy(s.handle);
    setRowError(null);
    const r = await api<{ at: string }>(`/api/inbox/messages/${encodeURIComponent(s.messageId)}`, { method: 'PATCH', json: { action: 'unsubscribe' } });
    setBusy('');
    setConfirming('');
    if (!r.ok) {
      setRowError({ handle: s.handle, code: r.data.error ?? 'generic' });
      return;
    }
    patch(s.handle, { unsubAt: r.data.at, after: 0 });
    onChanged();
  };

  const block = async (s: SubscriptionDto, on: boolean) => {
    setBusy(s.handle);
    setRowError(null);
    const r = await api('/api/inbox/subscriptions', { method: 'POST', json: { op: on ? 'block' : 'unblock', handle: s.handle } });
    setBusy('');
    if (!r.ok) {
      setRowError({ handle: s.handle, code: r.data.error ?? 'generic' });
      return;
    }
    patch(s.handle, { blocked: on });
    onChanged();
  };

  return (
    <Modal open={open} title={t('title')} onClose={onClose} wide>
      <div className="ui-modal-body ib-subs" data-testid="inbox-subscriptions">
        <p className="ib-help">{t('help')}</p>
        {error ? (
          <div className="ib-subs-state" role="alert">
            <p>{t('error')}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              {t('retry')}
            </button>
          </div>
        ) : list === null ? (
          <p className="ib-subs-state ib-dim" role="status" aria-busy="true">
            {t('loading')}
          </p>
        ) : list.length === 0 ? (
          <p className="ib-subs-state ib-dim" data-testid="inbox-subscriptions-empty">
            {t('empty')}
          </p>
        ) : (
          <ul className="ib-subs-list" aria-label={t('title')}>
            {list.map((s) => {
              const late = !!s.unsubAt && s.after > 0;
              const status = s.blocked ? t('statusBlocked') : late ? t('statusStillWriting', { n: s.after }) : s.unsubAt ? t('statusUnsubscribed', { when: longWhen(s.unsubAt, locale) }) : '';
              return (
                <li key={s.handle} className="ib-subs-row" data-testid="inbox-subscription" data-handle={s.handle} data-blocked={s.blocked ? '1' : '0'} data-unsubscribed={s.unsubAt ? '1' : '0'} data-late={late ? '1' : '0'}>
                  <div className="ib-subs-who">
                    <button type="button" className="ib-subs-name" onClick={() => onOpenThread(s.threadId)} title={t('openThread')}>
                      {s.name}
                    </button>
                    <span className="ib-dim ib-subs-handle" title={s.handle}>
                      {s.handle}
                    </span>
                    <span className="ib-dim ib-subs-meta">
                      {t('count', { n: s.count })} · {t('last', { when: longWhen(s.lastAt, locale) })}
                    </span>
                    {status && (
                      <span className={`ib-subs-status${late && !s.blocked ? ' is-late' : ''}`} data-testid="inbox-subscription-status">
                        {status}
                      </span>
                    )}
                    {rowError?.handle === s.handle && (
                      <span className="ib-subs-error" role="alert">
                        {t(rowError.code === 'not_connected' ? 'errorNotConnected' : rowError.code === 'unsubscribe_failed' ? 'errorFailed' : 'errorAction')}
                      </span>
                    )}
                  </div>
                  <div className="ib-subs-actions">
                    {confirming === s.handle ? (
                      <>
                        <span className="ib-subs-ask">{t('confirmAsk')}</span>
                        <button type="button" className="btn btn-primary btn-sm" ref={confirmRef} disabled={busy === s.handle} onClick={() => void unsubscribe(s)} data-testid="inbox-subscription-confirm">
                          {s.method === 'link' ? t('openPage') : t('confirm')}
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming('')}>
                          {t('cancel')}
                        </button>
                      </>
                    ) : (
                      <>
                        {!s.unsubAt && !s.blocked && s.method && connected && (
                          <button type="button" className="btn btn-secondary btn-sm" disabled={busy === s.handle} onClick={() => setConfirming(s.handle)} data-testid="inbox-subscription-unsubscribe">
                            {t('unsubscribe')}
                          </button>
                        )}
                        {s.blocked ? (
                          <button type="button" className="btn btn-ghost btn-sm" disabled={busy === s.handle} onClick={() => void block(s, false)} data-testid="inbox-subscription-unblock">
                            {t('unblock')}
                          </button>
                        ) : (
                          <button type="button" className={`btn btn-sm ${late ? 'btn-secondary' : 'btn-ghost'}`} disabled={busy === s.handle} onClick={() => void block(s, true)} data-testid="inbox-subscription-block">
                            {t('block')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="ui-modal-foot">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
          {t('close')}
        </button>
      </div>
    </Modal>
  );
}
