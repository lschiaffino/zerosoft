import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser } from '@/lib/session';
import { safeCallbackUrl } from '@/lib/hosts';
import ZeroTorus from '@/components/zero/ZeroTorus';
import Logo from '@/components/brand/Logo';
import SsoForm from '@/components/auth/SsoForm';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'common.auth.sso' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

const ERRORS = new Set(['sso_required', 'sso_failed', 'sso_domain', 'sso_deactivated', 'sso_unavailable', 'rate_limited']);

/**
 * Entrar con SSO (SAML). Llegan acá: quien elige "Entrar con SSO", quien entró con Google o un
 * código a un dominio que exige SSO (?error=sso_required), la sesión que cayó de un workspace que
 * exige SSO (?team=) y los rechazos del ACS (?error=, sin detalle: el motivo queda en el registro).
 */
export default async function SsoPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ callbackUrl?: string; error?: string; team?: string; email?: string }>;
}) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const base = (process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '');
  const callbackUrl = safeCallbackUrl(sp.callbackUrl, base) ?? undefined;
  const error = sp.error && ERRORS.has(sp.error) ? sp.error : null;
  const teamId = typeof sp.team === 'string' && /^[\w-]{1,100}$/.test(sp.team) ? sp.team : null;
  const user = await getCurrentUser().catch(() => null);
  const t = await getTranslations({ locale, namespace: 'common.auth.sso' });
  return (
    <main className="auth-page">
      <ZeroTorus interactive={false} className="zero-torus-bg" />
      <div className="auth-card" data-testid="sso-page">
        <Logo variant="symbol" tone="current" height={36} title="" />
        <h1>{t('title')}</h1>
        <p className="auth-sub">{t('sub')}</p>
        {error && (
          <p className="ui-error" role="alert" data-testid="sso-error" data-code={error}>
            {t(`errors.${error}`)}
          </p>
        )}
        <SsoForm
          locale={locale}
          callbackUrl={callbackUrl}
          defaultEmail={typeof sp.email === 'string' ? sp.email.slice(0, 254) : ''}
          teamId={teamId}
          signedIn={Boolean(user)}
        />
        <p className="auth-legal">
          <a href={`/${locale}/auth/signin${callbackUrl ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : ''}`}>{t('back')}</a>
        </p>
      </div>
    </main>
  );
}
