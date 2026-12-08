'use client';

import { useTranslations } from 'next-intl';

/**
 * Confirmación de lectura de un correo (lib/inbox/read-receipts.ts), prendida o apagada solo para el que se está
 * escribiendo. Arranca como la opción de la cuenta (Ajustes › Cuentas) y la persona la cambia con un click, como el
 * ojo de Mailtrack o de Superhuman. Va en el campo de respuesta y en Mensaje nuevo.
 */
export default function ReceiptToggle({ on, onChange, disabled }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const t = useTranslations('inbox.composer.receiptToggle');
  return (
    <button
      type="button"
      className={`btn btn-ghost btn-sm btn-icon ib-receipt-toggle${on ? ' is-on' : ''}`}
      aria-pressed={on}
      aria-label={t('label')}
      title={on ? t('on') : t('off')}
      disabled={disabled}
      data-testid="ib-receipt-toggle"
      onClick={() => onChange(!on)}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
        {!on && <path d="M4 4l16 16" />}
      </svg>
    </button>
  );
}
