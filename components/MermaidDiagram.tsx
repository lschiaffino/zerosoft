'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { htmlToFlatText } from '@/lib/docs-richtext';
import { renderMermaid, useDiagramTheme, type MermaidImage } from './mermaid';

/**
 * Un diagrama Mermaid como imagen (Docs: bloques de código en Mermaid). Se
 * dibuja en el cliente con las mismas reglas que Track (components/mermaid.ts);
 * `delay` espera a que se deje de escribir (en el editor). `html`: el
 * contenido del bloque de Docs (HTML-lite), que se pasa a texto en el cliente.
 */
export default function MermaidDiagram({
  source,
  html,
  delay = 0,
  keepLast = false,
  className = '',
}: {
  source?: string;
  html?: string;
  delay?: number;
  /** En el editor: mientras se escribe y el texto no dibuja, queda el último diagrama bueno (sin parpadeo). */
  keepLast?: boolean;
  className?: string;
}) {
  const t = useTranslations('common.mermaid');
  const theme = useDiagramTheme();
  const [state, setState] = useState<{ image: MermaidImage | null } | null>(null);

  useEffect(() => {
    let alive = true;
    const text = html !== undefined ? htmlToFlatText(html) : (source ?? '');
    if (!text.trim()) {
      setState(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void renderMermaid(text, theme, () => alive).then((image) => alive && setState((prev) => (image || !keepLast || !prev?.image ? { image } : prev)));
    }, delay);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [source, html, delay, theme, keepLast]);

  if (!state) return null;
  if (!state.image) {
    return (
      <p className={`zs-mermaid-error ${className}`.trim()} role="status">
        {t('error')}
      </p>
    );
  }
  return (
    <figure className={`zs-mermaid ${className}`.trim()}>
      {/* SVG saneado como imagen (data:): no corre scripts ni pide recursos. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="zs-mermaid-img" src={state.image.url} width={state.image.width} height={state.image.height} alt={t('alt')} data-testid="mermaid-diagram" />
    </figure>
  );
}
