'use client';

/**
 * Lo que se abre solo cuando la persona lo pide (el panel de emojis, la vista previa de adjuntos con su editor de
 * imágenes, la info de un mensaje y el visor de fotos) va en su propio pedazo de JS: no se baja ni se ejecuta al
 * abrir Lines o Inbox, que en un celular es lo que más se nota. Se precarga apenas la pantalla queda quieta
 * (preloadChatPanels) y al acercarse a lo que lo abre, así al tocarlo ya está.
 */
import dynamic from 'next/dynamic';
// El CSS de los paneles diferidos va con el chat, no con su JS: un CSS que se baja después (con la precarga) frena
// cada render de React hasta que llega, y lo que se escribe en el composer no aparece (ni sale con Enter).
import '@/styles/wa-editor.css';

const loadEmoji = () => import('./EmojiPicker');
const loadAttach = () => import('./AttachPreview');
const loadInfo = () => import('./MessageInfo');
const loadViewer = () => import('./MediaViewer');

export const EmojiPicker = dynamic(loadEmoji, { ssr: false, loading: () => null });
export const AttachPreview = dynamic(loadAttach, { ssr: false, loading: () => null });
export const MessageInfo = dynamic(loadInfo, { ssr: false, loading: () => null });
export const MediaViewer = dynamic(loadViewer, { ssr: false, loading: () => null });

/** Al acercarse al botón de emojis (hover, foco o el primer toque). */
export function preloadEmoji(): void {
  void loadEmoji().catch(() => null);
}

/**
 * Al acercarse al "+" de adjuntar (hover, foco o el primer toque): la vista previa queda bajada aunque la red se vaya
 * enseguida (un archivo elegido sin red va a la cola, y para eso la vista previa tiene que poder abrirse).
 */
export function preloadAttach(): Promise<boolean> {
  return loadAttach().then(
    () => true,
    () => false,
  );
}

let preloaded = false;
/** Todo, cuando el navegador está libre (después de pintar el chat). Una vez por pestaña. */
export function preloadChatPanels(): void {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;
  const run = () => {
    for (const load of [loadEmoji, loadViewer, loadInfo, loadAttach]) void load().catch(() => null);
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 2000);
}
