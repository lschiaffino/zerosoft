'use client';

import type { CSSProperties, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { WA_FORMATS, type WaFormat } from '@/lib/wa-compose-format';
import '@/styles/wa-format.css';

const S = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

const ICONS: Record<WaFormat, ReactNode> = {
  bold: (
    <svg {...S} strokeWidth={2.4}>
      <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />
    </svg>
  ),
  italic: (
    <svg {...S}>
      <path d="M10 5h8M6 19h8M14.5 5 9.5 19" />
    </svg>
  ),
  strike: (
    <svg {...S}>
      <path d="M4 12h16M16.5 7.5C16 6 14.4 5 12 5c-2.8 0-4.5 1.4-4.5 3.3 0 1.4.9 2.3 2.4 2.9M8 16.5C8.6 18 10.2 19 12.4 19c2.8 0 4.6-1.4 4.6-3.4 0-.6-.1-1.1-.4-1.6" />
    </svg>
  ),
  mono: (
    <svg {...S}>
      <path d="m8 8-4 4 4 4M16 8l4 4-4 4" />
    </svg>
  ),
  code: (
    <svg {...S}>
      <rect x="3.5" y="6" width="17" height="12" rx="2" />
      <path d="m9 10-2 2 2 2M15 10l2 2-2 2" />
    </svg>
  ),
  bullets: (
    <svg {...S}>
      <path d="M10 6h10M10 12h10M10 18h10" />
      <path d="M5 6h.01M5 12h.01M5 18h.01" strokeWidth={3} />
    </svg>
  ),
  numbers: (
    <svg {...S}>
      <path d="M10 6h10M10 12h10M10 18h10M4.5 4.5 6 4v4M4.5 14.2c.2-.6.8-1 1.4-.9.7.1 1.1.7.9 1.3-.2.7-2.3 2.4-2.3 2.4h2.6" />
    </svg>
  ),
  quote: (
    <svg {...S}>
      <path d="M5 5v14M10 8h9M10 12h9M10 16h6" />
    </svg>
  ),
};

/**
 * La barra de formato que aparece arriba del campo al elegir texto, como la de WhatsApp Web: negrita, cursiva,
 * tachado, monoespaciado, código, viñetas, lista numerada y cita (lib/wa-compose-format.ts). Los botones no se
 * llevan el foco del campo (la selección sigue ahí). `left`: dónde empieza lo elegido, en px desde el borde del campo.
 */
export default function ComposeFormatBar({ left, onFormat }: { left: number; onFormat: (kind: WaFormat) => void }) {
  const t = useTranslations('inboxWa.composeFormat');
  return (
    <div className="wa-format-bar" role="toolbar" aria-label={t('label')} data-testid="compose-format-bar" style={{ '--wa-format-left': `${Math.max(0, left)}px` } as CSSProperties}>
      {WA_FORMATS.map((kind, i) => (
        <button
          key={kind}
          type="button"
          className={`wa-format-btn${i === 5 ? ' is-group-start' : ''}`}
          aria-label={t(kind)}
          title={t(kind)}
          data-format={kind}
          // Sin sacarle el foco al campo: lo elegido sigue elegido.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormat(kind)}
        >
          {ICONS[kind]}
        </button>
      ))}
    </div>
  );
}
