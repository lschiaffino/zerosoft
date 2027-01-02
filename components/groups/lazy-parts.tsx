'use client';

/**
 * Lines: lo que no hace falta para pintar los mensajes de un chat va en su propio pedazo de JS (como
 * ./wa/lazy-panels.tsx y ./wa/lazy-dialogs.tsx): el panel de detalles (info, miembros, archivos, notas, tareas, CRM,
 * HubSpot y AI), que en el celular es un cajón cerrado y en la computadora aparece al lado un momento después, y el
 * cuadro de nueva tarea. El panel se baja la primera vez que se muestra; todo se precarga cuando el navegador queda
 * libre (preloadLinesParts).
 */
import dynamic from 'next/dynamic';
import { useState, type ComponentProps } from 'react';
import { useTranslations } from 'next-intl';
import { whenShown } from './wa/lazy-dialogs';
// El CSS de Track en el panel (components/track/WaChatTrackIssues.tsx) va con el chat, no con el panel diferido: un CSS
// que llega con la precarga frena cada render hasta que baja y lo escrito en el composer no aparece (lines-slow-css).
import '@/styles/wa-track.css';
import type DetailsPanel from './ChatDetails';

const loadDetails = () => import('./ChatDetails');
const loadTask = () => import('./TaskModal');

/** Mientras baja el código del panel: el esqueleto de siempre en su columna (sin mover el chat). */
function DetailsLoading() {
  const t = useTranslations('groups');
  return (
    <div className="ui-loading-stack" role="status" aria-label={t('common.loading')}>
      <span className="ui-skeleton ui-skeleton-title" />
      <span className="ui-skeleton ui-skeleton-row" />
      <span className="ui-skeleton ui-skeleton-row" />
    </div>
  );
}

const LazyDetails = dynamic(loadDetails, { ssr: false, loading: () => <DetailsLoading /> });

/** El panel de detalles del chat: se baja la primera vez que `shown` es verdadero y desde ahí queda montado. */
export function ChatDetails({ shown, ...rest }: ComponentProps<typeof DetailsPanel> & { shown: boolean }) {
  const [seen, setSeen] = useState(shown);
  if (shown && !seen) setSeen(true);
  return seen || shown ? <LazyDetails {...rest} /> : null;
}

export const TaskModal = whenShown(loadTask, (p) => p.open);

let preloaded = false;
/** Todo, cuando el navegador está libre (después de pintar el chat). Una vez por pestaña. */
export function preloadLinesParts(): void {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;
  const run = () => {
    for (const load of [loadDetails, loadTask]) void load().catch(() => null);
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 6000 });
  else setTimeout(run, 3000);
}
