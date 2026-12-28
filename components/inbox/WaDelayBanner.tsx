'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { InboxAccountDto } from '@/lib/inbox/types';
import { Close } from '@/components/groups/wa/icons';
import { formatPhone } from './wa/util';
import { WhatsappQrDialog } from './InboxSettings';

const CLOSED_KEY = 'zs:inbox-delay-closed';

function readClosed(): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(CLOSED_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(-20) : [];
  } catch {
    return [];
  }
}

/**
 * Un WhatsApp que recibe los mensajes en tandas atrasadas y no se curó solo (lib/wa-delivery-delay.ts): aviso arriba
 * de la lista con el botón para volver a vincularlo (cierra la sesión y muestra un QR nuevo, como "Volver a
 * sincronizar" en Ajustes). Se puede cerrar; si el número se recupera y se vuelve a atrasar, avisa de nuevo.
 */
export default function WaDelayBanner({ accounts, onLinked }: { accounts: InboxAccountDto[]; onLinked: () => void }) {
  const t = useTranslations('inbox.list');
  const tc = useTranslations('inbox.settings.whatsapp');
  const [closed, setClosed] = useState<string[]>([]);
  const [relink, setRelink] = useState<string | null>(null);
  const late = accounts.filter((a) => a.kind === 'whatsapp' && a.status === 'connected' && a.deliveryDelay);
  const lateKey = late.map((a) => a.id).join(',');

  useEffect(() => {
    // Un número que ya no está atrasado sale de los cerrados: si se vuelve a atrasar, avisa de nuevo.
    const ids = new Set(lateKey ? lateKey.split(',') : []);
    const next = readClosed().filter((id) => ids.has(id));
    setClosed(next);
    try {
      window.localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    } catch {
      /* vale para esta vista */
    }
  }, [lateKey]);

  const close = (id: string) => {
    const next = [...closed.filter((x) => x !== id), id].slice(-20);
    setClosed(next);
    try {
      window.localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    } catch {
      /* queda cerrado en esta vista */
    }
  };

  const shown = late.filter((a) => !closed.includes(a.id));
  return (
    <>
      {shown.map((a) => (
        <div key={a.id} className="wa-import is-bad wa-dropped" role="alert" data-testid="inbox-delay-banner" data-account={a.id}>
          <span>{late.length > 1 && a.address ? t('waDelayedNumber', { phone: formatPhone(a.address) }) : t('waDelayed')}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRelink(a.id)} data-testid="inbox-delay-relink">
            {t('waRelink')}
          </button>
          <button type="button" className="wa-icon-btn wa-import-close" onClick={() => close(a.id)} aria-label={tc('close')} title={tc('close')}>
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
