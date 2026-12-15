'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useErrorText } from './dialog-kit';
import { movePersonalLine } from './personalLinesActions';

export interface PersonalLine {
  id: string;
  name: string;
  phone: string;
}

/**
 * Aviso de Ajustes › Números: líneas que la persona dejó en su espacio personal, ahora oculto
 * (lib/personal-space.ts). Solo lo ve ella. Cada una se puede pasar al workspace, con confirmación.
 */
export default function PersonalLinesNotice({ initial, canMove, onMoved }: { initial: PersonalLine[]; canMove: boolean; onMoved: () => void }) {
  const t = useTranslations('groups');
  const errText = useErrorText();
  const [lines, setLines] = useState(initial);
  const [moving, setMoving] = useState<PersonalLine | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!lines.length) return null;
  const label = (l: PersonalLine) => l.name || l.phone || t('lines.personalLineUnnamed');

  async function move() {
    if (!moving || busy) return;
    setBusy(true);
    setError(null);
    const res = await movePersonalLine(moving.id).catch(() => ({ ok: false as const, error: 'failed' }));
    setBusy(false);
    if (!res.ok) {
      setError(errText(res.error) || t('lines.personalMoveError'));
      setMoving(null);
      return;
    }
    setLines((ls) => ls.filter((l) => l.id !== moving.id));
    setMoving(null);
    onMoved();
  }

  return (
    <div className="ui-help gr-lines-stranded" role="note" data-testid="lines-stranded-personal">
      <p className="gr-lines-stranded-text">{t('lines.strandedPersonal', { count: lines.length })}</p>
      {!canMove && <p className="gr-lines-stranded-text">{t('lines.personalMoveNoPermission')}</p>}
      {canMove && (
        <ul className="gr-lines-stranded-list">
          {lines.map((l) => (
            <li key={l.id}>
              <span>{label(l)}</span>
              <button type="button" className="btn btn-sm" onClick={() => setMoving(l)} data-testid="lines-stranded-move">
                {t('lines.personalMove')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={!!moving}
        title={t('lines.personalMoveTitle', { line: moving ? label(moving) : '' })}
        body={t('lines.personalMoveBody')}
        confirmLabel={t('lines.personalMove')}
        cancelLabel={t('common.cancel')}
        busy={busy}
        onConfirm={() => void move()}
        onCancel={() => setMoving(null)}
      />
    </div>
  );
}
