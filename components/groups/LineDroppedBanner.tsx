'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { api, useErrorText } from './ui';
import { Close } from './wa/icons';
import { useLineLabel } from './useLineLabel';
import type { LineElsewhere } from '@/lib/groups-line-twins';

export interface DroppedLine {
  id: string;
  name: string;
  phone: string;
  status: string;
  qr: boolean;
  /** El número está conectado en otra línea (otro workspace): lib/groups-line-twins.ts. */
  elsewhere?: LineElsewhere;
}

/**
 * Aviso de línea caída arriba de la lista, en dos renglones: qué pasó y la acción en línea con el texto.
 * Si el número está conectado en otra línea, lo dice (el nombre del workspace solo a quien es parte de él) y
 * ofrece traerla acá en vez de escanear el QR.
 */
export default function LineDroppedBanner({
  line,
  onClose,
  onMoved,
  toast,
}: {
  line: DroppedLine;
  onClose: () => void;
  onMoved: () => void;
  toast: (text: string, bad?: boolean) => void;
}) {
  const t = useTranslations('groups');
  const errText = useErrorText();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const lineText = useLineLabel();
  // El nombre de la línea como en el resto de la app (lib/line-label.ts): nombre y últimos dígitos.
  const name = lineText({ name: line.name, phone: line.phone, status: 'connected' }) || t('wa.line');
  const other = line.elsewhere;
  const workspace = other?.personal ? t('wa.personalWorkspace') : (other?.workspace ?? '');
  // El mismo número conectado en otra línea de este workspace: se unen (lib/groups-line-twins.ts mergeLineInto).
  const same = !!other?.sameWorkspace && !!other.line;

  async function move() {
    setBusy(true);
    const res = await api(`/api/groups/numbers/${line.id}/connect`, { body: { action: 'move_here' } });
    setBusy(false);
    setAsking(false);
    if (!res.data) return toast(errText(res.error), true);
    toast(same ? t('wa.merged', { name }) : t('wa.moved', { name }));
    onMoved();
  }

  return (
    <div className="wa-import is-bad wa-dropped" role="alert" data-testid="line-dropped" data-elsewhere={other ? (other.canMove ? 'move' : 'other') : undefined}>
      <p className="wa-dropped-text">
        {same
          ? t('wa.lineSameNumber', { name, line: other?.line ?? '' })
          : other
            ? other.workspace !== null || other.personal
              ? t('wa.lineElsewhere', { name, workspace })
              : t('wa.lineElsewhereHidden', { name })
            : t('wa.lineDropped', { name })}{' '}
        {other?.canMove ? (
          <button type="button" className="wa-dropped-act" onClick={() => setAsking(true)} disabled={busy}>
            {same ? t('wa.mergeLines') : t('wa.moveHere')}
          </button>
        ) : (
          <Link className="wa-dropped-act" href={`/app/lines/settings?tab=numbers&reconnect=${line.id}`}>
            {other ? t('wa.lineOptions') : line.qr ? t('wa.rescan') : t('wa.reconnect')}
          </Link>
        )}
      </p>
      <button type="button" className="wa-icon-btn wa-import-close" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>
        <Close size={14} />
      </button>
      <ConfirmDialog
        open={asking}
        title={same ? t('wa.mergeTitle', { name, line: other?.line ?? '' }) : t('wa.moveTitle', { name })}
        body={same ? t('wa.mergeBody', { name, line: other?.line ?? '' }) : t('wa.moveBody', { workspace })}
        confirmLabel={same ? t('wa.mergeLines') : t('wa.moveHere')}
        cancelLabel={t('common.cancel')}
        busy={busy}
        onConfirm={() => void move()}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
