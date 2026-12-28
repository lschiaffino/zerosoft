'use client';

import { useTranslations } from 'next-intl';
import { NOTE_SHORTCUTS, keyLabel } from '@/lib/notes-shortcuts';
import { NotesModal } from './NotesModal';

/** Hoja de atajos de Notes (Cmd+/ o ?), como la de Evernote. */
export default function NoteShortcutsDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations('notes.shortcuts');
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  return (
    <NotesModal title={t('title')} onClose={onClose} closeLabel={t('close')} className="note-shortcuts">
      <div data-testid="note-shortcuts">
        {NOTE_SHORTCUTS.map((g) => (
          <section key={g.id} className="note-shortcuts-group" data-testid={`note-shortcuts-${g.id}`}>
            <h3 className="note-shortcuts-label">{t(`groups.${g.id}`)}</h3>
            <dl className="note-shortcuts-list">
              {g.items.map((it) => (
                <div key={it.id} className="note-shortcuts-row" data-testid={`note-shortcut-${it.id}`}>
                  <dt>{t(`items.${it.id}`)}</dt>
                  <dd>
                    {it.keys.map((combo, i) => (
                      <span key={i} className="note-shortcuts-combo">
                        {combo.map((k) => (
                          <kbd key={k}>{keyLabel(k, isMac)}</kbd>
                        ))}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </NotesModal>
  );
}
