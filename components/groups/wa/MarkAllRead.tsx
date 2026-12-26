'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ReadIcon } from './icons';

/**
 * "Marcar todo como leído" de WhatsApp Web, arriba de la pestaña No leídos de Lines e Inbox. `onRun` recorre la
 * lista entera y marca (lib/wa-mark-all-read.ts); el aviso con Deshacer lo da cada app con su propio toast.
 */
export function MarkAllReadBar({ onRun }: { onRun: () => Promise<void> }) {
  const t = useTranslations('inboxWa.markAllRead');
  const [busy, setBusy] = useState(false);
  return (
    <div className="wa-allread" data-testid="mark-all-read-bar">
      <button
        type="button"
        className="btn btn-ghost btn-sm wa-allread-btn"
        disabled={busy}
        aria-busy={busy}
        data-testid="mark-all-read"
        onClick={async () => {
          setBusy(true);
          try {
            await onRun();
          } finally {
            setBusy(false);
          }
        }}
      >
        <ReadIcon size={16} />
        <span>{busy ? t('busy') : t('button')}</span>
      </button>
    </div>
  );
}
