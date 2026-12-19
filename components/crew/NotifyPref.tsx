'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { CREW_NOTIFY, type CrewNotify } from '@/lib/crew/types';
import { api, useErrorText } from './ui';

/** Cuándo avisarte que una tarea tuya terminó. Se guarda al elegir (una escritura por cambio). */
export default function NotifyPref({ initial }: { initial: CrewNotify }) {
  const t = useTranslations('crew.notify');
  const errorText = useErrorText();
  const [value, setValue] = useState<CrewNotify>(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);

  const save = async (next: CrewNotify) => {
    const prev = value;
    setValue(next);
    setBusy(true);
    setNote(null);
    const r = await api<{ notify: CrewNotify }>('/api/crew/prefs', { method: 'PUT', json: { notify: next } });
    setBusy(false);
    if (!r.ok) {
      setValue(prev);
      setNote({ bad: true, text: errorText(r.data.error) });
      return;
    }
    setValue(r.data.notify);
    setNote({ bad: false, text: t('saved') });
  };

  return (
    <div className="cw-env-form" data-testid="crew-notify" data-value={value}>
      <label htmlFor="cw-notify" className="cw-env-repo">
        {t('label')}
      </label>
      <select
        id="cw-notify"
        className="select cw-notify-select"
        value={value}
        disabled={busy}
        aria-describedby="cw-notify-help"
        onChange={(e) => void save(e.target.value as CrewNotify)}
        data-testid="crew-notify-select"
      >
        {CREW_NOTIFY.map((v) => (
          <option key={v} value={v}>
            {t(`options.${v}`)}
          </option>
        ))}
      </select>
      <p className="ui-help" id="cw-notify-help">
        {t('help')}
      </p>
      <p className={note?.bad ? 'ui-error' : 'ui-help'} role={note?.bad ? 'alert' : 'status'} data-testid="crew-notify-status">
        {note?.text ?? ''}
      </p>
    </div>
  );
}
