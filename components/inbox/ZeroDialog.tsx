'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { InboxView } from '@/lib/inbox/types';
import { ZERO_AGES, type ZeroAge } from '@/lib/inbox/zero-rules';
import { api } from './api';
import { Modal } from './InboxDialogs';

export interface ZeroScope {
  view: InboxView;
  folder?: string;
  account?: string;
}

/**
 * Llegar a cero (Get Me To Zero de Superhuman): elegir desde cuándo (más de un día, una semana, un mes, o todos), ver
 * cuántos chats de esta vista o carpeta serían, y marcarlos Hecho de una vez. Los fijados quedan. El aviso de después
 * deja deshacer (lo arma la bandeja con los ids que devuelve). Esc cierra; Enter en una opción confirma.
 */
export default function ZeroDialog({ open, scope, where, onClose, onDone }: { open: boolean; scope: ZeroScope; where: string; onClose: () => void; onDone: (ids: string[], more: boolean) => void }) {
  const t = useTranslations('inbox.zero');
  const [age, setAge] = useState<ZeroAge>('week');
  // Cuántos serían con la opción elegida: null mientras carga, 'error' si falló.
  const [count, setCount] = useState<{ age: ZeroAge; n: number; more: boolean } | 'error' | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const key = `${scope.view}|${scope.folder ?? ''}|${scope.account ?? ''}`;

  useEffect(() => {
    if (!open) return;
    setAge('week');
    setFailed(false);
  }, [open, key]);

  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    setCount(null);
    void api<{ n: number; more: boolean }>('/api/inbox/threads', {
      method: 'POST',
      json: { zero: age, ...scope, dryRun: true },
    }).then((r) => {
      if (mine !== seq.current) return;
      setCount(r.ok ? { age, n: r.data.n, more: r.data.more } : 'error');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scope es un objeto nuevo en cada render; key lo resume
  }, [open, age, key]);

  const n = count && count !== 'error' && count.age === age ? count.n : null;
  const more = count && count !== 'error' && count.age === age ? count.more : false;

  const confirm = async () => {
    if (busy || !n) return;
    setBusy(true);
    setFailed(false);
    const r = await api<{ changed: string[]; more: boolean }>('/api/inbox/threads', { method: 'POST', json: { zero: age, ...scope } });
    setBusy(false);
    if (!r.ok) {
      setFailed(true);
      return;
    }
    onDone(r.data.changed, r.data.more);
  };

  return (
    <Modal open={open} title={t('title')} onClose={onClose}>
      <form
        data-testid="inbox-zero-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
      >
        <div className="ui-modal-body ib-zero">
          <p className="ib-help">{t('help', { where })}</p>
          <fieldset className="ib-zero-ages">
            <legend className="sr-only">{t('olderThan')}</legend>
            {ZERO_AGES.map((a) => (
              <label key={a} className="ib-zero-age">
                <input type="radio" name="ib-zero-age" value={a} checked={age === a} onChange={() => setAge(a)} data-testid={`inbox-zero-age-${a}`} autoFocus={a === 'week'} />
                <span>{t(`ages.${a}`)}</span>
              </label>
            ))}
          </fieldset>
          <p className="ib-zero-count" role="status" aria-live="polite" aria-busy={n === null && count !== 'error'} data-testid="inbox-zero-count" data-n={n ?? ''}>
            {count === 'error' ? t('countError') : n === null ? t('counting') : n === 0 ? t('none') : more ? t('countMore', { n }) : t('count', { n })}
          </p>
          <p className="ib-help ib-dim">{t('pinnedStay')}</p>
          {failed && (
            <p className="ui-error" role="alert">
              {t('error')}
            </p>
          )}
        </div>
        <div className="ui-modal-foot">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !n} data-testid="inbox-zero-confirm">
            {n ? t('confirm', { n }) : t('confirmNone')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
