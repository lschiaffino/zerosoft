'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import { ADMIN_ONLY_EVENTS, CRM_NOTIFY_CHANNELS, CRM_NOTIFY_EVENTS, type CrmNotifyPrefs } from '@/lib/crm-notify-prefs-shared';

/**
 * Ajustes del CRM › Avisos: por evento (te asignaron un registro, te
 * mencionaron, vence una tarea…) si te llega a la bandeja de avisos y si te
 * llega por email. Son de cada persona; se guardan con /api/crm/notify-prefs.
 * Los eventos solo de admins (calidad de datos) no se le muestran al resto.
 */
export default function NotifyPrefsPanel({ initial, admin = false }: { initial: CrmNotifyPrefs; admin?: boolean }) {
  const t = useTranslations('crm');
  const [prefs, setPrefs] = useState<CrmNotifyPrefs>(initial);

  async function save(): Promise<string | void> {
    const res = await fetch('/api/crm/notify-prefs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(prefs),
    }).catch(() => null);
    if (!res?.ok) return t('notifyPrefs.error');
    const data = (await res.json().catch(() => null)) as { prefs?: CrmNotifyPrefs } | null;
    if (data?.prefs) setPrefs(data.prefs);
  }

  return (
    <FormSection
      setting="crm-notifications"
      title={t('notifyPrefs.title')}
      description={t('notifyPrefs.desc')}
      note={t('notifyPrefs.note')}
      onSubmit={() => save()}
    >
      <div className="table-wrap" data-testid="crm-notify-prefs">
        <table className="table crm-notify-prefs">
          <thead>
            <tr>
              <th scope="col">{t('notifyPrefs.event')}</th>
              {CRM_NOTIFY_CHANNELS.map((c) => (
                <th scope="col" key={c} className="crm-notify-prefs-channel">
                  {t(`notifyPrefs.channels.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CRM_NOTIFY_EVENTS.filter((e) => admin || !ADMIN_ONLY_EVENTS.has(e)).map((e) => (
              <tr key={e} data-event={e}>
                <th scope="row">{t(`notifyPrefs.events.${e}`)}</th>
                {CRM_NOTIFY_CHANNELS.map((c) => (
                  <td key={c} className="crm-notify-prefs-channel">
                    {/* El label hace de área táctil de 40px alrededor del checkbox. */}
                    <label className="crm-notify-prefs-hit">
                      <input
                        type="checkbox"
                        checked={prefs[e][c]}
                        aria-label={`${t(`notifyPrefs.events.${e}`)}: ${t(`notifyPrefs.channels.${c}`)}`}
                        data-testid={`crm-notify-${e}-${c}`}
                        onChange={(ev) => {
                          const on = ev.target.checked;
                          setPrefs((p) => ({ ...p, [e]: { ...p[e], [c]: on } }));
                        }}
                      />
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </FormSection>
  );
}
