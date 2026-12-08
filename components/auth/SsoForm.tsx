'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';

/**
 * Entrar con SSO (SAML): el email de trabajo lleva al proveedor de identidad del workspace
 * (`/api/sso/saml/discover`). Con `teamId` (un workspace que exige SSO) hay un botón directo, y si
 * la persona ya tiene sesión puede volver a su workspace propio.
 */
export default function SsoForm({
  locale,
  callbackUrl,
  defaultEmail = '',
  teamId,
  signedIn = false,
}: {
  locale: string;
  callbackUrl?: string;
  defaultEmail?: string;
  teamId?: string | null;
  signedIn?: boolean;
}) {
  const t = useTranslations('common.auth.sso');
  const [email, setEmail] = useState(defaultEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true);
    setError(null);
    const q = new URLSearchParams({ email: email.trim(), locale });
    if (callbackUrl) q.set('callbackUrl', callbackUrl);
    const res = await fetch(`/api/sso/saml/discover?${q.toString()}`).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => ({}))) as { url?: string | null }) : {};
    if (data.url) {
      window.location.assign(data.url);
      return;
    }
    setBusy(false);
    setError(res?.status === 429 ? t('errors.rate_limited') : t('notFound'));
  }

  async function switchToOwnWorkspace() {
    setBusy(true);
    const res = await fetch('/api/teams/switch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ teamId: null }),
    }).catch(() => null);
    if (res?.ok) {
      window.location.assign(`/${locale}/app/start`);
      return;
    }
    setBusy(false);
    setError(t('errors.generic'));
  }

  const teamHref = teamId ? `/api/sso/saml/login?${new URLSearchParams({ team: teamId, locale, ...(callbackUrl ? { callbackUrl } : {}) }).toString()}` : null;

  return (
    <div className="auth-email" data-testid="sso-form">
      {teamHref && (
        <a className="btn btn-primary btn-block" href={teamHref} data-testid="sso-team-continue">
          {t('continue')}
        </a>
      )}
      {teamHref && signedIn && (
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void switchToOwnWorkspace()} disabled={busy} data-testid="sso-own-workspace">
          {t('ownWorkspace')}
        </button>
      )}
      <form onSubmit={onSubmit} noValidate>
        {teamHref && (
          <div className="auth-or" aria-hidden="true">
            <span>{t('or')}</span>
          </div>
        )}
        <label className="label" htmlFor="sso-email">
          {t('label')}
        </label>
        <input
          id="sso-email"
          className="input"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('placeholder')}
          maxLength={254}
          required
          data-testid="sso-email"
        />
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={`btn ${teamHref ? 'btn-secondary' : 'btn-primary'} btn-block`} disabled={busy || !email.trim()} aria-busy={busy || undefined} data-testid="sso-submit">
          {t('submit')}
        </button>
      </form>
    </div>
  );
}
