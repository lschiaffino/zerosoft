'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { InboxAccountDto } from '@/lib/inbox/types';
import { Close } from '@/components/groups/wa/icons';
import { formatPhone } from './wa/util';
import { WhatsappQrDialog } from './InboxSettings';

const CLOSED_KEY = 'zs:inbox-archive-closed';

function readClosed(): string[] {
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(CLOSED_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(-20) : [];
  } catch {
    return [];
  }
}

/**
 * Un WhatsApp que no puede sincronizar el archivado (archive_sync_error; lib/wa-archive-sync.ts): aviso de un renglón
 * arriba de la lista, donde se trabaja, con una sola acción (volver a vincular, como "Volver a sincronizar" en Ajustes).
 * Se cierra por sesión: en la próxima vuelve a avisar mientras siga roto.
 */
export default function WaArchiveBanner({ accounts, onLinked }: { accounts: InboxAccountDto[]; onLinked: () => void }) {
  const t = useTranslations('inbox.list');
  const tc = useTranslations('inbox.settings.whatsapp');
  const [closed, setClosed] = useState<string[]>([]);
  const [relink, setRelink] = useState<string | null>(null);
  useEffect(() => setClosed(readClosed()), []);
  const broken = accounts.filter((a) => a.kind === 'whatsapp' && a.status === 'connected' && a.archiveSyncBroken);

  const close = (id: string) => {
    const next = [...closed.filter((x) => x !== id), id].slice(-20);
    setClosed(next);
    try {
      window.sessionStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    } catch {
      /* queda cerrado en esta vista */
    }
  };

  const shown = broken.filter((a) => !closed.includes(a.id));
  return (
    <>
      {shown.map((a) => (
        <div key={a.id} className="wa-import is-bad wa-dropped wa-archive-notice" role="status" data-testid="inbox-archive-notice" data-account={a.id}>
          <span>{broken.length > 1 && a.address ? t('waArchiveNumber', { phone: formatPhone(a.address) }) : t('waArchive')}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRelink(a.id)} data-testid="inbox-archive-fix">
            {t('waRelink')}
          </button>
          <button type="button" className="wa-icon-btn wa-import-close" onClick={() => close(a.id)} aria-label={tc('close')} title={tc('close')} data-testid="inbox-archive-close">
            <Close size={16} />
          </button>
        </div>
      ))}
      <WhatsappQrDialog
        key={relink ?? 'none'}
        open={!!relink}
        resync
        accountId={relink ?? undefined}
        onClose={() => {
          setRelink(null);
          onLinked();
        }}
        onLinked={onLinked}
      />
    </>
  );
}
