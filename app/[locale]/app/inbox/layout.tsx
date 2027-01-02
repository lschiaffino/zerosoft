import { Suspense, type ReactNode } from 'react';
import ClientMessages from '@/components/i18n/ClientMessages';
import InboxBranch from '@/components/inbox/InboxBranch';
import CalmFocus from '@/components/app/CalmFocus';
import AppTour from '@/components/tour/AppTour';
import { ChatStyleProvider } from '@/components/chat-style/ChatStyle';
import { getChatDisplay, getChatStyle } from '@/lib/chat-style';
import { realUserId, requireUser } from '@/lib/session';
import { cookies } from 'next/headers';
import ScreenLock from '@/components/chat-lock/ScreenLock';
import { SCREEN_LOCK_COOKIE, lockedAtLoad } from '@/components/chat-lock/screen-lock-core';
import '@/styles/inbox.css';
// La cara de WhatsApp Web: la de Groups (fondos, burbujas, media, visor) y lo propio de Inbox encima.
import '@/styles/groups.css';
import '@/styles/groups-wa.css';
import '@/styles/wa-pairing.css';
import '@/styles/wa-auto-replies.css';
import '@/styles/wa-starred.css';
import '@/styles/wa-shared-goto.css';
import '@/styles/wa-mark-all-read.css';
// HubSpot en la info del chat y el panel con todas las propiedades (el mismo de Lines).
import '@/styles/groups-hubspot.css';
import '@/styles/wa-newchat.css';
import '@/styles/inbox-wa.css';
import '@/styles/inbox-tools.css';
import '@/styles/inbox-agenda.css';
import '@/styles/wa-first-up.css';
import '@/styles/chat-gestures.css';
import '@/styles/fleet.css';
import '@/styles/wa-touch.css';
import '@/styles/wa-mobile.css';
import '@/styles/wa-accent.css';
import '@/styles/wa-looks.css';
import '@/styles/screen-lock.css';

/** Inbox (personal): WhatsApp y Gmail de la persona. Las carpetas cuelgan del sidebar del shell; el tour guiado va acá. */
export default async function InboxLayout(props: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const [chatStyle, chatDisplay] = await Promise.all([getChatStyle(realUserId(user)), getChatDisplay(realUserId(user))]);
  // Bloqueo de pantalla (components/chat-lock/screen-lock-core.ts): si quedó bloqueada, la página ya sale tapada.
  const screenLocked = lockedAtLoad((await cookies()).get(SCREEN_LOCK_COOKIE)?.value, chatDisplay.screenLock);
  return (
    <ClientMessages locale={locale} namespaces={['inbox', 'inboxWa', 'waCommon', 'groups.wa', 'groups.common', 'groups.media', 'groups.thread', 'groups.later', 'groups.polls', 'groups.events', 'groups.errors', 'fleet', 'groups.hubspot', 'groups.props', 'groups.time']}>
      <ChatStyleProvider initial={chatStyle} initialDisplay={chatDisplay}>
        {props.children}
        <InboxBranch />
        <CalmFocus />
        <ScreenLock app="inbox" initialLocked={screenLocked} />
        {/* Tour guiado de Inbox (lib/tours/inbox.ts): la primera vez, y desde el menú de la cuenta. */}
        <Suspense fallback={null}>
          <AppTour tour="inbox" />
        </Suspense>
      </ChatStyleProvider>
    </ClientMessages>
  );
}
