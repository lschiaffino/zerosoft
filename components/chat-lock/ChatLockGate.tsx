'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ArrowLeft, Lock } from '@/components/groups/wa/icons';
import PinDialog from './PinDialog';
import type { LockApp } from './chat-lock-client';

/**
 * Lo que se ve en lugar de un chat bloqueado mientras "Chats bloqueados" está cerrada (lib/chat-lock.ts): ni el nombre
 * ni los mensajes, solo el candado y el botón para abrir con el PIN. Al abrir, `onUnlocked` (o se relee la página).
 * En el teléfono (un panel por vez) la lista no se ve: `backHref` u `onBack` ponen la flecha para volver a los chats.
 */
export default function ChatLockGate({
  app,
  onUnlocked,
  backHref,
  onBack,
  className = 'gr-thread gr-thread-idle',
}: {
  app: LockApp;
  onUnlocked?: () => void;
  backHref?: string;
  onBack?: () => void;
  className?: string;
}) {
  const t = useTranslations('inboxWa.chatLock');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const back = <ArrowLeft size={22} />;
  return (
    <section className={`${className} zs-lock-gate`} data-testid="chat-lock-gate">
      {backHref ? (
        <Link href={backHref} className="wa-icon-btn zs-lock-gate-back" aria-label={t('back')} title={t('back')} data-testid="chat-lock-gate-back">
          {back}
        </Link>
      ) : onBack ? (
        <button type="button" className="wa-icon-btn zs-lock-gate-back" onClick={onBack} aria-label={t('back')} title={t('back')} data-testid="chat-lock-gate-back">
          {back}
        </button>
      ) : null}
      <div className="zs-lock-gate-inner">
        <span className="zs-lock-gate-icon" aria-hidden="true">
          <Lock size={28} />
        </span>
        <h2 className="zs-lock-gate-title">{t('gateTitle')}</h2>
        <p className="zs-lock-gate-body">{t('gateBody')}</p>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)} data-testid="chat-lock-gate-open">
          {t('submit.unlock')}
        </button>
      </div>
      <PinDialog
        app={app}
        mode="unlock"
        open={open}
        onClose={() => setOpen(false)}
        onDone={() => {
          setOpen(false);
          if (onUnlocked) onUnlocked();
          else router.refresh();
        }}
      />
    </section>
  );
}
