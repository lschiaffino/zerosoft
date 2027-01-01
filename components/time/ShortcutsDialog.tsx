'use client';

import { useTranslations } from 'next-intl';
import { SHEET_SHORTCUT_GROUPS } from '@/lib/time/types';
import { TimeDialog } from './ui';

/** Lista de atajos de la hoja de horas (tecla ?), como la de Harvest. */
export default function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('time.shortcuts');
  return (
    <TimeDialog open={open} title={t('title')} onClose={onClose} testId="time-shortcuts">
      <div className="ui-modal-body">
        {SHEET_SHORTCUT_GROUPS.map((g) => (
          <section key={g.id} className="tm-keys-group" data-testid={`time-shortcuts-${g.id}`}>
            <h3 className="tm-keys-label">{t(`groups.${g.id}`)}</h3>
            <dl className="tm-keys-list">
              {g.items.map((it) => (
                <div key={it.id} className="tm-keys-row" data-testid={`time-shortcut-${it.id}`}>
                  <dt>{t(`items.${it.id}`)}</dt>
                  <dd>
                    {it.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="ui-modal-foot tm-dialog-foot">
        <span className="tm-spacer" />
        <button type="button" className="btn btn-secondary" onClick={onClose} autoFocus data-testid="time-shortcuts-close">
          {t('close')}
        </button>
      </div>
    </TimeDialog>
  );
}
