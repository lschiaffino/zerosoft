'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import LocalText from '@/components/ui/LocalText';
import type { SpendDto } from '@/lib/crew/types';
import { api, useAgo, useErrorText } from './ui';

/** Dólares con centavos en el idioma de la UI. */
export function useUsd() {
  const f = useFormatter();
  return (usd: number) => f.number(usd, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Lo que gastaron los agentes del workspace este mes y el tope mensual. Dueñas y admins lo ponen, lo cambian o lo
 * sacan; el resto lo ve. Con el tope alcanzado no arrancan tareas ni seguimientos nuevos.
 */
export default function SpendLimit({ initial, canEdit }: { initial: SpendDto; canEdit: boolean }) {
  const t = useTranslations('crew.spend');
  const errorText = useErrorText();
  const ago = useAgo();
  const usd = useUsd();
  const [spend, setSpend] = useState(initial);
  const [draft, setDraft] = useState(initial.limitUsd === null ? '' : initial.limitUsd.toFixed(2));
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const send = async (limitUsd: string | null) => {
    setBusy(limitUsd === null ? 'remove' : 'save');
    setError('');
    setSaved(false);
    const r = await api<{ spend: SpendDto }>('/api/crew/spend', { method: 'PUT', json: { limitUsd } });
    setBusy(null);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return;
    }
    setSpend(r.data.spend);
    setDraft(r.data.spend.limitUsd === null ? '' : r.data.spend.limitUsd.toFixed(2));
    setSaved(true);
  };

  const limit = spend.limitUsd;
  const pct = limit ? Math.min(100, Math.round((spend.spentUsd / limit) * 100)) : 0;
  const spent = usd(spend.spentUsd);
  const dirty = draft.trim() !== (limit === null ? '' : limit.toFixed(2));

  return (
    <div className="cw-spend" data-testid="crew-spend" data-reached={spend.reached ? 'true' : 'false'} data-limited={limit === null ? 'false' : 'true'}>
      <div className="cw-spend-head">
        <span className="cw-spend-amount num" data-testid="crew-spend-spent">
          {limit === null ? t('spentNoLimit', { spent }) : t('spentOf', { spent, limit: usd(limit) })}
          {spend.estimated ? <span className="ui-help">{` · ${t('estimated')}`}</span> : null}
        </span>
        <span className="ui-help">{t('month')}</span>
      </div>
      {limit !== null ? (
        <div
          className="cw-spend-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-label={t('spentOf', { spent, limit: usd(limit) })}
          data-reached={spend.reached ? 'true' : 'false'}
        >
          <span style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {spend.reached ? (
        <p className="cw-failure cw-spend-reached" role="status" data-testid="crew-spend-reached">
          {canEdit ? t('reached') : t('reachedReadOnly')}
        </p>
      ) : null}
      {limit !== null && spend.updatedAt ? (
        <p className="ui-help cw-spend-meta" data-testid="crew-spend-meta">
          <LocalText>{t('setBy', { when: ago(spend.updatedAt), name: spend.updatedBy || '?' })}</LocalText>
        </p>
      ) : null}
      {canEdit ? (
        <form
          className="cw-env-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && dirty) void send(draft.trim() || null);
          }}
        >
          <label htmlFor="cw-spend-limit" className="cw-env-repo">
            {t('limitLabel')}
          </label>
          <div className="cw-spend-row">
            <span className="cw-spend-currency" aria-hidden="true">
              $
            </span>
            <input
              id="cw-spend-limit"
              className="input cw-spend-input num"
              inputMode="decimal"
              autoComplete="off"
              maxLength={12}
              value={draft}
              placeholder={t('placeholder')}
              onChange={(e) => {
                setDraft(e.target.value);
                setSaved(false);
                setError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && dirty) {
                  e.preventDefault();
                  setDraft(limit === null ? '' : limit.toFixed(2));
                }
              }}
              aria-describedby={error ? 'cw-spend-error' : 'cw-spend-hint'}
              data-testid="crew-spend-input"
            />
          </div>
          <p className="ui-help cw-spend-hint" id="cw-spend-hint">
            {t('hint')}
          </p>
          <div className="cw-env-foot">
            <span className="ui-help" role="status" data-testid="crew-spend-status">
              {saved ? t('saved') : ''}
            </span>
            {limit !== null ? (
              <button type="button" className="btn btn-sm btn-ghost" disabled={!!busy} onClick={() => void send(null)} data-testid="crew-spend-remove">
                {t('remove')}
              </button>
            ) : null}
            <button type="submit" className="btn btn-sm" disabled={!!busy || !dirty} data-testid="crew-spend-save">
              {busy === 'save' ? t('saving') : t('save')}
            </button>
          </div>
          {error ? (
            <p className="ui-error" role="alert" id="cw-spend-error" data-testid="crew-spend-error">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
