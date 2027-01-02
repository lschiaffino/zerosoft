'use client';

import { useTranslations } from 'next-intl';
import { useChatDisplay } from '@/components/chat-style/ChatStyle';
import { Lock } from '@/components/groups/wa/icons';
import { LOCK_NOW_EVENT } from './screen-lock-core';

/** El candado de la lista de chats (Lines e Inbox): bloquea la pantalla ahora. Solo con el bloqueo de pantalla prendido. */
export default function ScreenLockButton({ className, iconSize = 20 }: { className: string; iconSize?: number }) {
  const t = useTranslations('inboxWa.screenLock');
  const { screenLock } = useChatDisplay();
  if (screenLock === 'off') return null;
  return (
    <button
      type="button"
      className={className}
      aria-label={t('lockNow')}
      title={t('lockNowTitle')}
      data-testid="screen-lock-now"
      onClick={() => window.dispatchEvent(new Event(LOCK_NOW_EVENT))}
    >
      <Lock size={iconSize} />
    </button>
  );
}
