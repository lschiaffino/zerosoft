'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import EmptyState from '@/components/ui/EmptyState';
import type { Balance } from '@/lib/people-time';
import type { Policy } from '@/lib/people-timeoff';
import { api, Dialog, Field, useDay, useErrorText } from './people-ui';
import { BalanceCards } from './ProfileSections';

const DAY = 86_400_000;
const isoIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

/** Fecha por defecto: el último día del año, o dentro de un mes si ya es diciembre avanzado. */
function defaultDate(): string {
  const year = new Date().getUTCFullYear();
  const end = `${year}-12-31`;
  return end >= isoIn(14) ? end : isoIn(30);
}

/**
 * Calculador de saldo futuro: elegís una fecha y muestra lo disponible ese día
 * por política, con lo devengado hasta entonces y lo aprobado que empieza antes.
 */
export default function FutureBalance({ employeeId, buttonClass = 'btn btn-sm btn-secondary' }: { employeeId: string; buttonClass?: string }) {
  const t = useTranslations('people');
  const errText = useErrorText();
  const day = useDay();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ asOf: string; balances: Array<{ policy: Policy; balance: Balance }> } | null>(null);

  const show = () => {
    setDate(defaultDate());
    setResult(null);
    setError('');
    setOpen(true);
  };
  const calculate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await api<{ asOf: string; balances: Array<{ policy: Policy; balance: Balance }> }>(
      `/api/people/employees/${encodeURIComponent(employeeId)}/balances?asOf=${encodeURIComponent(date)}`,
    );
    setBusy(false);
    if (!res.ok) {
      setResult(null);
      setError(errText(res.data.error));
      return;
    }
    setResult(res.data);
  };

  return (
    <>
      <button type="button" className={buttonClass} onClick={show} data-testid="people-forecast-open">
        {t('timeoff.forecast.open')}
      </button>
      <Dialog open={open} title={t('timeoff.forecast.title')} onClose={() => setOpen(false)} wide>
        <form onSubmit={calculate}>
          <div className="ui-modal-body ui-fields">
            <Field label={t('timeoff.forecast.date')} htmlFor="fb-date" hint={t('timeoff.forecast.hint')}>
              <input
                id="fb-date"
                type="date"
                className="input"
                value={date}
                min={isoIn(1)}
                max={isoIn(730)}
                required
                autoFocus
                onChange={(e) => {
                  setDate(e.target.value);
                  setResult(null);
                }}
                data-testid="people-forecast-date"
              />
            </Field>
            {error && (
              <p className="ppl-error" role="alert">
                {error}
              </p>
            )}
            <div aria-live="polite">
              {result && (
                <div className="ppl-forecast" data-testid="people-forecast">
                  <h3 className="ppl-subtitle">{t('timeoff.forecast.on', { date: day(result.asOf) })}</h3>
                  {result.balances.length ? <BalanceCards balances={result.balances} /> : <EmptyState compact quiet body={t('timeoff.forecast.none')} />}
                </div>
              )}
            </div>
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !date} data-testid="people-forecast-submit">
              {t('timeoff.forecast.calculate')}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
