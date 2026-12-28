'use client';

import { useEffect, useRef } from 'react';

/** El marco no crece más que esto (un boletín larguísimo se lee con su propio scroll). */
const MAIL_FRAME_MAX = 20_000;

/**
 * El HTML de un correo en un marco aislado que toma el alto de su contenido (como Gmail): sin espacio vacío abajo ni
 * scroll adentro. El documento comparte el origen (allow-same-origin) solo para que esta página lo mida; scripts no
 * corre ninguno (sin allow-scripts y sin script-src en su política, lib/inbox/email-html.ts), así que el correo sigue
 * sin poder hacer nada en zerosoft. Se vuelve a medir cuando cambia el ancho o el contenido (imágenes que cargan). Si
 * la conversación estaba abajo de todo, sigue abajo. Lo usan el hilo (Conversation.tsx) y el hilo compartido con el
 * equipo (SharedMedia.tsx).
 */
export default function MailFrame({ src, title, testId = 'mail-html' }: { src: string; title: string; testId?: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let inner: ResizeObserver | null = null;
    const fit = () => {
      let doc: Document | null = null;
      try {
        doc = el.contentDocument;
      } catch {
        doc = null;
      }
      if (!doc?.body || doc.URL === 'about:blank') return;
      const root = doc.documentElement;
      const cs = doc.defaultView?.getComputedStyle(root);
      const pad = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0) : 0;
      const content = Math.max(doc.body.scrollHeight, doc.body.getBoundingClientRect().height) + pad;
      const frame = el.offsetHeight - el.clientHeight;
      const next = `${Math.min(MAIL_FRAME_MAX, Math.ceil(content + frame))}px`;
      if (el.style.height === next) return;
      const sc = el.closest<HTMLElement>('.ib-messages');
      const atBottom = !!sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
      el.style.height = next;
      el.dataset.fit = '1';
      if (sc && atBottom) sc.scrollTop = sc.scrollHeight;
    };
    const onLoad = () => {
      inner?.disconnect();
      inner = null;
      fit();
      const body = el.contentDocument?.body;
      if (body && typeof ResizeObserver !== 'undefined') {
        inner = new ResizeObserver(() => fit());
        inner.observe(body);
      }
    };
    const outer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fit()) : null;
    outer?.observe(el);
    el.addEventListener('load', onLoad);
    // Ya cargó antes de enganchar el evento (de la caché).
    if (el.contentDocument?.readyState === 'complete') onLoad();
    return () => {
      el.removeEventListener('load', onLoad);
      outer?.disconnect();
      inner?.disconnect();
    };
  }, [src]);
  return (
    <iframe
      ref={ref}
      // Sin scripts, sin formularios: el correo no puede hacer nada en zerosoft. allow-same-origin solo deja que esta
      // página lo mida (sin allow-scripts no corre nada adentro). allow-popups: los links abren en otra pestaña.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      src={src}
      title={title}
      data-testid={testId}
    />
  );
}
