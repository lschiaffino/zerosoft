import { Suspense, type ReactNode } from 'react';
import type { Metadata } from 'next';
import ClientMessages from '@/components/i18n/ClientMessages';
import GroupsListsBranch from '@/components/groups/GroupsListsBranch';
import GroupsFoldersBranch from '@/components/groups/GroupsFoldersBranch';
import GroupsPwa from '@/components/groups/GroupsPwa';
import CalmFocus from '@/components/app/CalmFocus';
import AppTour from '@/components/tour/AppTour';
import { ChatStyleProvider } from '@/components/chat-style/ChatStyle';
import { getChatDisplay, getChatStyle, type ChatStyle } from '@/lib/chat-style';
import { DEFAULT_DISPLAY } from '@/lib/chat-display';
import { getCurrentUser, realUserId } from '@/lib/session';
import { cookies } from 'next/headers';
import ScreenLock from '@/components/chat-lock/ScreenLock';
import { SCREEN_LOCK_COOKIE, lockedAtLoad } from '@/components/chat-lock/screen-lock-core';
import '@/styles/groups.css';
import '@/styles/groups-wa.css';
import '@/styles/wa-pairing.css';
import '@/styles/wa-newchat.css';
import '@/styles/lines-folders.css';
import '@/styles/chat-gestures.css';
import '@/styles/wa-touch.css';
import '@/styles/wa-mobile.css';
import '@/styles/wa-accent.css';
import '@/styles/wa-looks.css';
import '@/styles/groups-later.css';
import '@/styles/groups-hubspot.css';
import '@/styles/lines-groups-table.css';
import '@/styles/wa-auto-replies.css';
import '@/styles/wa-starred.css';
import '@/styles/wa-shared-goto.css';
import '@/styles/wa-mark-all-read.css';
import '@/styles/wa-first-up.css';
import '@/styles/screen-lock.css';

/** Instalable en iOS desde "Agregar a inicio" (el manifest de la suite sale de app/manifest.ts). */
export const metadata: Metadata = {
  appleWebApp: { capable: true, title: 'zerosoft', statusBarStyle: 'default' },
};

/**
 * Lines: su hoja de estilos, los textos de sus componentes cliente, las
 * listas guardadas en el sidebar, el registro del service worker de la suite
 * (push y app instalable), el tour guiado y el estilo y la visualización de
 * los chats de la persona (los mismos ajustes que Inbox).
 */
export default async function GroupsLayout(props: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await getCurrentUser();
  const chatStyle: ChatStyle = user ? await getChatStyle(realUserId(user)) : 'whatsapp';
  const chatDisplay = user ? await getChatDisplay(realUserId(user)) : DEFAULT_DISPLAY;
  // Bloqueo de pantalla (components/chat-lock/screen-lock-core.ts): si quedó bloqueada, la página ya sale tapada.
  const screenLocked = lockedAtLoad((await cookies()).get(SCREEN_LOCK_COOKIE)?.value, chatDisplay.screenLock);
  return (
    <ClientMessages locale={locale} namespaces={['groups', 'inboxWa', 'waCommon', 'inbox.zero']}>
      <ChatStyleProvider initial={chatStyle} initialDisplay={chatDisplay}>
        <Suspense fallback={null}>
          <GroupsListsBranch />
          <GroupsFoldersBranch />
        </Suspense>
        <GroupsPwa />
        <CalmFocus />
        {/* Tour guiado de Lines (lib/tours/lines.ts): la primera vez, y desde el menú de la cuenta. */}
        <Suspense fallback={null}>
          <AppTour tour="lines" />
        </Suspense>
        {props.children}
        {user && <ScreenLock app="lines" initialLocked={screenLocked} />}
      </ChatStyleProvider>
    </ClientMessages>
  );
}
