'use client';

/**
 * Inbox: lo que no hace falta para pintar la lista y el chat abierto va en su propio pedazo de JS (como
 * components/groups/wa/lazy-panels.tsx): el panel de info de un chat de WhatsApp y el de la persona de un correo
 * (se ven al pedirlos), el hilo de correo, y los cuadros que se abren a pedido (nuevo chat, suscripciones, Inbox Zero).
 * El hilo de correo se sigue armando en el servidor cuando la página lo trae abierto. Todo se precarga cuando el
 * navegador queda libre (preloadInboxParts).
 */
import dynamic from 'next/dynamic';
import { whenShown } from '@/components/groups/wa/lazy-dialogs';
// El CSS de Track en el panel (components/track/WaChatTrackIssues.tsx) va con el chat, no con el panel diferido: un CSS
// que llega con la precarga frena cada render hasta que baja y lo escrito en el composer no aparece (lines-slow-css).
import '@/styles/wa-track.css';

const loadContactPanel = () => import('./wa/ContactPanel');
const loadEmailPerson = () => import('./EmailPersonPanel');
const loadConversation = () => import('./Conversation');
const loadNewChat = () => import('./InboxNewChat');
const loadSubscriptions = () => import('./SubscriptionsDialog');
const loadZero = () => import('./ZeroDialog');

export const ContactPanel = dynamic(loadContactPanel, { ssr: false, loading: () => null });
export const EmailPersonPanel = dynamic(loadEmailPerson, { ssr: false, loading: () => null });
/** El hilo de correo: aparte del de WhatsApp (quien usa solo WhatsApp no lo baja), con render en el servidor. */
export const Conversation = dynamic(loadConversation);
export const InboxNewChat = whenShown(loadNewChat, (p) => p.open);
export const SubscriptionsDialog = whenShown(loadSubscriptions, (p) => p.open);
export const ZeroDialog = whenShown(loadZero, (p) => p.open);

let preloaded = false;
/** Todo, cuando el navegador está libre (después de pintar la bandeja). Una vez por pestaña. */
export function preloadInboxParts(): void {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;
  const run = () => {
    for (const load of [loadContactPanel, loadConversation, loadEmailPerson, loadNewChat, loadSubscriptions, loadZero]) void load().catch(() => null);
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 6000 });
  else setTimeout(run, 3000);
}
