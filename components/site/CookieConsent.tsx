'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { readConsent, saveConsent } from '@/lib/signup-source';

/**
 * Las cookies de analítica del sitio (lib/signup-source.ts): una sola pregunta, abajo, sin tapar el contenido. Aceptar
 * guarda de dónde llegó la persona (para saber de dónde vienen las cuentas nuevas); rechazar no guarda nada. No aparece
 * si ya contestó ni para quien tiene sesión (ya tiene cuenta). Solo en las páginas del sitio (va con el footer).
 */
export default function CookieConsent() {
  const t = useTranslations('common.cookieConsent');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (readConsent() !== null) return;
    if (document.documentElement.getAttribute('data-session') === 'in') return;
    setOpen(true);
  }, []);

  if (!open) return null;
  const answer = (value: 'yes' | 'no') => {
    saveConsent(value);
    setOpen(false);
  };
  return (
    <section className="cookie-consent" role="region" aria-label={t('label')} data-testid="cookie-consent">
      <p className="cookie-consent-text">
        {t('text')}{' '}
        <Link href="/privacy#s05" className="cookie-consent-link">
          {t('more')}
        </Link>
      </p>
      <div className="cookie-consent-actions">
        <button type="button" className="btn" onClick={() => answer('no')} data-testid="cookie-consent-reject">
          {t('reject')}
        </button>
        <button type="button" className="btn btn-primary" onClick={() => answer('yes')} data-testid="cookie-consent-accept">
          {t('accept')}
        </button>
      </div>
    </section>
  );
}
