'use client';

import { useEffect, useRef, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useTranslations } from 'next-intl';

/** Canjea el ticket del SSO (cookie httpOnly) por la sesión y sigue a `target`. */
export default function SsoFinish({ target, failedHref }: { target: string; failedHref: string }) {
  const t = useTranslations('common.auth.sso');
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void signIn('saml', { redirect: false, callbackUrl: target })
      .then((res) => {
        if (res?.ok && !res.error) window.location.assign(target);
        else setFailed(true);
      })
      .catch(() => setFailed(true));
  }, [target]);

  if (failed) {
    return (
      <div data-testid="sso-finish" data-state="failed">
        <p className="ui-error" role="alert">
          {t('errors.sso_failed')}
        </p>
        <a className="btn btn-secondary btn-block" href={failedHref}>
          {t('retry')}
        </a>
      </div>
    );
  }
  return (
    <p className="auth-sub" role="status" data-testid="sso-finish" data-state="pending">
      {t('finishing')}
    </p>
  );
}
