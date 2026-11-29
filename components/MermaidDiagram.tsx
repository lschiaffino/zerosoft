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
  // La imagen buena (la última, en el editor) y el aviso si el texto actual no dibuja.
  const [state, setState] = useState<{ image: MermaidImage | null; error: 'syntax' | 'unsupported' | null } | null>(null);

  useEffect(() => {
    let alive = true;
    const text = html !== undefined ? htmlToFlatText(html) : (source ?? '');
    if (!text.trim()) {
      setState(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void renderMermaid(text, theme, () => alive).then((result) => {
        if (!alive) return;
        if ('image' in result) setState({ image: result.image, error: null });
        else setState((prev) => ({ image: keepLast ? (prev?.image ?? null) : null, error: result.error }));
      });
    }, delay);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [source, html, delay, theme, keepLast]);

  if (!state) return null;
  const note = state.error ? (
    <p className={`zs-mermaid-error ${state.image ? '' : className}`.trim()} role="status">
      {t(state.error === 'unsupported' ? 'unsupported' : 'error')}
    </p>
  ) : null;
  if (!state.image) return note;
  return (
    <figure className={`zs-mermaid ${className}`.trim()}>
      {/* SVG saneado como imagen (data:): no corre scripts ni pide recursos. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="zs-mermaid-img" src={state.image.url} width={state.image.width} height={state.image.height} alt={t('alt')} data-testid="mermaid-diagram" />
      {note}
    </figure>
  );
}
