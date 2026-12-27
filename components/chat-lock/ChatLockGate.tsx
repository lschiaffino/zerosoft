'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Lock } from '@/components/groups/wa/icons';
import PinDialog from './PinDialog';
import type { LockApp } from './chat-lock-client';

/**
 * Lo que se ve en lugar de un chat bloqueado mientras "Chats bloqueados" está cerrada (lib/chat-lock.ts): ni el nombre
 * ni los mensajes, solo el candado y el botón para abrir con el PIN. Al abrir, `onUnlocked` (o se relee la página).
 */
export default function ChatLockGate({ app, onUnlocked, className = 'gr-thread gr-thread-idle' }: { app: LockApp; onUnlocked?: () => void; className?: string }) {
  const t = useTranslations('inboxWa.chatLock');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <section className={`${className} zs-lock-gate`} data-testid="chat-lock-gate">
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
