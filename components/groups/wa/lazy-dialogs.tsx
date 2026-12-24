'use client';

/**
 * Lo que no hace falta para pintar los mensajes de un chat de Lines o Inbox va en su propio pedazo de JS: los cuadros
 * que se abren a pedido (encuesta, evento, contacto, reportar, disponibilidad), la ficha de una persona, el menú del
 * toque largo, el panel de HubSpot y la creación de stickers. Un cuadro no se monta (ni se baja) hasta que se abre por primera vez; después queda montado como antes
 * (sus animaciones de cierre siguen). Todo se precarga cuando el navegador queda libre (preloadChatDialogs), así al
 * abrirlo ya está. Mismo criterio que ./lazy-panels.tsx.
 */
import dynamic from 'next/dynamic';
import { useState, type ComponentType } from 'react';
import type { StickerItem } from './StickerPanel';
// El CSS de los cuadros diferidos va con el chat, no con su JS: un CSS que se baja después (con la precarga) frena
// cada render de React hasta que llega, y lo que se escribe en el composer no aparece (ni sale con Enter).
import '@/styles/wa-availability.css';

const loadContactPicker = () => import('./ContactPicker');
const loadPoll = () => import('./PollDialog');
const loadEvent = () => import('./EventDialog');
const loadReport = () => import('./ReportDialog');
const loadMute = () => import('./MuteDialog');
const loadPin = () => import('./PinDialog');
const loadAvailability = () => import('./AvailabilityDialog');
const loadHubspotDock = () => import('../HubspotDock');
const loadStickers = () => import('./StickerPanel');
const loadSheet = () => import('./ContactSheet');
const loadTouchMenu = () => import('./TouchMessageMenu');

/**
 * Un componente que se baja la primera vez que `shown(props)` es verdadero y desde ahí queda montado. Mientras no se
 * abrió, no hay nada en la página (un cuadro cerrado tampoco se ve).
 */
export function whenShown<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, shown: (props: P) => boolean): ComponentType<P> {
  const Lazy = dynamic(load, { ssr: false, loading: () => null }) as ComponentType<P>;
  function WhenShown(props: P) {
    const on = shown(props);
    const [seen, setSeen] = useState(on);
    if (on && !seen) setSeen(true);
    return seen || on ? <Lazy {...props} /> : null;
  }
  return WhenShown;
}

const isOpen = (p: { open: boolean }) => p.open;

export const ContactPicker = whenShown(loadContactPicker, isOpen);
export const PollDialog = whenShown(loadPoll, isOpen);
export const EventDialog = whenShown(loadEvent, isOpen);
export const ReportDialog = whenShown(loadReport, isOpen);
export const MuteDialog = whenShown(loadMute, isOpen);
export const PinDialog = whenShown(loadPin, isOpen);
export const AvailabilityDialog = whenShown(loadAvailability, isOpen);
/** La ficha de una persona y el menú del toque largo: se montan solo al abrirlos. */
export const ContactSheet = dynamic(loadSheet, { ssr: false, loading: () => null });
export const TouchMessageMenu = dynamic(loadTouchMenu, { ssr: false, loading: () => null });
/** El panel de HubSpot fijado al costado: se pinta después de los mensajes. */
export const HubspotDock = dynamic(loadHubspotDock, { ssr: false, loading: () => null });

/** Crear un sticker desde una imagen (el código del panel de stickers se baja recién al usarlo). */
export async function createSticker(api: string, line: string, file: File): Promise<{ sticker: StickerItem | null; error: string }> {
  return (await loadStickers()).createSticker(api, line, file);
}

let preloaded = false;
/** Todo, cuando el navegador está libre (después de pintar el chat). Una vez por pestaña. */
export function preloadChatDialogs(): void {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;
  const run = () => {
    for (const load of [loadHubspotDock, loadTouchMenu, loadSheet, loadContactPicker, loadPoll, loadEvent, loadReport, loadMute, loadPin, loadAvailability]) void load().catch(() => null);
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 6000 });
  else setTimeout(run, 3000);
}
